// `LoadOpts.answerWithinMs` (CORE-21b): what a caller waits for an account that may be dead, and what
// that never does to the others. The runtime as the worker composes it, over a raw transport whose
// headers and body take their time and that ends a request as the web's does.
import { describe, expect, it } from 'vitest';
import {
  flush,
  RecordingLogger,
  testClock,
  type TestClock,
} from '../data/catalogue.test-support.ts';
import { createCategoryTagger, fail, type AppFailure, type OperationId } from '../domain/index.ts';
import { MB, type HttpRequest, type HttpResponse } from '../ports/index.ts';
import { createDataRuntime } from './runtime.ts';
import { A, gatedStorage, PanelTransport, sessionRequest } from './worker.test-support.ts';

const LATE = 1_500;
const NO_ANSWER = { code: 'PROVIDER_UNREACHABLE', details: 'no-answer' };

/** Headers after `headersMs`, the body after `bodyMs` more; the time limit covers both. */
class SlowPanel extends PanelTransport {
  headersMs: number | 'refused' = 0;
  bodyMs = 0;
  private readonly clock: TestClock;

  constructor(clock: TestClock) {
    super();
    this.clock = clock;
  }

  override async send(request: HttpRequest): Promise<HttpResponse> {
    const { headersMs, bodyMs } = this;
    if (headersMs === 'refused') {
      this.requests.push(request);
      throw fail('PROVIDER_UNREACHABLE', request.op);
    }
    const response = await super.send(request);
    const until = this.clock.monotonic() + request.timeoutMs;
    await this.pass(headersMs, until, request);
    return {
      ...response,
      text: () => this.pass(bodyMs, until, request).then(() => response.text()),
    };
  }

  private pass(ms: number, until: number, { op, signal }: HttpRequest): Promise<void> {
    if (ms === 0) return Promise.resolve();
    const left = until - this.clock.monotonic();
    return new Promise((resolve, reject: (failure: AppFailure) => void) => {
      const cancel = this.clock.after(Math.min(ms, left), () => {
        if (ms > left) reject(fail('PROVIDER_UNREACHABLE', op, { details: 'timeout' }));
        else resolve();
      });
      signal?.addEventListener('abort', () => {
        cancel();
        reject(fail('UNKNOWN', op));
      });
    });
  }
}

async function setup() {
  const clock = testClock();
  const transport = new SlowPanel(clock);
  const runtime = createDataRuntime({
    ...{ tagger: createCategoryTagger(), transport, clock, log: new RecordingLogger() },
    ...{ storage: gatedStorage(), limits: { maxCategoryBytes: 4 * MB }, random: () => 0 },
  });
  await runtime.openSession(sessionRequest(A));
  /** Moves the time on in small steps, everything answering in between. */
  const pass = async (ms: number): Promise<void> => {
    for (let passed = 0; passed < ms; passed += 100) {
      await flush();
      clock.advance(100);
    }
    await flush();
  };
  /** How `call` ended, and when. */
  const follow = <T>(call: Promise<T>) => {
    const from = clock.monotonic();
    const end: { data?: T; error?: unknown; ms?: number } = {};
    call.then(
      (data) => void Object.assign(end, { data, ms: clock.monotonic() - from }),
      ({ error }: AppFailure) => void Object.assign(end, { error, ms: clock.monotonic() - from }),
    );
    return end;
  };
  return { catalogue: runtime.catalogue(A), transport, clock, pass, follow };
}

describe('answerWithinMs: from the sending to the headers', () => {
  it('a request that waits for a place in the queue waits as long as it takes', async () => {
    const t = await setup();
    t.transport.headersMs = 8_000;
    t.transport.answers.set('get_vod_info', {});
    // Four things that a person opened hold the four places.
    for (const id of ['1', '2', '3', '4']) t.follow(t.catalogue.movieDetail(id));
    await t.pass(0);
    t.transport.headersMs = 60_000;
    const look = t.follow(t.catalogue.categories('movie', { answerWithinMs: LATE }));
    await t.pass(7_900);
    // Not sent yet.
    expect([t.transport.actions().includes('get_vod_categories'), look.ms]).toEqual([
      false,
      undefined,
    ]);
    await t.pass(100 + LATE);
    expect(look).toMatchObject({ error: NO_ANSWER, ms: 8_000 + LATE });
  });

  it('once the headers are there a list has its usual time, and the byte guard', async () => {
    const t = await setup();
    Object.assign(t.transport, { headersMs: 1_400, bodyMs: 28_000 });
    const slow = t.follow(t.catalogue.items('movie', '1', { answerWithinMs: LATE }));
    await t.pass(29_400);
    expect(slow).toMatchObject({ data: { origin: 'network' }, ms: 29_400 });
    expect(t.transport.requests).toMatchObject([{ timeoutMs: 30_000, maxBytes: 4 * MB }]);
    t.transport.bodyMs = 40_000;
    const over = t.follow(
      t.catalogue.items('movie', '1', { answerWithinMs: LATE, forceRefresh: true }),
    );
    await t.pass(30_000);
    expect(over).toMatchObject({ error: { code: 'PROVIDER_UNREACHABLE' }, ms: 30_000 });
  });
});

describe('answerWithinMs: a read that several wait for', () => {
  it('one that a page has started is joined, and goes on without the look', async () => {
    const t = await setup();
    t.transport.headersMs = 4_000;
    const page = t.follow(t.catalogue.categories('movie'));
    await t.pass(1_000);
    const look = t.follow(t.catalogue.categories('movie', { answerWithinMs: LATE }));
    await t.pass(3_000);
    // It was out already: the look's time counts from when it came.
    expect(look).toMatchObject({ error: NO_ANSWER, ms: LATE });
    expect(page).toMatchObject({ data: { origin: 'network' }, ms: 4_000 });
    expect(t.transport.requests).toHaveLength(1);
    await expect(t.catalogue.categories('movie')).resolves.toMatchObject({ origin: 'cache' });
  });

  it('a page that joins a look’s read has neither its limit nor its end', async () => {
    const t = await setup();
    t.transport.headersMs = 4_000;
    const look = t.follow(t.catalogue.categories('movie', { answerWithinMs: LATE }));
    await t.pass(1_000);
    const page = t.follow(t.catalogue.categories('movie'));
    await t.pass(3_000);
    expect(look).toMatchObject({ error: NO_ANSWER, ms: LATE });
    expect(page).toMatchObject({ data: { origin: 'network' }, ms: 3_000 });
    expect(t.transport.requests).toHaveLength(1);
  });

  it('nor its “once”: the look’s read fails, and the page asks again, with the retries', async () => {
    const t = await setup();
    t.transport.headersMs = 'refused';
    const look = t.follow(t.catalogue.categories('movie', { answerWithinMs: LATE }));
    const page = t.follow(t.catalogue.categories('movie'));
    await t.pass(2_000);
    expect(look).toMatchObject({ error: { code: 'PROVIDER_UNREACHABLE' }, ms: 0 });
    // The look's one, the page's own, and its first repeat after 1 s; the next one comes 2 s later.
    expect([t.transport.requests.length, page]).toEqual([3, {}]);
    t.transport.headersMs = 0;
    await t.pass(1_000);
    expect(page).toMatchObject({ data: { origin: 'network' }, ms: 3_000 });
  });
});

it.each([0, -1, NaN, Infinity])(
  'answerWithinMs: %d is ignored, as if absent: the retries, and an old list refreshed behind',
  async (answerWithinMs) => {
    const t = await setup();
    t.transport.headersMs = 'refused';
    const refused = t.follow(t.catalogue.categories('movie', { answerWithinMs }));
    await t.pass(8_000);
    expect(refused.error).toMatchObject({ code: 'PROVIDER_UNREACHABLE' });
    expect(t.transport.requests).toHaveLength(4);
  },
);

it('a saved list past its time is given as it is: nothing behind for the look, a refresh for a page', async () => {
  const t = await setup();
  await t.catalogue.categories('movie');
  t.clock.advance(7 * 60 * 60_000);
  const ops = (): readonly OperationId[] => t.transport.requests.map(({ op }) => op);
  const look = await t.catalogue.categories('movie', { answerWithinMs: LATE });
  await flush();
  expect([look.origin, look.stale, ops().length]).toEqual(['cache', true, 1]);
  const page = await t.catalogue.categories('movie');
  await flush();
  expect([page.origin, page.stale, ops().length]).toEqual(['cache', true, 2]);
});
