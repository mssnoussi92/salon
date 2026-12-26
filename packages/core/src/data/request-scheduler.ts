// The one RequestScheduler per data runtime (CORE-06; 03 §3.3, §6.2; ADR-0004 §4, ADR-0008 §1).
// It wraps the raw transport and is itself a transport, so sources can't tell them apart.
//
// - 4 slots, for the requests being answered (US-55 AC4). Waiting requests are served by lane, user,
//   then visible, then background, first in first out within a lane.
// - A request that has had nothing back for LATE_ANSWER_MS gives its slot to the next one and stays
//   open, nothing being aborted (ADR-0020 §1.6): servers that never answer don't hold up the others.
//   When its answer begins it takes a slot again, before the new requests of its lane and of those
//   after, and its body is read only then: never more than 4 bodies at once. The transport's
//   timeout runs on in that wait.
// - So more than 4 may be open, MAX_OPEN_REQUESTS at most; to one server never more than 4. Past 4,
//   a server that keeps a request waiting gets no other.
// - Each request's timeout, retry count and default lane come from its op's row
//   (request-policy.ts), never from the provider's action name.
// - Retries on a network error (PROVIDER_UNREACHABLE), a 429 or a 5xx, after 1, 2, 4 s plus jitter,
//   or after Retry-After up to 8 s. Never for `retry: 'never'` or a row without retries (every
//   account check, so a refused login is never retried), nor after CATEGORY_TOO_LARGE or
//   DEVICE_OFFLINE (the caller waits for the `online` event). No circuit breaker (CTO M-4).
// - It throttles nothing per account: SessionService spaces the account checks (CORE-11a).
//
// An attempt that is answered holds its slot until the response body has been read or has failed: the scheduler
// reads it before handing the response over (03 §4.3: the caller gets the body, or "aborted before
// parsing"). So a retried response's body is always drained, a timeout while reading is retried
// like any network error, and a caller that never calls text() can't keep a slot. The response
// the caller gets returns the buffered body from text().
//
// While it waits for a retry, a request gives its slot back and then re-enters the front of its
// lane: failing background requests never block a user request for the whole backoff. One that had
// given its slot up goes to the back: those that were never sent come first.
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

/**
 * US-55 AC4, 03 §3.3: the slots of the whole data runtime, and the most requests open to one server.
 */
export const MAX_CONCURRENT_REQUESTS = 4;
/** How long a request keeps its slot with nothing back. */
export const LATE_ANSWER_MS = 1_000;
/** The most requests open at once, those that wait without a slot included. */
export const MAX_OPEN_REQUESTS = 24;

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
  /** Ends the running attempt: gives back its slot and its place; does nothing the second time. */
  release: () => void;
  /** Its last attempt gave its slot up before the answer began. */
  wasLate: boolean;
  readonly server: string;
  cancelRetry: Unsubscribe;
  detachAbort: () => void;
  readonly resolve: (response: HttpResponse) => void;
  readonly reject: (failure: AppFailure) => void;
}

/** What is open to one server. */
interface ServerLoad {
  open: number;
  /** Of those, the ones that gave their slot up and are still unanswered. */
  late: number;
}

/** One attempt's slot. */
interface Slot {
  /** The answer has begun: resolves once the attempt has a slot, for the body. */
  readonly answered: () => Promise<void>;
  readonly release: () => void;
}

const nothing = (): void => undefined;

/** Scheme, host and port. Kept in memory only, never logged. */
const serverOf = (url: string): string => /^[^/]*\/\/[^/?#]*/.exec(url)?.[0] ?? '';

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
  const servers = new Map<string, ServerLoad>();
  /** Answers that have begun and wait for a slot. */
  const begun: Record<RequestPriority, (() => void)[]> = { user: [], visible: [], background: [] };
  let slots = 0;
  let open = 0;

  function mayStart({ server }: Job): boolean {
    const { open: there, late } = servers.get(server) ?? { open: 0, late: 0 };
    if (there >= MAX_CONCURRENT_REQUESTS) return false;
    return open < MAX_CONCURRENT_REQUESTS || (late === 0 && open < MAX_OPEN_REQUESTS);
  }

  /** What a free slot goes to: in each lane, an answer that has begun before a new request. */
  function next(): Job | (() => void) | undefined {
    for (const lane of REQUEST_PRIORITIES) {
      const read = begun[lane].shift();
      if (read !== undefined) return read;
      const at = queues[lane].findIndex(mayStart);
      if (at >= 0) return queues[lane].splice(at, 1)[0];
    }
    return undefined;
  }

  function pump(): void {
    while (slots < MAX_CONCURRENT_REQUESTS) {
      const job = next();
      if (job === undefined) return;
      // Requests often share a signal (leaving a screen aborts them all). The first listener frees
      // a slot before the others run: a queued request whose signal is already aborted never starts.
      if (typeof job === 'function') job();
      else if (job.request.signal?.aborted === true) rejectAborted(job);
      else start(job);
    }
  }

  /** One exchange, body included. Never rejects. */
  async function exchange(request: HttpRequest, slot: Slot): Promise<Outcome> {
    try {
      const response = await transport.send(request);
      await slot.answered();
      const body = await response.text();
      return { response: withBody(response, body) };
    } catch (caught) {
      return { failure: asFailure(caught, request.op) };
    }
  }

  /** Takes a slot, and a place among the open requests. */
  function takeSlot(job: Job): Slot {
    const load = servers.get(job.server) ?? { open: 0, late: 0 };
    servers.set(job.server, load);
    let state: 'waiting' | 'late' | 'begun' | 'reading' | 'released' = 'waiting';
    let read = nothing;
    slots += 1;
    open += 1;
    load.open += 1;
    job.wasLate = false;
    const cancel = clock.after(LATE_ANSWER_MS, () => {
      state = 'late';
      job.wasLate = true;
      slots -= 1;
      load.late += 1;
      pump();
    });
    return {
      answered() {
        cancel();
        if (state !== 'late') {
          if (state === 'waiting') state = 'reading';
          return Promise.resolve();
        }
        state = 'begun';
        load.late -= 1;
        return new Promise((resolve) => {
          read = () => {
            state = 'reading';
            slots += 1;
            resolve();
          };
          begun[job.lane].push(read);
          pump();
        });
      },
      release() {
        if (state === 'released') return;
        cancel();
        if (state === 'late') load.late -= 1;
        else if (state === 'begun') begun[job.lane] = begun[job.lane].filter((one) => one !== read);
        else slots -= 1;
        state = 'released';
        open -= 1;
        load.open -= 1;
        if (load.open === 0) servers.delete(job.server);
      },
    };
  }

  function start(job: Job): void {
    job.state = 'running';
    const slot = takeSlot(job);
    job.release = slot.release;
    void exchange(job.request, slot).then((outcome) => {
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
      if (job.wasLate) queues[job.lane].push(job);
      else queues[job.lane].unshift(job);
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
        wasLate: false,
        server: serverOf(request.url),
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
      inFlight: open,
      queued: {
        user: queues.user.length + waitingForRetry.user,
        visible: queues.visible.length + waitingForRetry.visible,
        background: queues.background.length + waitingForRetry.background,
      },
    }),
  };
}
