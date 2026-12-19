import { Buffer } from 'node:buffer';
import { AppFailure, type AppError } from '@salon/core/domain';
import { START_MAX_CATEGORY_BYTES, type HttpRequest, type HttpResponse } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { HUGE_CATEGORY } from '../../generate-catalogue/index.ts';
import {
  FIXTURE_IDS,
  FIXTURE_ORIGIN,
  FIXTURE_STREAM_ORIGIN,
  fixtureApiUrl,
  fixtureRequest,
  type FixtureParams,
  type XtreamAction,
} from './constants.ts';
import { XTREAM_FIXTURES } from './manifest.ts';
import { createFixtureTransport, readXtreamFixture } from './node-store.ts';
import { FIXTURE_SCENARIOS, FixtureTransport, type FixtureStore } from './transport.ts';

/** Timers that run only when the test advances them (04 §6.2: tests never sleep). */
class FakeClock {
  private now = 0;
  private seq = 0;
  private timers: { at: number; seq: number; fn: () => void }[] = [];

  after(ms: number, fn: () => void): () => void {
    const timer = { at: this.now + ms, seq: this.seq++, fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  get pending(): number {
    return this.timers.length;
  }

  async advance(ms: number): Promise<void> {
    const until = this.now + ms;
    await flush();
    for (;;) {
      const due = this.timers
        .filter((t) => t.at <= until)
        .sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.now = due.at;
      due.fn();
      await flush();
    }
    this.now = until;
    await flush();
  }
}

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A promise's state, readable without awaiting it. */
function track<T>(promise: Promise<T>): { settled: boolean; value?: T; error?: unknown } {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  promise.then(
    (value) => {
      state.settled = true;
      state.value = value;
    },
    (error: unknown) => {
      state.settled = true;
      state.error = error;
    },
  );
  return state;
}

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppFailure) return error.error;
    throw error;
  }
  throw new Error('expected an AppFailure');
}

function setup(options: Parameters<typeof createFixtureTransport>[0] = {}): {
  http: FixtureTransport;
  clock: FakeClock;
} {
  const clock = new FakeClock();
  // 5 MB: above OD-08's starting TV 4 MB, and fast to build. The 40 MiB default has its own test.
  const http = createFixtureTransport({ clock, hugeMinBytes: 5_000_000, ...options });
  return { http, clock };
}

async function body(http: FixtureTransport, request: HttpRequest): Promise<string> {
  return (await http.send(request)).text();
}

const ID_PARAM: Partial<Record<XtreamAction, string>> = {
  get_live_streams: 'category_id',
  get_vod_streams: 'category_id',
  get_series: 'category_id',
  get_vod_info: 'vod_id',
  get_series_info: 'series_id',
  get_short_epg: 'stream_id',
};

const streamUrl = (path: string): string => `${FIXTURE_ORIGIN}${path}`;
const streamRequest = (url: string, overrides: Partial<HttpRequest> = {}): HttpRequest => ({
  url,
  timeoutMs: 10_000,
  endpoint: 'stream',
  op: 'play',
  ...overrides,
});

describe('FixtureTransport routing', () => {
  it('answers the account check with the active account', async () => {
    const { http } = setup();
    const response = await http.send(fixtureRequest());
    expect(response.status).toBe(200);
    expect(response.contentType).toBe('application/json');
    expect(response.finalUrl).toBe(fixtureApiUrl());
    expect(response.retryAfterMs).toBeUndefined();
    expect(await response.text()).toBe(readXtreamFixture('account/active.json'));
    expect(http.requests()[0]).toMatchObject({
      seq: 1,
      call: 'account',
      op: 'check-account',
      endpoint: 'player_api',
      status: 200,
      outcome: 'read',
    });
  });

  it.each(XTREAM_FIXTURES.filter((f) => f.call !== 'error' && f.call !== 'account'))(
    'answers $call $id with $path',
    async (fixture) => {
      const { http } = setup();
      const params: Record<string, string> = { action: fixture.call };
      const key = ID_PARAM[fixture.call as XtreamAction];
      if (key !== undefined && fixture.id !== undefined) params[key] = fixture.id;
      expect(await body(http, fixtureRequest(params))).toBe(readXtreamFixture(fixture.path));
      expect(http.stats().unfilteredLists).toBe(0);
    },
  );

  it('gives each action the op and timeout of its 03 §6.2 row', async () => {
    const { http } = setup();
    await body(http, fixtureRequest({ action: 'get_vod_categories' }));
    await body(http, fixtureRequest({ action: 'get_vod_streams', category_id: '9201' }));
    await body(http, fixtureRequest({ action: 'get_vod_info', vod_id: '92001' }));
    await body(http, fixtureRequest({ action: 'get_short_epg', stream_id: '91001' }));
    expect(http.requests().map((r) => [r.call, r.op, r.timeoutMs, r.endpoint])).toEqual([
      ['get_vod_categories', 'load-categories', 10_000, 'get_vod_categories'],
      ['get_vod_streams', 'load-category', 30_000, 'get_vod_streams'],
      ['get_vod_info', 'load-detail', 10_000, 'get_vod_info'],
      ['get_short_epg', 'load-epg', 5_000, 'get_short_epg'],
    ]);
  });

  it("serves QA-04's 2,000-channel and 5,000-film categories", async () => {
    const { http } = setup();
    const live = JSON.parse(
      await body(
        http,
        fixtureRequest({ action: 'get_live_streams', category_id: FIXTURE_IDS.largeLiveCategory }),
      ),
    ) as unknown[];
    const films = JSON.parse(
      await body(
        http,
        fixtureRequest({ action: 'get_vod_streams', category_id: FIXTURE_IDS.largeVodCategory }),
      ),
    ) as unknown[];
    expect(live).toHaveLength(2_000);
    expect(films).toHaveLength(5_000);
  });

  it('serves generated details, and [] or an empty EPG for unknown IDs', async () => {
    const { http } = setup();
    const film = JSON.parse(
      await body(http, fixtureRequest({ action: 'get_vod_info', vod_id: '200001' })),
    ) as Record<string, unknown>;
    expect(film).toHaveProperty('movie_data');
    const series = JSON.parse(
      await body(http, fixtureRequest({ action: 'get_series_info', series_id: '1' })),
    ) as Record<string, unknown>;
    expect(series).toHaveProperty('episodes');
    for (const params of [
      { action: 'get_vod_streams', category_id: '8888' },
      { action: 'get_vod_info', vod_id: '99999999' },
      { action: 'get_series_info', series_id: 'x' },
    ]) {
      expect(await body(http, fixtureRequest(params))).toBe('[]');
    }
    expect(await body(http, fixtureRequest({ action: 'get_short_epg', stream_id: '1' }))).toBe(
      '{"epg_listings":[]}',
    );
  });

  it('counts item lists asked without a category (never from a device)', async () => {
    const { http } = setup();
    const all = JSON.parse(
      await body(http, fixtureRequest({ action: 'get_live_streams' })),
    ) as unknown[];
    expect(all.length).toBeGreaterThan(2_000);
    await body(http, fixtureRequest({ action: 'get_series', category_id: '' }));
    expect(http.stats().unfilteredLists).toBe(2);
  });

  it('refuses every call with wrong credentials, and answers [] to an unknown action', async () => {
    const { http } = setup();
    const refused = readXtreamFixture('account/refused.json');
    const wrong = { username: 'USER', password: 'PASS_2' };
    expect(await body(http, { ...fixtureRequest(), url: fixtureApiUrl({}, wrong) })).toBe(refused);
    expect(
      await body(http, {
        ...fixtureRequest(),
        url: fixtureApiUrl({ action: 'get_live_categories' }, wrong),
      }),
    ).toBe(refused);
    expect(
      await body(http, { ...fixtureRequest(), url: fixtureApiUrl({ action: 'nothing' }, wrong) }),
    ).toBe(refused);
    expect(await body(http, fixtureRequest({ action: 'nothing' }))).toBe('[]');
    expect(http.requests().at(-1)?.call).toBe('other');
  });

  it('fails an unknown host as unreachable and answers 404 to an unknown path', async () => {
    const { http } = setup();
    for (const url of ['http://other.example:8080/player_api.php', 'not a url']) {
      const failure = await failureOf(http.send({ ...fixtureRequest(), url }));
      expect(failure).toEqual({ code: 'PROVIDER_UNREACHABLE', op: 'check-account' });
    }
    expect(http.requests().map((r) => r.outcome)).toEqual(['unreachable', 'unreachable']);
    const response = await http.send({ ...fixtureRequest(), url: `${FIXTURE_ORIGIN}/nothing` });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
  });

  it('never keeps the URL or the credentials in its request log', async () => {
    const { http } = setup();
    await body(http, fixtureRequest({ action: 'get_vod_info', vod_id: '92001' }));
    await body(http, streamRequest(streamUrl('/movie/USER/PASS/92001.mkv')));
    const log = JSON.stringify(http.requests());
    expect(log).not.toMatch(/PASS|password|username|http:/);
    expect(http.requests().map((r) => r.params)).toEqual([
      { action: 'get_vod_info', vod_id: '92001' },
      { kind: 'movie', id: '92001', ext: 'mkv' },
    ]);
  });

  it('reports its kind and restricted headers', () => {
    const store: FixtureStore = {
      file: () => undefined,
      generated: () => undefined,
      huge: () => [],
    };
    const plain = new FixtureTransport(store);
    expect([plain.kind, plain.canSetRestrictedHeaders]).toEqual(['fetch', false]);
    const native = new FixtureTransport(store, { kind: 'native', canSetRestrictedHeaders: true });
    expect([native.kind, native.canSetRestrictedHeaders]).toEqual(['native', true]);
  });

  it('serves generated bodies with PHP escapes on request', async () => {
    const plain = setup().http;
    const php = setup({ jsonEscape: 'php' }).http;
    const request = fixtureRequest({ action: 'get_vod_streams', category_id: '1002' });
    const escaped = await body(php, request);
    expect(escaped).toContain('\\/');
    expect(JSON.parse(escaped)).toEqual(JSON.parse(await body(plain, request)));
  });

  it('runs on real timers without a clock', async () => {
    const http = createFixtureTransport({ hugeMinBytes: 5_000_000 });
    http.use('ok', { latencyMs: 5 });
    expect((await http.send(fixtureRequest())).status).toBe(200);
  });
});

describe('FixtureTransport byte guard (ADR-0004 §7)', () => {
  it('stops the huge category above every profile limit while the body is read', async () => {
    const http = createFixtureTransport({ clock: new FakeClock() });
    const request = fixtureRequest({
      action: 'get_vod_streams',
      category_id: FIXTURE_IDS.hugeVodCategory,
    });
    for (const maxBytes of Object.values(START_MAX_CATEGORY_BYTES)) {
      const response = await http.send({ ...request, maxBytes });
      expect(response.status).toBe(200);
      const failure = await failureOf(response.text());
      expect(failure.code).toBe('CATEGORY_TOO_LARGE');
      expect(failure.op).toBe('load-category');
      expect(failure.approxBytes).toBeGreaterThan(maxBytes);
      // It stops at the first item past the limit, not at the end of the body.
      expect(failure.approxBytes).toBeLessThan(maxBytes + 10_000);
    }
    expect(http.requests().map((r) => r.outcome)).toEqual(['too-large', 'too-large', 'too-large']);
    // No limit (the server): the whole body, at least 40 MiB.
    const whole = await body(http, request);
    expect(Buffer.byteLength(whole, 'utf8')).toBeGreaterThanOrEqual(HUGE_CATEGORY.minBytes);
  });

  it('refuses in send() from the full size in content-length mode', async () => {
    const { http } = setup({ byteGuard: 'content-length' });
    const failure = await failureOf(
      http.send({
        ...fixtureRequest({ action: 'get_vod_streams', category_id: '1999' }),
        maxBytes: START_MAX_CATEGORY_BYTES.tv,
      }),
    );
    expect(failure.code).toBe('CATEGORY_TOO_LARGE');
    expect(failure.approxBytes).toBeGreaterThanOrEqual(5_000_000);
    expect(http.requests()[0]?.outcome).toBe('too-large');
    const small = await http.send({
      ...fixtureRequest({ action: 'get_vod_streams', category_id: '9201' }),
      maxBytes: START_MAX_CATEGORY_BYTES.tv,
    });
    expect(await small.text()).toBe(readXtreamFixture('vod-streams/9201.json'));
  });

  it('guards hand-written files too, in UTF-8 bytes', async () => {
    const { http } = setup();
    const text = readXtreamFixture('live-streams/9102.json');
    const failure = await failureOf(
      (
        await http.send({
          ...fixtureRequest({ action: 'get_live_streams', category_id: '9102' }),
          maxBytes: 100,
        })
      ).text(),
    );
    expect(failure.approxBytes).toBe(Buffer.byteLength(text, 'utf8'));
    expect(Buffer.byteLength(text, 'utf8')).toBeGreaterThan(text.length);
  });

  it('serves the huge body on every item list with the huge scenario', async () => {
    const { http } = setup();
    http.use('huge');
    const list = await http.send({
      ...fixtureRequest({ action: 'get_live_streams', category_id: '9101' }),
      maxBytes: START_MAX_CATEGORY_BYTES.tv,
    });
    expect((await failureOf(list.text())).code).toBe('CATEGORY_TOO_LARGE');
    expect(await body(http, fixtureRequest({ action: 'get_live_categories' }))).toBe(
      readXtreamFixture('categories/live.json'),
    );
  });
});

describe('FixtureTransport scenarios', () => {
  it('has every scenario it documents', () => {
    const { http } = setup();
    for (const scenario of FIXTURE_SCENARIOS) {
      expect(() => http.use(scenario)).not.toThrow();
    }
  });

  it('slows answers down with slow and latencyMs', async () => {
    const { http, clock } = setup();
    http.use('slow');
    const slow = track(http.send(fixtureRequest()));
    await clock.advance(1_999);
    expect(slow.settled).toBe(false);
    await clock.advance(1);
    expect(slow.settled).toBe(true);
    http.use('ok', { latencyMs: 300 });
    const quick = track(http.send(fixtureRequest()));
    await clock.advance(299);
    expect(quick.settled).toBe(false);
    await clock.advance(1);
    expect((quick.value as HttpResponse).status).toBe(200);
  });

  it('answers 429 with Retry-After, then the normal answer', async () => {
    const { http } = setup();
    http.use('rate-limited', { route: 'get_vod_streams', times: 2 });
    const request = fixtureRequest({ action: 'get_vod_streams', category_id: '9201' });
    for (let i = 0; i < 2; i += 1) {
      const response = await http.send(request);
      expect([response.status, response.retryAfterMs]).toEqual([429, 2_000]);
    }
    const third = await http.send(request);
    expect([third.status, third.retryAfterMs]).toEqual([200, undefined]);
    http.use('rate-limited', { retryAfterMs: 5_000, times: 1 });
    expect((await http.send(fixtureRequest())).retryAfterMs).toBe(5_000);
  });

  it('answers 5xx with an HTML page, 503 unless status says otherwise', async () => {
    const { http } = setup();
    http.use('server-error');
    http.use('server-error', { status: 521, times: 1 });
    const first = await http.send(fixtureRequest());
    expect([first.status, first.contentType]).toEqual([521, 'text/html; charset=UTF-8']);
    expect(await first.text()).toBe(readXtreamFixture('errors/server-error.html'));
    expect((await http.send(fixtureRequest())).status).toBe(503);
  });

  it.each([
    ['html', 'errors/html-error-page.html', 'text/html; charset=UTF-8'],
    ['empty-body', 'errors/empty-body.txt', 'text/html; charset=UTF-8'],
    ['null-body', 'errors/null.json', 'application/json'],
    ['truncated-json', 'errors/truncated-json.txt', 'application/json'],
  ] as const)('answers %s with %s', async (scenario, path, contentType) => {
    const { http } = setup();
    http.use(scenario);
    const response = await http.send(fixtureRequest({ action: 'get_live_categories' }));
    expect([response.status, response.contentType]).toEqual([200, contentType]);
    expect(await response.text()).toBe(readXtreamFixture(path));
  });

  it.each([
    'expired',
    'expired-by-date',
    'disabled',
    'banned',
    'unknown-status',
    'expires-in-days',
    'expires-soon',
    'expires-within-hour',
  ] as const)(
    'answers the account check with account/%s.json, and nothing else',
    async (scenario) => {
      const { http } = setup();
      http.use(scenario);
      expect(await body(http, fixtureRequest())).toBe(
        readXtreamFixture(`account/${scenario}.json`),
      );
      expect(await body(http, fixtureRequest({ action: 'get_live_categories' }))).toBe(
        readXtreamFixture('categories/live.json'),
      );
    },
  );

  it('refuses the login on every player_api call, not on streams', async () => {
    const { http } = setup();
    http.use('refused-login');
    const refused = readXtreamFixture('account/refused.json');
    expect(await body(http, fixtureRequest())).toBe(refused);
    expect(await body(http, fixtureRequest({ action: 'get_vod_info', vod_id: '92001' }))).toBe(
      refused,
    );
    const stream = await http.send(streamRequest(streamUrl('/live/USER/PASS/91001.ts')));
    expect(stream.finalUrl.startsWith(FIXTURE_STREAM_ORIGIN)).toBe(true);
  });

  it('fails at once when unreachable or offline', async () => {
    const { http } = setup();
    http.use('unreachable', { times: 1 });
    expect(await failureOf(http.send(fixtureRequest()))).toEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'check-account',
    });
    http.use('offline', { times: 1 });
    expect(await failureOf(http.send(fixtureRequest({ action: 'get_series_categories' })))).toEqual(
      { code: 'DEVICE_OFFLINE', op: 'load-categories' },
    );
    expect(http.requests().map((r) => r.outcome)).toEqual(['unreachable', 'offline']);
    expect(http.stats().inFlight).toBe(0);
  });

  it('fails while the body is read after a reset', async () => {
    const { http } = setup();
    http.use('reset');
    const response = await http.send(fixtureRequest({ action: 'get_vod_categories' }));
    expect(response.status).toBe(200);
    expect(await failureOf(response.text())).toEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'load-categories',
    });
    expect(http.requests()[0]?.outcome).toBe('reset');
  });

  it('answers only the requests whose query matches params', async () => {
    const { http } = setup();
    http.use('server-error', { params: { category_id: '9201' } });
    const hit = fixtureRequest({ action: 'get_vod_streams', category_id: '9201' });
    const miss = fixtureRequest({ action: 'get_live_streams', category_id: '9101' });
    expect((await http.send(hit)).status).toBe(503);
    expect((await http.send(miss)).status).toBe(200);
  });

  it('lets the newest scenario answer first', async () => {
    const { http } = setup();
    http.use('server-error');
    http.use('rate-limited', { times: 1 });
    expect((await http.send(fixtureRequest())).status).toBe(429);
    expect((await http.send(fixtureRequest())).status).toBe(503);
  });

  it('serves custom replies from a fixture or a literal body', async () => {
    const { http } = setup();
    http.use({ fixture: 'account/expired.json' }, { route: 'account', times: 1 });
    http.use({ body: '{"x":1}', status: 202, retryAfterMs: 7 }, { route: 'get_vod_info' });
    http.use({}, { route: 'get_series_info' });
    http.use({ body: 'plain', contentType: 'text/plain' }, { route: 'get_short_epg' });
    expect(await body(http, fixtureRequest())).toBe(readXtreamFixture('account/expired.json'));
    const info = await http.send(fixtureRequest({ action: 'get_vod_info', vod_id: '1' }));
    expect([info.status, info.contentType, info.retryAfterMs]).toEqual([
      202,
      'application/json',
      7,
    ]);
    expect(await info.text()).toBe('{"x":1}');
    expect(await body(http, fixtureRequest({ action: 'get_series_info', series_id: '1' }))).toBe(
      '',
    );
    const epg = await http.send(fixtureRequest({ action: 'get_short_epg', stream_id: '1' }));
    expect([epg.contentType, await epg.text()]).toEqual(['text/plain', 'plain']);
  });

  it('rejects an unknown fixture, a fixture with a body, and times below 1', () => {
    const { http } = setup();
    expect(() => http.use({ fixture: 'account/none.json' })).toThrow(/no fixture/);
    expect(() => http.use({ fixture: 'account/active.json', body: '' })).toThrow(TypeError);
    expect(() => http.use('ok', { times: 0 })).toThrow(RangeError);
  });
});

describe('FixtureTransport timeouts and aborts', () => {
  it('fails at timeoutMs when nothing answers', async () => {
    const { http, clock } = setup();
    http.use('timeout');
    const pending = track(http.send(fixtureRequest({ action: 'get_live_categories' })));
    await clock.advance(9_999);
    expect(pending.settled).toBe(false);
    await clock.advance(1);
    expect((pending.error as AppFailure).error).toEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'load-categories',
    });
    expect(http.stats()).toMatchObject({ timedOut: 1, inFlight: 0 });
    expect(http.requests()[0]?.outcome).toBe('timeout');
    expect(clock.pending).toBe(0);
  });

  it('fails at timeoutMs when the headers or the body are later', async () => {
    const { http, clock } = setup();
    http.use('ok', { latencyMs: 15_000, times: 1 });
    const late = track(http.send(fixtureRequest()));
    await clock.advance(10_000);
    expect((late.error as AppFailure).error.code).toBe('PROVIDER_UNREACHABLE');

    http.use('ok', { bodyLatencyMs: 20_000 });
    const response = await http.send(fixtureRequest({ action: 'get_short_epg', stream_id: '1' }));
    const text = track(response.text());
    await clock.advance(4_999);
    expect(text.settled).toBe(false);
    await clock.advance(1);
    expect((text.error as AppFailure).error).toEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'load-epg',
    });
    expect(http.stats().timedOut).toBe(2);
  });

  it('reads the body after bodyLatencyMs within the timeout', async () => {
    const { http, clock } = setup();
    http.use('ok', { bodyLatencyMs: 1_000 });
    const response = await http.send(fixtureRequest());
    const text = track(response.text());
    await clock.advance(1_000);
    expect(text.value).toBe(readXtreamFixture('account/active.json'));
    expect(clock.pending).toBe(0);
  });

  it('rejects with UNKNOWN when aborted before, during or after the headers', async () => {
    const { http, clock } = setup();
    const before = new AbortController();
    before.abort();
    expect(await failureOf(http.send(fixtureRequest({}, { signal: before.signal })))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
      details: 'aborted',
    });

    http.use('slow', { times: 1 });
    const during = new AbortController();
    const waiting = track(http.send(fixtureRequest({}, { signal: during.signal })));
    await clock.advance(500);
    during.abort();
    await flush();
    expect((waiting.error as AppFailure).error.code).toBe('UNKNOWN');

    http.use('ok', { bodyLatencyMs: 1_000, times: 1 });
    const reading = new AbortController();
    const response = await http.send(fixtureRequest({}, { signal: reading.signal }));
    const text = track(response.text());
    reading.abort();
    await flush();
    expect((text.error as AppFailure).error.details).toBe('aborted');

    expect(http.stats()).toMatchObject({ aborted: 3, inFlight: 0 });
    expect(http.requests().map((r) => r.outcome)).toEqual(['aborted', 'aborted', 'aborted']);
    expect(clock.pending).toBe(0);
  });

  it('ignores an abort after the body was read', async () => {
    const { http } = setup();
    const controller = new AbortController();
    await body(http, fixtureRequest({}, { signal: controller.signal }));
    controller.abort();
    expect(http.stats().aborted).toBe(0);
    expect(http.requests()[0]?.outcome).toBe('read');
  });

  it('refuses a second read of the body', async () => {
    const { http } = setup();
    const response = await http.send(fixtureRequest());
    await response.text();
    expect(await failureOf(response.text())).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
      details: 'body already read',
    });
  });

  it('counts requests in flight from send() until the body is read', async () => {
    const { http, clock } = setup();
    http.use('slow');
    const sends = [1, 2, 3].map(() => http.send(fixtureRequest()));
    expect(http.stats()).toMatchObject({ sent: 3, inFlight: 3, maxInFlight: 3 });
    await clock.advance(2_000);
    const responses = await Promise.all(sends);
    expect(http.stats().inFlight).toBe(3);
    await Promise.all(responses.map((r) => r.text()));
    expect(http.stats()).toMatchObject({ sent: 3, inFlight: 0, maxInFlight: 3 });
  });

  it('forgets scenarios, requests and counts on reset(), and stops open timers', async () => {
    const { http, clock } = setup();
    http.use('timeout');
    const stuck = track(http.send(fixtureRequest()));
    await flush();
    expect(clock.pending).toBe(1);
    http.reset();
    expect(clock.pending).toBe(0);
    await clock.advance(60_000);
    expect(stuck.settled).toBe(false);
    expect(http.requests()).toEqual([]);
    expect(http.stats()).toEqual({
      sent: 0,
      inFlight: 0,
      maxInFlight: 0,
      aborted: 0,
      timedOut: 0,
      streamRedirects: 0,
      unfilteredLists: 0,
    });
    expect((await http.send(fixtureRequest())).status).toBe(200);
  });
});

describe('FixtureTransport streams (research §2.4)', () => {
  it('follows the 302 to a fresh token on another host', async () => {
    const { http } = setup();
    const url = streamUrl('/live/USER/PASS/91001.m3u8');
    const first = await http.send(streamRequest(url));
    const second = await http.send(streamRequest(url));
    expect(first.status).toBe(200);
    expect(first.contentType).toBe('application/x-mpegurl');
    expect(first.finalUrl).toMatch(
      /^http:\/\/edge\.provider\.example:8080\/play\/token\w+\/91001\.m3u8$/,
    );
    expect(second.finalUrl).not.toBe(first.finalUrl);
    expect(first.finalUrl).not.toMatch(/USER|PASS/);
    expect(await first.text()).toMatch(/^#EXTM3U\n/);
    expect(http.stats().streamRedirects).toBe(2);
    // The redirect target answers on its own, as long as the test needs it.
    const again = await http.send(streamRequest(second.finalUrl));
    expect([again.status, again.finalUrl, again.contentType]).toEqual([
      200,
      second.finalUrl,
      'application/x-mpegurl',
    ]);
    expect(http.stats().streamRedirects).toBe(2);
  });

  it.each([
    ['/movie/USER/PASS/92001.mkv', 'video/x-matroska', '/92001.mkv'],
    ['/series/USER/PASS/94001.MP4', 'video/mp4', '/94001.mp4'],
    ['/live/USER/PASS/91001', 'video/mp2t', '/91001.ts'],
    ['/movie/USER/PASS/92002.webm', 'application/octet-stream', '/92002.webm'],
  ])('answers %s as %s', async (path, contentType, tail) => {
    const { http } = setup();
    const response = await http.send(streamRequest(streamUrl(path)));
    expect(response.contentType).toBe(contentType);
    expect(response.finalUrl.startsWith(FIXTURE_STREAM_ORIGIN)).toBe(true);
    expect(response.finalUrl.endsWith(tail)).toBe(true);
    expect(await response.text()).toBe('');
  });

  it('answers 401 to wrong credentials, without a redirect', async () => {
    const { http } = setup();
    const url = streamUrl('/live/USER/PASS_2/91001.ts');
    const response = await http.send(streamRequest(url));
    expect([response.status, response.finalUrl]).toEqual([401, url]);
    expect(http.stats().streamRedirects).toBe(0);
  });

  it('lets a test replace the stream answer', async () => {
    const { http } = setup();
    http.use({ status: 404 }, { route: 'stream' });
    const response = await http.send(streamRequest(streamUrl('/live/USER/PASS/91001.ts')));
    expect(response.status).toBe(404);
    expect((await http.send(fixtureRequest())).status).toBe(200);
  });
});

describe('fixture helpers', () => {
  it('builds player_api URLs on the fixture panel', () => {
    const params: FixtureParams = { action: 'get_vod_info', vod_id: '92001' };
    expect(fixtureApiUrl(params)).toBe(
      'http://provider.example:8080/player_api.php?username=USER&password=PASS&action=get_vod_info&vod_id=92001',
    );
    expect(fixtureRequest(params, { priority: 'user', retry: 'never' })).toMatchObject({
      op: 'load-detail',
      timeoutMs: 10_000,
      endpoint: 'get_vod_info',
      priority: 'user',
      retry: 'never',
    });
  });

  it('reads only folder/file paths', () => {
    expect(() => readXtreamFixture('../package.json')).toThrow(/not a fixture path/);
    expect(() => readXtreamFixture('account/none.json')).toThrow();
  });
});
