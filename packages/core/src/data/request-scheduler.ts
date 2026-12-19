// The one RequestScheduler per data runtime (CORE-06; 03 §3.3, §6.2; ADR-0004 §4, ADR-0008 §1).
// It wraps the raw transport and is itself a transport, so sources can't tell them apart.
//
// - At most 4 requests in flight (US-55 AC4). Waiting requests are served by lane, user, then
//   visible, then background, first in first out within a lane.
// - Each request's timeout, retry count and default lane come from its op's row
//   (request-policy.ts), never from the provider's action name.
// - Retries on a network error (PROVIDER_UNREACHABLE), a 429 or a 5xx, after 1, 2, 4 s plus jitter,
//   or after Retry-After up to 8 s. Never for `retry: 'never'` or a row without retries (every
//   account check, so a refused login is never retried), nor after CATEGORY_TOO_LARGE or
//   DEVICE_OFFLINE (the caller waits for the `online` event). No circuit breaker (CTO M-4).
// - It throttles nothing per account: SessionService spaces the account checks (CORE-11a).
//
// An attempt holds its slot until the response body has been read or has failed: the scheduler
// reads it before handing the response over (03 §4.3: the caller gets the body, or "aborted before
// parsing"). So a retried response's body is always drained, a timeout while reading is retried
// like any network error, and a caller that never calls text() can't keep a slot. The response
// the caller gets returns the buffered body from text().
//
// While it waits for a retry, a request gives its slot back and then re-enters the front of its
// lane: failing background requests never block a user request for the whole backoff.
//
// An abort (the request's signal) rejects at once with AppFailure(UNKNOWN, op), frees the slot or
// the place in the queue, and is never logged or retried (03 §3.4.3). The raw transport gets the
// same signal and cancels its own exchange.
import { AppFailure, fail, toAppError } from '../domain/index.ts';
import type { OperationId } from '../domain/index.ts';
import { REQUEST_PRIORITIES } from '../ports/index.ts';
import type {
  Clock,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  Logger,
  RequestPriority,
  RequestScheduler,
  Unsubscribe,
} from '../ports/index.ts';
import { requestPolicy, retryDelayMs } from './request-policy.ts';

/** US-55 AC4, 03 §3.3: one limit for the whole data runtime. */
export const MAX_CONCURRENT_REQUESTS = 4;

export interface RequestSchedulerDeps {
  /** The raw transport: browser fetch in v0.1 (platform-web). */
  readonly transport: HttpTransport;
  /** Backoff timers. Tests pass a fake clock and never sleep (04 §6.2). */
  readonly clock: Clock;
  readonly log: Logger;
  /** A number in [0, 1) for the backoff jitter. Default `Math.random`; tests pass a fixed one. */
  readonly random?: () => number;
}

/** How one attempt ended: a response with its body read, or a failure. */
type Outcome = { readonly response: HttpResponse } | { readonly failure: AppFailure };

interface Job {
  /** As sent to the raw transport: the row's timeout. */
  readonly request: HttpRequest;
  readonly lane: RequestPriority;
  readonly maxRetries: number;
  retries: number;
  /** queued: waiting for a slot; running: holds one; waiting: for its retry delay; done: settled. */
  state: 'queued' | 'running' | 'waiting' | 'done';
  /** Gives the running attempt's slot back; does nothing the second time. */
  release: () => void;
  cancelRetry: Unsubscribe;
  detachAbort: () => void;
  readonly resolve: (response: HttpResponse) => void;
  readonly reject: (failure: AppFailure) => void;
}

const nothing = (): void => undefined;

/** The scheduler only ever rejects with an AppFailure; a foreign error keeps no message or URL. */
function asFailure(caught: unknown, op: OperationId): AppFailure {
  return caught instanceof AppFailure ? caught : new AppFailure(toAppError(caught, op));
}

/** The response as the caller gets it: the same fields, and text() returns the body already read. */
function withBody(response: HttpResponse, body: string): HttpResponse {
  const { status, finalUrl, contentType, retryAfterMs } = response;
  return {
    status,
    finalUrl,
    ...(contentType === undefined ? {} : { contentType }),
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    text: () => Promise.resolve(body),
  };
}

function isRetryable(outcome: Outcome): boolean {
  if ('failure' in outcome) return outcome.failure.error.code === 'PROVIDER_UNREACHABLE';
  const { status } = outcome.response;
  return status === 429 || (status >= 500 && status <= 599);
}

export function createRequestScheduler(deps: RequestSchedulerDeps): RequestScheduler {
  const { transport, clock, log, random = Math.random } = deps;
  const queues: Record<RequestPriority, Job[]> = { user: [], visible: [], background: [] };
  const waitingForRetry: Record<RequestPriority, number> = { user: 0, visible: 0, background: 0 };
  let inFlight = 0;

  function nextJob(): Job | undefined {
    for (const lane of REQUEST_PRIORITIES) {
      const job = queues[lane].shift();
      if (job !== undefined) return job;
    }
    return undefined;
  }

  function pump(): void {
    while (inFlight < MAX_CONCURRENT_REQUESTS) {
      const job = nextJob();
      if (job === undefined) return;
      // Requests often share a signal (leaving a screen aborts them all). The first listener frees
      // a slot before the others run: a queued request whose signal is already aborted never starts.
      if (job.request.signal?.aborted === true) rejectAborted(job);
      else start(job);
    }
  }

  /** One exchange, body included. Never rejects. */
  async function exchange(request: HttpRequest): Promise<Outcome> {
    try {
      const response = await transport.send(request);
      const body = await response.text();
      return { response: withBody(response, body) };
    } catch (caught) {
      return { failure: asFailure(caught, request.op) };
    }
  }

  function start(job: Job): void {
    job.state = 'running';
    inFlight += 1;
    let held = true;
    job.release = () => {
      if (!held) return;
      held = false;
      inFlight -= 1;
    };
    void exchange(job.request).then((outcome) => {
      job.release();
      try {
        // Aborted meanwhile: the caller has its rejection already and the slot is free.
        if (job.state === 'running') settle(job, outcome);
      } finally {
        // Whatever settle() does, the freed slot goes to the next request.
        pump();
      }
    });
  }

  function settle(job: Job, outcome: Outcome): void {
    if (isRetryable(outcome) && job.retries < job.maxRetries) {
      const retryAfterMs = 'response' in outcome ? outcome.response.retryAfterMs : undefined;
      const delayMs = retryDelayMs(job.retries + 1, retryAfterMs, random);
      if (delayMs !== undefined) {
        retryLater(job, outcome, delayMs);
        return;
      }
    }
    job.state = 'done';
    job.detachAbort();
    if ('response' in outcome) job.resolve(outcome.response);
    else job.reject(outcome.failure);
  }

  function retryLater(job: Job, outcome: Outcome, delayMs: number): void {
    job.retries += 1;
    job.state = 'waiting';
    waitingForRetry[job.lane] += 1;
    job.cancelRetry = clock.after(delayMs, () => {
      job.cancelRetry = nothing;
      waitingForRetry[job.lane] -= 1;
      job.state = 'queued';
      queues[job.lane].unshift(job);
      pump();
    });
    const { endpoint, op } = job.request;
    try {
      // Never the URL (it holds the credentials): the endpoint is a name such as get_vod_streams.
      log.info('retrying a provider request', {
        endpoint,
        op,
        retry: job.retries,
        status: 'response' in outcome ? outcome.response.status : undefined,
        code: 'failure' in outcome ? outcome.failure.error.code : undefined,
        delayMs,
      });
    } catch {
      // The Logger port shouldn't throw. If it does, the retry is set already: only the line is
      // lost, and no unhandled rejection escapes the exchange's promise chain.
    }
  }

  /** Settles an aborted request: no log, no retry, no count (03 §3.4.3). */
  function rejectAborted(job: Job): void {
    job.state = 'done';
    job.detachAbort();
    job.reject(fail('UNKNOWN', job.request.op));
  }

  function abort(job: Job): void {
    const { state } = job;
    if (state === 'done') return;
    if (state === 'queued') {
      const queue = queues[job.lane];
      queue.splice(queue.indexOf(job), 1);
    } else if (state === 'waiting') {
      job.cancelRetry();
      waitingForRetry[job.lane] -= 1;
    } else {
      job.release();
    }
    rejectAborted(job);
    pump();
  }

  function send(request: HttpRequest): Promise<HttpResponse> {
    const { signal, op, priority } = request;
    if (signal?.aborted === true) return Promise.reject(fail('UNKNOWN', op));
    const policy = requestPolicy(op);
    return new Promise<HttpResponse>((resolve, reject) => {
      const job: Job = {
        request: { ...request, timeoutMs: policy.timeoutMs },
        // The lane may come from across the worker boundary (LoadOpts.priority): an unknown one
        // takes the row's rather than a queue that doesn't exist.
        lane:
          priority !== undefined && REQUEST_PRIORITIES.includes(priority) ? priority : policy.lane,
        maxRetries: request.retry === 'never' ? 0 : policy.retries,
        retries: 0,
        state: 'queued',
        release: nothing,
        cancelRetry: nothing,
        detachAbort: nothing,
        resolve,
        reject,
      };
      if (signal !== undefined) {
        const onAbort = (): void => abort(job);
        signal.addEventListener('abort', onAbort, { once: true });
        job.detachAbort = () => signal.removeEventListener('abort', onAbort);
      }
      queues[job.lane].push(job);
      pump();
    });
  }

  return {
    kind: transport.kind,
    canSetRestrictedHeaders: transport.canSetRestrictedHeaders,
    send,
    stats: () => ({
      inFlight,
      queued: {
        user: queues.user.length + waitingForRetry.user,
        visible: queues.visible.length + waitingForRetry.visible,
        background: queues.background.length + waitingForRetry.background,
      },
    }),
  };
}
