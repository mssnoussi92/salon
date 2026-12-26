import { describe, expect, it, vi } from 'vitest';
import { AppFailure, fail } from '../domain/index.ts';
import type { OperationId } from '../domain/index.ts';
import type {
  Clock,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  LogFields,
  Logger,
  RequestPriority,
} from '../ports/index.ts';
import {
  createRequestScheduler,
  LATE_ANSWER_MS,
  MAX_CONCURRENT_REQUESTS,
  MAX_OPEN_REQUESTS,
} from './request-scheduler.ts';

// Placeholders only (AGENTS.md rule 2): the URL stands for one that carries credentials.
const URL_WITH_SECRETS = 'http://provider.example:8080/player_api.php?username=USER&password=PASS';

/** Lets every pending promise chain run (the core has no timer to wait on, 04 §1.3). */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

interface FakeClock extends Clock {
  /** Runs the timers due within `ms`, in order, letting promise chains run between them. */
  advance(ms: number): Promise<void>;
  readonly pending: number;
}

function fakeClock(): FakeClock {
  let time = 0;
  let order = 0;
  let timers: { at: number; order: number; fn: () => void }[] = [];
  return {
    now: () => time,
    monotonic: () => time,
    after(ms, fn) {
      const timer = { at: time + ms, order: (order += 1), fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    async advance(ms) {
      const end = time + ms;
      await flush();
      for (;;) {
        const due = timers
          .filter((t) => t.at <= end)
          .sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (due === undefined) break;
        timers = timers.filter((t) => t !== due);
        time = due.at;
        due.fn();
        await flush();
      }
      time = end;
    },
    get pending() {
      return timers.length;
    },
  };
}

interface Answer {
  readonly body?: string;
  readonly contentType?: string;
  readonly retryAfterMs?: number;
  /** Replaces the body read, for a read that fails or never ends. */
  readonly text?: () => Promise<string>;
}

interface Call {
  readonly request: HttpRequest;
  /** Resolves send() with this status; returns the text() spy. */
  respond(status: number, answer?: Answer): { readonly text: () => Promise<string> };
  /** Rejects send(). */
  failWith(error: unknown): void;
  readonly answered: boolean;
}

function fakeTransport(
  identity: Pick<HttpTransport, 'kind' | 'canSetRestrictedHeaders'> = {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
  },
) {
  const calls: Call[] = [];
  const transport: HttpTransport = {
    ...identity,
    send: (request) =>
      new Promise<HttpResponse>((resolve, reject) => {
        let answered = false;
        calls.push({
          request,
          respond(status, answer = {}) {
            answered = true;
            const text = vi.fn(answer.text ?? (() => Promise.resolve(answer.body ?? '')));
            resolve({
              status,
              finalUrl: request.url,
              ...(answer.contentType === undefined ? {} : { contentType: answer.contentType }),
              ...(answer.retryAfterMs === undefined ? {} : { retryAfterMs: answer.retryAfterMs }),
              text,
            });
            return { text };
          },
          failWith(error) {
            answered = true;
            // A transport may reject with anything: plain AppError data from a boundary, a TypeError.
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            reject(error);
          },
          get answered() {
            return answered;
          },
        });
      }),
  };
  return { transport, calls };
}

interface Entry {
  readonly level: string;
  readonly message: string;
  readonly fields: LogFields | undefined;
}

function recordingLog(): { log: Logger; entries: Entry[] } {
  const entries: Entry[] = [];
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      entries.push({ level, message, fields });
    };
  return {
    log: { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') },
    entries,
  };
}

function setup(random: () => number = () => 0) {
  const clock = fakeClock();
  const { transport, calls } = fakeTransport();
  const { log, entries } = recordingLog();
  const scheduler = createRequestScheduler({ transport, clock, log, random });
  return { clock, calls, entries, scheduler };
}

function request(op: OperationId, extra: Partial<HttpRequest> = {}): HttpRequest {
  return { url: URL_WITH_SECRETS, timeoutMs: 1, endpoint: 'get_vod_streams', op, ...extra };
}

interface Tracked<T> {
  state: 'pending' | 'resolved' | 'rejected';
  value?: T;
  error?: unknown;
}

/** Watches a promise without awaiting it, so a test can check that it is still pending. */
function track<T>(promise: Promise<T>): Tracked<T> {
  const tracked: Tracked<T> = { state: 'pending' };
  void promise.then(
    (value) => {
      tracked.state = 'resolved';
      tracked.value = value;
    },
    (error: unknown) => {
      tracked.state = 'rejected';
      tracked.error = error;
    },
  );
  return tracked;
}

function call(calls: readonly Call[], index: number): Call {
  const found = calls[index];
  if (found === undefined)
    throw new Error(`no call ${String(index)}: ${String(calls.length)} made`);
  return found;
}

function failureOf(tracked: Tracked<unknown>): AppFailure {
  expect(tracked.state).toBe('rejected');
  expect(tracked.error).toBeInstanceOf(AppFailure);
  return tracked.error as AppFailure;
}

const queuedNone = { user: 0, visible: 0, background: 0 };

describe('createRequestScheduler: concurrency and lanes', () => {
  it('is a transport of the same kind as the one it wraps', () => {
    const { transport } = fakeTransport({ kind: 'native', canSetRestrictedHeaders: true });
    const { log } = recordingLog();
    const scheduler = createRequestScheduler({ transport, clock: fakeClock(), log });
    expect(scheduler.kind).toBe('native');
    expect(scheduler.canSetRestrictedHeaders).toBe(true);
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
  });

  it('sends at most 4 at a time; a fifth waits for a free slot (US-55 AC4)', async () => {
    const { scheduler, calls } = setup();
    const results = Array.from({ length: 6 }, () =>
      track(scheduler.send(request('load-category'))),
    );
    expect(MAX_CONCURRENT_REQUESTS).toBe(4);
    expect(calls).toHaveLength(4);
    expect(scheduler.stats()).toEqual({ inFlight: 4, queued: { ...queuedNone, user: 2 } });

    call(calls, 0).respond(200, { body: '[]' });
    await flush();
    expect(results[0]?.state).toBe('resolved');
    expect(calls).toHaveLength(5);
    expect(scheduler.stats()).toEqual({ inFlight: 4, queued: { ...queuedNone, user: 1 } });
  });

  it('holds a slot until the body has been read', async () => {
    const { scheduler, calls } = setup();
    let finishBody: (body: string) => void = () => undefined;
    const slow = new Promise<string>((resolve) => {
      finishBody = resolve;
    });
    const first = track(scheduler.send(request('load-category')));
    for (let i = 0; i < 4; i += 1) track(scheduler.send(request('load-category')));
    const { text } = call(calls, 0).respond(200, { text: () => slow });
    await flush();
    expect(text).toHaveBeenCalledTimes(1);
    expect(first.state).toBe('pending');
    expect(calls).toHaveLength(4);

    finishBody('[{"stream_id":"1"}]');
    await flush();
    expect(calls).toHaveLength(5);
    expect(first.state).toBe('resolved');
    await expect(first.value?.text()).resolves.toBe('[{"stream_id":"1"}]');
  });

  it('serves the lanes in order, user, visible, background, first in first out in each', async () => {
    const { scheduler, calls } = setup();
    for (let i = 0; i < 4; i += 1) {
      track(scheduler.send(request('load-category', { priority: 'background', endpoint: 'fill' })));
    }
    const waiting: [RequestPriority, string][] = [
      ['background', 'b1'],
      ['visible', 'v1'],
      ['user', 'u1'],
      ['background', 'b2'],
      ['user', 'u2'],
      ['visible', 'v2'],
    ];
    for (const [priority, endpoint] of waiting) {
      track(scheduler.send(request('load-categories', { priority, endpoint })));
    }
    expect(scheduler.stats().queued).toEqual({ user: 2, visible: 2, background: 2 });

    for (let i = 0; i < 6; i += 1) {
      call(calls, i).respond(200);
      await flush();
    }
    expect(calls.slice(4).map((c) => c.request.endpoint)).toEqual([
      'u1',
      'u2',
      'v1',
      'v2',
      'b1',
      'b2',
    ]);
  });

  it("takes the lane from the request, else from the op's row", () => {
    const { scheduler } = setup();
    for (let i = 0; i < 4; i += 1) track(scheduler.send(request('load-category')));
    track(scheduler.send(request('load-epg')));
    track(scheduler.send(request('check-account')));
    track(scheduler.send(request('load-category', { priority: 'background' })));
    track(scheduler.send(request('check-account', { priority: 'background' })));
    expect(scheduler.stats().queued).toEqual({ user: 1, visible: 1, background: 2 });
  });

  it("takes the row's lane when the request names one that doesn't exist", () => {
    const { scheduler } = setup();
    for (let i = 0; i < 4; i += 1) track(scheduler.send(request('load-category')));
    // What an untyped value from across the worker boundary could hold.
    const unknownLane = 'urgent' as unknown as RequestPriority;
    track(scheduler.send(request('load-epg', { priority: unknownLane })));
    expect(scheduler.stats().queued).toEqual({ user: 0, visible: 1, background: 0 });
  });

  it('never has more than 4 exchanges open, whatever the order of answers and retries', async () => {
    const { scheduler, calls, clock } = setup(() => 0.5);
    // A fixed pseudo-random sequence, so the test is the same on every run.
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % n;
    };
    const ops: OperationId[] = ['load-category', 'load-categories', 'load-detail', 'load-epg'];
    const lanes: RequestPriority[] = ['user', 'visible', 'background'];
    const results = Array.from({ length: 30 }, () =>
      track(
        scheduler.send(
          request(ops[next(4)] ?? 'load-category', { priority: lanes[next(3)] ?? 'user' }),
        ),
      ),
    );
    for (let step = 0; step < 2_000 && results.some((r) => r.state === 'pending'); step += 1) {
      const open = calls.filter((c) => !c.answered);
      expect(open.length).toBeLessThanOrEqual(MAX_CONCURRENT_REQUESTS);
      expect(scheduler.stats().inFlight).toBe(open.length);
      const pick = open[next(open.length + 1)];
      if (pick === undefined) {
        await clock.advance(500);
      } else {
        const roll = next(4);
        if (roll === 0) pick.failWith(fail('PROVIDER_UNREACHABLE', pick.request.op));
        else pick.respond(roll === 1 ? 503 : 200);
        await flush();
      }
    }
    expect(results.every((r) => r.state !== 'pending')).toBe(true);
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
    expect(clock.pending).toBe(0);
  });
});

describe('createRequestScheduler: servers that keep a request waiting (ADR-0020 §1.6)', () => {
  /** A request to server `n`. */
  const to = (n: number, extra: Partial<HttpRequest> = {}): HttpRequest =>
    request('load-category', {
      url: `http://provider${String(n)}.example:8080/player_api.php?username=USER`,
      endpoint: `s${String(n)}`,
      ...extra,
    });
  const asked = (calls: readonly Call[]): (string | undefined)[] =>
    calls.map((one) => one.request.endpoint);

  it('gives the slot of one that is late to the next; it stays open and is answered later, sent once', async () => {
    const { scheduler, calls, clock } = setup();
    const results = [1, 2, 3, 4, 5, 6].map((n) => track(scheduler.send(to(n))));
    await clock.advance(LATE_ANSWER_MS - 1);
    expect(calls).toHaveLength(4);
    await clock.advance(1);
    expect(asked(calls)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6']);
    expect(scheduler.stats().inFlight).toBe(6);
    await clock.advance(20_000);
    expect(calls.every(({ request: { signal } }) => signal?.aborted !== true)).toBe(true);
    call(calls, 0).respond(200, { body: '[]' });
    await flush();
    expect(results[0]?.state).toBe('resolved');
    expect(calls).toHaveLength(6);
  });

  it('never opens more to one server than the slots, late or not', async () => {
    const { scheduler, calls, clock } = setup();
    for (let i = 0; i < 9; i += 1) track(scheduler.send(to(1)));
    track(scheduler.send(to(2)));
    await clock.advance(20_000);
    expect(asked(calls)).toEqual(['s1', 's1', 's1', 's1', 's2']);
  });

  it('past the slots, a server that keeps a request waiting gets no other', async () => {
    const { scheduler, calls, clock } = setup();
    for (const n of [1, 2, 3, 4]) track(scheduler.send(to(n)));
    await clock.advance(LATE_ANSWER_MS);
    for (const n of [1, 2, 5]) track(scheduler.send(to(n)));
    expect(asked(calls).slice(4)).toEqual(['s5']);
    // It answers: its next one goes.
    call(calls, 0).respond(200);
    await flush();
    expect(asked(calls).slice(4)).toEqual(['s5', 's1']);
  });

  it('never has more open than the bound; the next goes when one ends', async () => {
    const { scheduler, calls, clock } = setup();
    for (let n = 1; n <= MAX_OPEN_REQUESTS + 3; n += 1) track(scheduler.send(to(n)));
    await clock.advance(MAX_OPEN_REQUESTS * LATE_ANSWER_MS);
    expect(scheduler.stats().inFlight).toBe(MAX_OPEN_REQUESTS);
    expect(calls).toHaveLength(MAX_OPEN_REQUESTS);
    call(calls, 3).respond(200);
    await flush();
    expect(calls).toHaveLength(MAX_OPEN_REQUESTS + 1);
  });

  it('reads at most 4 bodies at once: a late answer waits for a slot, before any new request', async () => {
    const { scheduler, calls, clock } = setup();
    for (const n of [1, 2, 3, 4]) track(scheduler.send(to(n)));
    await clock.advance(LATE_ANSWER_MS);
    const never = (): Promise<string> => new Promise(() => undefined);
    for (const n of [5, 6, 7, 8, 9]) track(scheduler.send(to(n)));
    for (const i of [5, 6, 7]) call(calls, i).respond(200, { text: never });
    await flush();
    const late = call(calls, 0).respond(200, { body: '[]' });
    await flush();
    expect(late.text).not.toHaveBeenCalled();
    call(calls, 4).respond(200);
    await flush();
    expect(late.text).toHaveBeenCalledTimes(1);
    expect(asked(calls)).toContain('s9');
  });

  it('a freed slot goes by lane: what the person asks for before late background answers', async () => {
    const { scheduler, calls, clock } = setup();
    const background = { priority: 'background' } as const;
    for (const n of [1, 2, 3, 4]) track(scheduler.send(to(n, background)));
    track(scheduler.send(to(5)));
    await clock.advance(2 * LATE_ANSWER_MS);
    // All five are late; four bodies are being read.
    const ends: (() => void)[] = [];
    const slow = (): Promise<string> =>
      new Promise((resolve) => {
        ends.push(() => {
          resolve('');
        });
      });
    for (const n of [6, 7, 8, 9]) track(scheduler.send(to(n)));
    for (const i of [5, 6, 7, 8]) call(calls, i).respond(200, { text: slow });
    await flush();
    const [first, second] = [0, 1].map((i) => call(calls, i).respond(200, { text: slow }));
    await flush();
    const mine = call(calls, 4).respond(200, { text: slow });
    track(scheduler.send(to(10)));
    track(scheduler.send(to(11, background)));
    const texts = [mine, first, second].map((one) => one?.text);
    const read = (): number[] => texts.map((text) => vi.mocked(text ?? slow).mock.calls.length);
    await flush();
    expect(read()).toEqual([0, 0, 0]);
    // The person's late answer, then their new request, then the background answers in order.
    ends[0]?.();
    await flush();
    expect(read()).toEqual([1, 0, 0]);
    expect(calls).toHaveLength(9);
    ends[1]?.();
    await flush();
    expect(read()).toEqual([1, 0, 0]);
    expect(asked(calls).slice(9)).toEqual(['s10']);
    ends[2]?.();
    await flush();
    expect(read()).toEqual([1, 1, 0]);
    ends[3]?.();
    await flush();
    expect(read()).toEqual([1, 1, 1]);
    expect(calls).toHaveLength(10);
  });

  it('a late one that fails is asked again after those that were never sent', async () => {
    const { scheduler, calls, clock } = setup();
    for (const n of [1, 2, 3, 4]) track(scheduler.send(to(n)));
    await clock.advance(LATE_ANSWER_MS);
    for (const n of [5, 6, 7, 8, 9, 10, 11, 12, 13]) track(scheduler.send(to(n)));
    call(calls, 0).failWith(fail('PROVIDER_UNREACHABLE', 'load-category'));
    // Its second try is due just after 9 to 12 took the slots of 5 to 8: 13 still waits.
    await clock.advance(LATE_ANSWER_MS);
    expect(scheduler.stats().queued.user).toBe(2);
    expect(asked(calls).slice(8)).toEqual(['s9', 's10', 's11', 's12']);
    await clock.advance(LATE_ANSWER_MS);
    expect(asked(calls).slice(12)).toEqual(['s13', 's1']);
  });

  it('an abort lets go of a late one, and of one whose answer waits for a slot', async () => {
    const { scheduler, calls, clock } = setup();
    const away = new AbortController();
    const mine = [1, 2, 3, 4].map((n) => track(scheduler.send(to(n, { signal: away.signal }))));
    await clock.advance(LATE_ANSWER_MS);
    const others = [5, 6, 7, 8].map((n) => track(scheduler.send(to(n))));
    const { text } = call(calls, 0).respond(200);
    await flush();
    away.abort();
    await flush();
    expect(mine.map(({ state }) => state)).toEqual(Array(4).fill('rejected'));
    expect(scheduler.stats().inFlight).toBe(4);
    for (const i of [4, 5, 6, 7]) call(calls, i).respond(200);
    await flush();
    expect(others.map(({ state }) => state)).toEqual(Array(4).fill('resolved'));
    expect(text).not.toHaveBeenCalled();
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
    expect(clock.pending).toBe(0);
  });
});

describe('createRequestScheduler: the row of each op (03 §6.2)', () => {
  it.each<[OperationId, number]>([
    ['check-account', 10_000],
    ['load-categories', 10_000],
    ['load-category', 30_000],
    ['load-detail', 10_000],
    ['load-epg', 5_000],
    ['play', 15_000],
    ['save-settings', 10_000],
  ])('sends %s with the row timeout, %i ms, whatever the request said', (op, timeoutMs) => {
    const { scheduler, calls } = setup();
    const controller = new AbortController();
    const sent = request(op, {
      timeoutMs: 123,
      maxBytes: 4_000_000,
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    track(scheduler.send(sent));
    expect(call(calls, 0).request).toEqual({ ...sent, timeoutMs });
    expect(call(calls, 0).request.signal).toBe(controller.signal);
  });
});

describe('createRequestScheduler: retries and backoff', () => {
  it('retries a 5xx after 1, 2, 4 s, drains each body, then resolves the last 5xx', async () => {
    const { scheduler, calls, clock, entries } = setup();
    const result = track(scheduler.send(request('load-categories')));
    const drained = [call(calls, 0).respond(503, { body: 'busy' })];
    await flush();
    expect(drained[0]?.text).toHaveBeenCalledTimes(1);
    // The slot is free while the request waits; it still counts as queued in its lane.
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: { ...queuedNone, user: 1 } });

    for (const [index, delay, status] of [
      [1, 1_000, 502],
      [2, 2_000, 500],
    ] as const) {
      await clock.advance(delay - 1);
      expect(calls).toHaveLength(index);
      await clock.advance(1);
      expect(calls).toHaveLength(index + 1);
      drained.push(call(calls, index).respond(status));
      await flush();
    }
    await clock.advance(4_000);
    expect(calls).toHaveLength(4);
    call(calls, 3).respond(503, { body: 'still down' });
    await flush();

    for (const { text } of drained) expect(text).toHaveBeenCalledTimes(1);
    expect(result.state).toBe('resolved');
    expect(result.value?.status).toBe(503);
    await expect(result.value?.text()).resolves.toBe('still down');
    expect(clock.pending).toBe(0);
    expect(entries.map((e) => e.fields?.['delayMs'])).toEqual([1_000, 2_000, 4_000]);
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
  });

  it('resolves the first answer that is not retried', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-category')));
    call(calls, 0).respond(429);
    await clock.advance(1_000);
    call(calls, 1).respond(200, { body: '[]', contentType: 'application/json' });
    await flush();
    expect(result.value?.status).toBe(200);
    expect(result.value?.contentType).toBe('application/json');
  });

  it('retries load-detail twice, so three attempts', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-detail')));
    call(calls, 0).respond(500);
    await clock.advance(1_000);
    call(calls, 1).respond(500);
    await clock.advance(2_000);
    call(calls, 2).respond(500);
    await clock.advance(10_000);
    expect(calls).toHaveLength(3);
    expect(result.value?.status).toBe(500);
  });

  it('retries a network error, then rejects with the last one', async () => {
    const { scheduler, calls, clock, entries } = setup();
    const result = track(scheduler.send(request('load-category')));
    for (let i = 0; i < 4; i += 1) {
      call(calls, i).failWith(fail('PROVIDER_UNREACHABLE', 'load-category'));
      await clock.advance(10_000);
    }
    expect(calls).toHaveLength(4);
    expect(failureOf(result).error).toEqual({ code: 'PROVIDER_UNREACHABLE', op: 'load-category' });
    expect(entries.map((e) => e.fields?.['code'])).toEqual([
      'PROVIDER_UNREACHABLE',
      'PROVIDER_UNREACHABLE',
      'PROVIDER_UNREACHABLE',
    ]);
  });

  it('retries a timeout while the body is read', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-category')));
    call(calls, 0).respond(200, {
      text: () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'load-category')),
    });
    await clock.advance(1_000);
    call(calls, 1).respond(200, { body: '[]' });
    await flush();
    expect(result.value?.status).toBe(200);
  });

  it('waits for Retry-After when the provider sent one, up to 8 s', async () => {
    const { scheduler, calls, clock } = setup();
    track(scheduler.send(request('load-categories')));
    call(calls, 0).respond(429, { retryAfterMs: 6_000 });
    await clock.advance(5_999);
    expect(calls).toHaveLength(1);
    await clock.advance(1);
    expect(calls).toHaveLength(2);
  });

  it('stops retrying when Retry-After asks for more than 8 s, and hands that response over', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-categories')));
    call(calls, 0).respond(503, { retryAfterMs: 60_000 });
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(result.value?.status).toBe(503);
    expect(result.value?.retryAfterMs).toBe(60_000);
  });

  it('adds jitter on top of the backoff', async () => {
    const { scheduler, calls, clock } = setup(() => 0.999);
    track(scheduler.send(request('load-categories')));
    call(calls, 0).respond(503);
    await clock.advance(1_249);
    expect(calls).toHaveLength(1);
    await clock.advance(1);
    expect(calls).toHaveLength(2);
  });

  it('gives the slot back while it waits, then takes the head of its lane again', async () => {
    const { scheduler, calls, clock } = setup();
    for (const endpoint of ['a', 'b', 'c', 'd', 'e']) {
      track(scheduler.send(request('load-categories', { endpoint })));
    }
    track(scheduler.send(request('load-categories', { priority: 'background', endpoint: 'f' })));
    call(calls, 0).respond(503);
    await flush();
    // a waits for its retry; its slot went to e at once.
    expect(calls.map((c) => c.request.endpoint)).toEqual(['a', 'b', 'c', 'd', 'e']);
    // g joins the user lane while a waits: a still goes first once its delay is over.
    track(scheduler.send(request('load-categories', { endpoint: 'g' })));
    await clock.advance(1_000);
    expect(scheduler.stats().queued).toEqual({ user: 2, visible: 0, background: 1 });
    call(calls, 1).respond(200);
    await flush();
    expect(calls.map((c) => c.request.endpoint)).toEqual(['a', 'b', 'c', 'd', 'e', 'a']);
    call(calls, 2).respond(200);
    await flush();
    expect(calls.map((c) => c.request.endpoint)).toEqual(['a', 'b', 'c', 'd', 'e', 'a', 'g']);
  });
});

describe('createRequestScheduler: what is never retried', () => {
  it.each([401, 403, 429, 503])(
    'an account check answered %i: a refused login is never retried (US-55 AC4)',
    async (status) => {
      const { scheduler, calls, clock } = setup();
      const result = track(scheduler.send(request('check-account', { endpoint: 'user_info' })));
      call(calls, 0).respond(status);
      await clock.advance(60_000);
      expect(calls).toHaveLength(1);
      expect(result.value?.status).toBe(status);
    },
  );

  it('an account check that could not reach the provider', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('check-account')));
    call(calls, 0).failWith(fail('PROVIDER_UNREACHABLE', 'check-account'));
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(failureOf(result).error.code).toBe('PROVIDER_UNREACHABLE');
  });

  it("a request marked retry: 'never', whatever its row", async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-categories', { retry: 'never' })));
    call(calls, 0).respond(503);
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(result.value?.status).toBe(503);
  });

  it.each([400, 404, 302, 200])('an HTTP %i', async (status) => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-category')));
    call(calls, 0).respond(status);
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(result.value?.status).toBe(status);
  });

  it('a byte-limit abort, from send() or while the body is read (ADR-0004 §7)', async () => {
    const { scheduler, calls, clock } = setup();
    const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4_200_000 });
    const early = track(scheduler.send(request('load-category', { maxBytes: 4_000_000 })));
    const late = track(scheduler.send(request('load-category', { maxBytes: 4_000_000 })));
    call(calls, 0).failWith(tooLarge);
    call(calls, 1).respond(200, { text: () => Promise.reject(tooLarge) });
    await clock.advance(60_000);
    expect(calls).toHaveLength(2);
    expect(failureOf(early)).toBe(tooLarge);
    expect(failureOf(late).error).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 4_200_000,
    });
  });

  it('an offline device: the caller waits for the online event instead', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-categories')));
    call(calls, 0).failWith(fail('DEVICE_OFFLINE', 'load-categories'));
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(failureOf(result).error.code).toBe('DEVICE_OFFLINE');
  });

  it('a foreign error, which becomes UNKNOWN for the op without its message', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-detail')));
    call(calls, 0).failWith(new TypeError(`Failed to fetch ${URL_WITH_SECRETS}`));
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    const failure = failureOf(result);
    expect(failure.error).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
    expect(failure.message).not.toContain('PASS');
  });

  it('keeps an AppError that crossed a boundary as plain data, and retries it by its code', async () => {
    const { scheduler, calls, clock } = setup();
    const result = track(scheduler.send(request('load-detail')));
    call(calls, 0).failWith({ code: 'PROVIDER_UNREACHABLE', op: 'load-detail', url: 'dropped' });
    await clock.advance(1_000);
    call(calls, 1).failWith({ code: 'PROVIDER_UNREACHABLE', op: 'load-detail' });
    await clock.advance(2_000);
    call(calls, 2).failWith({ code: 'PROVIDER_UNREACHABLE', op: 'load-detail' });
    await flush();
    expect(failureOf(result).error).toEqual({ code: 'PROVIDER_UNREACHABLE', op: 'load-detail' });
  });
});

describe('createRequestScheduler: abort (03 §3.4.3)', () => {
  it('rejects an already aborted request at once, without sending it', async () => {
    const { scheduler, calls, entries } = setup();
    const controller = new AbortController();
    controller.abort();
    const result = track(scheduler.send(request('load-category', { signal: controller.signal })));
    await flush();
    expect(failureOf(result).error).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(calls).toHaveLength(0);
    expect(entries).toHaveLength(0);
  });

  it('takes a queued request out of its lane', async () => {
    const { scheduler, calls, entries } = setup();
    for (let i = 0; i < 4; i += 1) track(scheduler.send(request('load-category')));
    const controller = new AbortController();
    const result = track(
      scheduler.send(request('load-epg', { signal: controller.signal, endpoint: 'aborted' })),
    );
    expect(scheduler.stats().queued.visible).toBe(1);
    controller.abort();
    await flush();
    expect(failureOf(result).error).toEqual({ code: 'UNKNOWN', op: 'load-epg' });
    expect(scheduler.stats()).toEqual({ inFlight: 4, queued: queuedNone });
    call(calls, 0).respond(200);
    await flush();
    expect(calls).toHaveLength(4);
    expect(entries).toHaveLength(0);
  });

  it('frees the slot of a request in flight at once, and ignores what the transport says next', async () => {
    const { scheduler, calls, entries } = setup();
    const controller = new AbortController();
    const result = track(
      scheduler.send(request('load-category', { signal: controller.signal, endpoint: 'aborted' })),
    );
    for (let i = 0; i < 4; i += 1) track(scheduler.send(request('load-category')));
    expect(calls).toHaveLength(4);
    controller.abort();
    await flush();
    expect(failureOf(result).error).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(calls).toHaveLength(5);
    expect(scheduler.stats()).toEqual({ inFlight: 4, queued: queuedNone });

    // The raw transport saw the same signal and rejects in its turn: nothing changes.
    call(calls, 0).failWith(fail('UNKNOWN', 'load-category'));
    await flush();
    expect(scheduler.stats()).toEqual({ inFlight: 4, queued: queuedNone });
    expect(entries).toHaveLength(0);
  });

  it('cancels a request waiting for its retry', async () => {
    const { scheduler, calls, clock, entries } = setup();
    const controller = new AbortController();
    const result = track(scheduler.send(request('load-categories', { signal: controller.signal })));
    call(calls, 0).respond(503);
    await flush();
    expect(entries).toHaveLength(1);
    controller.abort();
    await flush();
    expect(failureOf(result).error).toEqual({ code: 'UNKNOWN', op: 'load-categories' });
    expect(clock.pending).toBe(0);
    await clock.advance(60_000);
    expect(calls).toHaveLength(1);
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
    expect(entries).toHaveLength(1);
  });

  it('starts none of the queued requests when one signal aborts a whole screen (03 §4.3)', async () => {
    const { scheduler, calls, entries } = setup();
    const screen = new AbortController();
    const results = Array.from({ length: 6 }, () =>
      track(scheduler.send(request('load-categories', { signal: screen.signal }))),
    );
    const background = track(scheduler.send(request('load-category', { priority: 'background' })));
    expect(calls).toHaveLength(4);
    screen.abort();
    await flush();
    for (const result of results) {
      expect(failureOf(result).error).toEqual({ code: 'UNKNOWN', op: 'load-categories' });
    }
    // Only the request outside the screen took a freed slot.
    expect(calls.map((c) => c.request.op)).toEqual([
      'load-categories',
      'load-categories',
      'load-categories',
      'load-categories',
      'load-category',
    ]);
    expect(background.state).toBe('pending');
    expect(scheduler.stats()).toEqual({ inFlight: 1, queued: queuedNone });
    expect(entries).toHaveLength(0);
  });

  it('lets go of the signal once the request has settled', async () => {
    const { scheduler, calls } = setup();
    const removeEventListener = vi.fn();
    const signal: AbortSignal = {
      aborted: false,
      addEventListener: vi.fn(),
      removeEventListener,
    };
    const result = track(scheduler.send(request('load-category', { signal })));
    call(calls, 0).respond(200);
    await flush();
    expect(result.state).toBe('resolved');
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });
});

describe('createRequestScheduler: the response and the log', () => {
  it('hands over the status, final URL, content type, Retry-After and the body', async () => {
    const { scheduler, calls } = setup();
    const result = track(scheduler.send(request('load-detail', { retry: 'never' })));
    call(calls, 0).respond(503, {
      body: '{"info":[]}',
      contentType: 'application/json',
      retryAfterMs: 2_000,
    });
    await flush();
    const response = result.value;
    expect(response).toMatchObject({
      status: 503,
      finalUrl: URL_WITH_SECRETS,
      contentType: 'application/json',
      retryAfterMs: 2_000,
    });
    await expect(response?.text()).resolves.toBe('{"info":[]}');
    await expect(response?.text()).resolves.toBe('{"info":[]}');
  });

  it('leaves out the optional fields the transport did not set', async () => {
    const { scheduler, calls } = setup();
    const result = track(scheduler.send(request('load-detail')));
    call(calls, 0).respond(200);
    await flush();
    expect(Object.keys(result.value ?? {}).sort()).toEqual(['finalUrl', 'status', 'text']);
  });

  it('logs a retry by endpoint and op, never the URL or the credentials', async () => {
    const { scheduler, calls, clock, entries } = setup();
    track(scheduler.send(request('load-category', { endpoint: 'get_vod_streams' })));
    call(calls, 0).respond(503);
    await clock.advance(1_000);
    call(calls, 1).failWith(fail('PROVIDER_UNREACHABLE', 'load-category'));
    await flush();
    expect(entries).toEqual([
      {
        level: 'info',
        message: 'retrying a provider request',
        fields: {
          endpoint: 'get_vod_streams',
          op: 'load-category',
          retry: 1,
          status: 503,
          code: undefined,
          delayMs: 1_000,
        },
      },
      {
        level: 'info',
        message: 'retrying a provider request',
        fields: {
          endpoint: 'get_vod_streams',
          op: 'load-category',
          retry: 2,
          status: undefined,
          code: 'PROVIDER_UNREACHABLE',
          delayMs: 2_000,
        },
      },
    ]);
    const logged = JSON.stringify(entries);
    for (const secret of ['provider.example', 'USER', 'PASS']) expect(logged).not.toContain(secret);
  });

  // Vitest fails the run on an unhandled rejection, which a throw out of the retry log would be.
  it('still retries and settles when the logger throws', async () => {
    const clock = fakeClock();
    const { transport, calls } = fakeTransport();
    const broken = (): void => {
      throw new Error('logger down');
    };
    const log: Logger = { debug: broken, info: broken, warn: broken, error: broken };
    const scheduler = createRequestScheduler({ transport, clock, log, random: () => 0 });
    const result = track(scheduler.send(request('load-categories')));
    call(calls, 0).respond(503);
    await clock.advance(1_000);
    call(calls, 1).respond(200, { body: 'ok' });
    await flush();
    expect(result.state).toBe('resolved');
    await expect(result.value?.text()).resolves.toBe('ok');
    expect(scheduler.stats()).toEqual({ inFlight: 0, queued: queuedNone });
  });
});
