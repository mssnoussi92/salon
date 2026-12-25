import { describe, expect, it } from 'vitest';
import {
  AppFailure,
  fail,
  type AppError,
  type CatalogueKind,
  type ItemSummary,
  type MovieDetail,
  type Programme,
  type SeriesDetail,
} from '../../domain/index.ts';
import {
  MB,
  START_MAX_CATEGORY_BYTES,
  type Clock,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type LogFields,
  type Logger,
  type SourceCallOpts,
  type SourceDeps,
  type SourceProvider,
} from '../../ports/index.ts';
import { createXtreamProvider, XTREAM_PAGE_SIZE } from './provider.ts';

// Placeholders only (AGENTS.md rule 2). The fixture-driven tests (every quirk of QA-01b's files,
// FixtureTransport behind the real RequestScheduler) are in @salon/test-fixtures, which depends on
// the core: src/xtream/provider.test.ts and src/xtream/details.test.ts.
const BASE = 'http://provider.example:8080';
const NOW = 1_796_688_000_000;
const SESSION = { config: { baseUrl: BASE }, secrets: { username: 'USER', password: 'PASS' } };

type Reply =
  | { readonly status: number; readonly body: string; readonly retryAfterMs?: number }
  | { readonly reject: Error }
  | { readonly status: number; readonly bodyFails: Error };

/** Answers every request with the next reply (the last one repeats) and records what it got. */
class FakeTransport implements HttpTransport {
  readonly kind = 'fetch';
  readonly canSetRestrictedHeaders = false;
  readonly requests: HttpRequest[] = [];
  bodiesRead = 0;
  private readonly replies: Reply[];

  constructor(...replies: Reply[]) {
    this.replies = replies;
  }

  send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const reply = this.replies.length > 1 ? this.replies.shift() : this.replies[0];
    if (reply === undefined) throw new Error('no reply');
    if ('reject' in reply) return Promise.reject(reply.reject);
    const text = (): Promise<string> => {
      this.bodiesRead += 1;
      return 'bodyFails' in reply ? Promise.reject(reply.bodyFails) : Promise.resolve(reply.body);
    };
    return Promise.resolve({
      status: reply.status,
      finalUrl: request.url,
      ...('retryAfterMs' in reply && reply.retryAfterMs !== undefined
        ? { retryAfterMs: reply.retryAfterMs }
        : {}),
      text,
    });
  }
}

class RecordingLogger implements Logger {
  readonly entries: { level: string; message: string; fields?: LogFields }[] = [];
  debug(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'debug', message, ...(fields ? { fields } : {}) });
  }
  info(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'info', message, ...(fields ? { fields } : {}) });
  }
  warn(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'warn', message, ...(fields ? { fields } : {}) });
  }
  error(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'error', message, ...(fields ? { fields } : {}) });
  }
}

const clock: Clock = { now: () => NOW, monotonic: () => 0, after: () => () => undefined };

function setup(...replies: Reply[]): {
  http: FakeTransport;
  log: RecordingLogger;
  provider: SourceProvider;
} {
  const http = new FakeTransport(...replies);
  const log = new RecordingLogger();
  const deps: SourceDeps = { http, clock, log, role: 'device' };
  return { http, log, provider: createXtreamProvider(SESSION, deps) };
}

const json = (value: unknown, status = 200): Reply => ({ status, body: JSON.stringify(value) });
const ACTIVE = {
  user_info: { username: 'USER', password: 'PASS', auth: 1, status: 'Active', exp_date: null },
  server_info: { timestamp_now: NOW / 1000 },
};

async function collect(pages: AsyncIterable<ItemSummary[]>): Promise<ItemSummary[][]> {
  const out: ItemSummary[][] = [];
  for await (const page of pages) out.push(page);
  return out;
}

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

const films = (count: number, from = 1): unknown[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `Example Film ${from + i}`,
    stream_id: from + i,
    container_extension: 'mp4',
  }));

describe('createXtreamProvider', () => {
  it('is the Xtream source of the config’s address', () => {
    const { provider } = setup(json([]));
    expect(provider.type).toBe('xtream');
    expect(provider.sourceKey).toBe('xtream:http://provider.example:8080');
  });

  it.each([
    [{ config: { baseUrl: 'mailto:x' }, secrets: SESSION.secrets }],
    [{ config: SESSION.config, secrets: { username: 'USER' } }],
    [{ config: SESSION.config, secrets: { password: 'PASS' } }],
    [{ config: SESSION.config, secrets: { username: '', password: 'PASS' } }],
  ])('refuses a session that was not parsed: %j', (session) => {
    const deps: SourceDeps = {
      http: new FakeTransport(),
      clock,
      log: new RecordingLogger(),
      role: 'device',
    };
    expect(() => createXtreamProvider(session, deps)).toThrow(RangeError);
  });

  it('secretsForRedaction lists the credentials and their encoded forms', () => {
    const deps: SourceDeps = {
      http: new FakeTransport(),
      clock,
      log: new RecordingLogger(),
      role: 'device',
    };
    const provider = createXtreamProvider(
      { config: SESSION.config, secrets: { username: 'USER', password: 'p@ss w!' } },
      deps,
    );
    expect(provider.secretsForRedaction()).toStrictEqual([
      'USER',
      'p@ss w!',
      'p%40ss+w%21',
      'p%40ss%20w!',
    ]);
  });
});

describe('requests (03 §6.2, SourceCallOpts)', () => {
  it('the account check: player_api.php without an action, 10 s, never retried', async () => {
    const { http, provider } = setup(json(ACTIVE));
    await provider.checkAccount();
    expect(http.requests).toStrictEqual([
      {
        url: `${BASE}/player_api.php?username=USER&password=PASS`,
        timeoutMs: 10_000,
        endpoint: 'player_api',
        op: 'check-account',
        retry: 'never',
      },
    ]);
  });

  it.each([
    ['live', 'get_live_categories'],
    ['movie', 'get_vod_categories'],
    ['series', 'get_series_categories'],
  ] as const)('categories of %s: %s, load-categories, 10 s', async (kind, action) => {
    const { http, provider } = setup(json([]));
    await provider.listCategories(kind);
    expect(http.requests).toStrictEqual([
      {
        url: `${BASE}/player_api.php?username=USER&password=PASS&action=${action}`,
        timeoutMs: 10_000,
        endpoint: action,
        op: 'load-categories',
      },
    ]);
  });

  it.each([
    ['live', 'get_live_streams'],
    ['movie', 'get_vod_streams'],
    ['series', 'get_series'],
  ] as const)('items of %s: %s with category_id, load-category, 30 s', async (kind, action) => {
    const { http, provider } = setup(json([]));
    await collect(provider.listItems(kind, '9201'));
    expect(http.requests).toStrictEqual([
      {
        url: `${BASE}/player_api.php?username=USER&password=PASS&action=${action}&category_id=9201`,
        timeoutMs: 30_000,
        endpoint: action,
        op: 'load-category',
        // The byte guard of a device composed without a limit: the TV's (ADR-0004 §7).
        maxBytes: 4 * MB,
      },
    ]);
  });

  it('copies the caller’s signal and lane into every request', async () => {
    const { http, provider } = setup(json(ACTIVE), json([]), json([]));
    const { signal } = new AbortController();
    await provider.checkAccount({ signal, priority: 'background' });
    await provider.listCategories('movie', { signal, priority: 'visible' });
    await collect(provider.listItems('movie', '9201', { signal, priority: 'user' }));
    expect(http.requests.map((r) => [r.signal, r.priority])).toStrictEqual([
      [signal, 'background'],
      [signal, 'visible'],
      [signal, 'user'],
    ]);
  });

  it('encodes credentials in the query string', async () => {
    const http = new FakeTransport(json([]));
    const deps: SourceDeps = { http, clock, log: new RecordingLogger(), role: 'device' };
    const provider = createXtreamProvider(
      { config: SESSION.config, secrets: { username: 'U&R', password: 'p@ss w' } },
      deps,
    );
    await provider.listCategories('live');
    expect(http.requests[0]?.url).toBe(
      `${BASE}/player_api.php?username=U%26R&password=p%40ss+w&action=get_live_categories`,
    );
  });

  it.each(['', ' ', '9201&action=get_vod_streams', '../9201'])(
    'never asks for an unfiltered or widened list: category %j (US-55 AC1)',
    async (categoryId) => {
      const { http, provider } = setup(json(films(3)));
      expect(await failureOf(collect(provider.listItems('movie', categoryId)))).toStrictEqual({
        code: 'UNKNOWN',
        op: 'load-category',
        details: 'invalid-category-id',
      });
      expect(http.requests).toHaveLength(0);
    },
  );
});

describe('answers', () => {
  it('checkAccount returns the status, checked at the device time', async () => {
    const { provider } = setup(json(ACTIVE));
    expect(await provider.checkAccount()).toStrictEqual({
      state: 'active',
      rawState: 'Active',
      expiresAt: null,
      clockOffsetMs: 0,
      checkedAt: NOW,
    });
  });

  it('listItems cuts a category into pages of 500, in panel order', async () => {
    const { provider } = setup(json(films(1_201)));
    const pages = await collect(provider.listItems('movie', '9201'));
    expect(pages.map((page) => page.length)).toStrictEqual([500, 500, 201]);
    expect(XTREAM_PAGE_SIZE).toBe(500);
    expect(pages.flat().map((item) => item.id)).toStrictEqual(
      Array.from({ length: 1_201 }, (_, i) => String(i + 1)),
    );
  });

  it('an empty category has no page', async () => {
    const { provider } = setup(json([]));
    expect(await collect(provider.listItems('live', '9107'))).toStrictEqual([]);
  });

  it('accepts a list sent as an object keyed by index', async () => {
    const { provider } = setup(json({ '0': films(1)[0], '3': films(1, 4)[0] }));
    const pages = await collect(provider.listItems('movie', '9201'));
    expect(pages.flat().map((item) => item.id)).toStrictEqual(['1', '4']);
  });

  it('an abort between pages ends the iteration (03 §3.4.3)', async () => {
    const { provider } = setup(json(films(1_200)));
    const controller = new AbortController();
    const seen: number[] = [];
    const error = await failureOf(
      (async () => {
        for await (const page of provider.listItems('movie', '9201', {
          signal: controller.signal,
        })) {
          seen.push(page.length);
          controller.abort();
        }
      })(),
    );
    expect(error).toStrictEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(seen).toStrictEqual([500]);
  });

  it('skips broken and repeated items and logs how many, never their text (US-55 AC6)', async () => {
    const { log, provider } = setup(
      json([...films(2), null, { name: 'Example without ID' }, films(1)[0], 'x']),
    );
    const pages = await collect(provider.listItems('movie', '9201'));
    expect(pages.flat().map((item) => item.id)).toStrictEqual(['1', '2']);
    expect(log.entries).toStrictEqual([
      {
        level: 'warn',
        message: 'skipped broken provider entries',
        fields: {
          code: 'DATA_PARTIAL',
          op: 'load-category',
          endpoint: 'get_vod_streams',
          kind: 'movie',
          categoryId: '9201',
          entries: 6,
          skipped: 4,
        },
      },
    ]);
  });

  it('logs the skipped items before the first page, so a consumer that stops early keeps it', async () => {
    const { log, provider } = setup(json([...films(XTREAM_PAGE_SIZE + 1), null]));
    const seen: { readonly items: number; readonly logged: unknown[] }[] = [];
    for await (const page of provider.listItems('movie', '9201')) {
      seen.push({ items: page.length, logged: log.entries.map((e) => e.fields) });
      break;
    }
    const logged = {
      code: 'DATA_PARTIAL',
      op: 'load-category',
      endpoint: 'get_vod_streams',
      kind: 'movie',
      categoryId: '9201',
      entries: XTREAM_PAGE_SIZE + 2,
      skipped: 1,
    };
    expect(seen).toStrictEqual([{ items: XTREAM_PAGE_SIZE, logged: [logged] }]);
    expect(log.entries.map((e) => e.fields)).toStrictEqual([logged]);
  });

  it('logs skipped categories, and nothing when none was skipped', async () => {
    const good = { category_id: '1', category_name: 'A' };
    const { log, provider } = setup(json([good, { category_name: 'B' }]), json([good]));
    expect(await provider.listCategories('series')).toHaveLength(1);
    expect(log.entries.map((e) => e.fields)).toStrictEqual([
      {
        code: 'DATA_PARTIAL',
        op: 'load-categories',
        endpoint: 'get_series_categories',
        kind: 'series',
        categoryId: undefined,
        entries: 2,
        skipped: 1,
      },
    ]);
    await provider.listCategories('series');
    expect(log.entries).toHaveLength(1);
  });
});

describe('failures (03 §6.1)', () => {
  it.each([
    [401, 'AUTH_REFUSED'],
    [403, 'AUTH_REFUSED'],
    [429, 'PROVIDER_DOWN'],
    [503, 'PROVIDER_DOWN'],
    [522, 'PROVIDER_DOWN'],
    [404, 'NOT_XTREAM'],
  ])('HTTP %i → %s on every call, the error page read and dropped', async (status, code) => {
    const { http, provider } = setup({ status, body: '<html>Example</html>' });
    const calls = [
      provider.checkAccount(),
      provider.listCategories('live'),
      collect(provider.listItems('live', '9101')),
    ];
    for (const call of calls) {
      const error = await failureOf(call);
      expect(error.code).toBe(code);
      expect(error.httpStatus).toBe(status);
    }
    expect(http.bodiesRead).toBe(3);
  });

  it('a 429 keeps the Retry-After it came with', async () => {
    const { provider } = setup({ status: 429, body: '', retryAfterMs: 2_000 });
    expect(await failureOf(provider.listCategories('movie'))).toStrictEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-categories',
      httpStatus: 429,
      retryAfterMs: 2_000,
    });
  });

  it('a body that is not Xtream JSON is NOT_XTREAM (US-04 AC5)', async () => {
    const { provider } = setup({ status: 200, body: '<!doctype html><p>Example</p>' });
    expect(await failureOf(provider.checkAccount())).toStrictEqual({
      code: 'NOT_XTREAM',
      op: 'check-account',
      details: 'html',
    });
  });

  it('refused credentials on a list call are AUTH_REFUSED', async () => {
    const { provider } = setup(json({ user_info: { auth: 0 } }));
    expect(await failureOf(collect(provider.listItems('series', '9301')))).toStrictEqual({
      code: 'AUTH_REFUSED',
      op: 'load-category',
    });
  });

  it.each([
    fail('PROVIDER_UNREACHABLE', 'load-category'),
    fail('DEVICE_OFFLINE', 'load-category'),
    fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4_200_000 }),
    fail('UNKNOWN', 'load-category'),
  ])('the transport’s failure passes on: %s', async (failure) => {
    const { provider } = setup({ reject: failure });
    expect(await failureOf(collect(provider.listItems('movie', '9201')))).toStrictEqual(
      failure.error,
    );
  });

  it('a failure while reading the body passes on too', async () => {
    const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4_200_000 });
    const { provider } = setup({ status: 200, bodyFails: tooLarge });
    expect(await failureOf(collect(provider.listItems('movie', '9201')))).toStrictEqual(
      tooLarge.error,
    );
  });

  it('a foreign error keeps no message; details holding a credential are dropped', async () => {
    const foreign = setup({ reject: new TypeError(`fetch ${BASE}/?username=USER&password=PASS`) });
    expect(await failureOf(foreign.provider.checkAccount())).toStrictEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
    const leaky = fail('PROVIDER_UNREACHABLE', 'check-account', { details: 'password=PASS' });
    const passed = setup({ reject: leaky });
    expect(await failureOf(passed.provider.checkAccount())).toStrictEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'check-account',
    });
  });
});

describe('no credentials in what the provider returns (03 §3.1 rule 6)', () => {
  it('statuses, categories, items and errors never hold the user name or password', async () => {
    const leakyImage = `${BASE}/images/1.png?username=USER&password=PASS`;
    const { provider } = setup(
      json(ACTIVE),
      json([{ category_id: '1', category_name: 'A' }]),
      json([{ name: 'A', stream_id: 1, stream_icon: leakyImage, direct_source: leakyImage }]),
      { status: 401, body: '' },
    );
    const outputs: unknown[] = [
      await provider.checkAccount(),
      await provider.listCategories('live'),
      await collect(provider.listItems('live', '1')),
      await failureOf(provider.checkAccount()),
    ];
    const text = JSON.stringify(outputs);
    expect(text).not.toContain('USER');
    expect(text).not.toContain('PASS');
  });

  it('details, programmes and their errors never hold them either', async () => {
    const leaky = `${BASE}/images/USER/PASS/1.jpg`;
    const { provider } = setup(
      json({ info: { movie_image: leaky, backdrop_path: [leaky] }, movie_data: { name: 'A' } }),
      json({ info: { name: 'B', cover: leaky }, episodes: { '1': [episode('1', leaky)] } }),
      json({ epg_listings: [programme(NOW / 1000 + 60, 'QQ==')] }),
      { status: 403, body: '' },
    );
    const outputs: unknown[] = [
      await movieDetail(provider, '1'),
      await seriesDetail(provider, '2'),
      await nowNext(provider, channel('3')),
      await failureOf(movieDetail(provider, '1')),
    ];
    const text = JSON.stringify(outputs);
    expect(text).not.toContain('USER');
    expect(text).not.toContain('PASS');
  });
});

// ---- CORE-04c: details, now/next, resolvePlayback, capabilities, listAllItems --------------------

/** A clock the test moves: `now` is the device time, `monotonic` drives the now/next pause. */
class TestClock implements Clock {
  time = NOW;
  mono = 0;
  now(): number {
    return this.time;
  }
  monotonic(): number {
    return this.mono;
  }
  after(): () => void {
    return () => undefined;
  }
}

function setupWith(
  options: {
    readonly clock?: Clock;
    readonly role?: SourceDeps['role'];
    readonly maxCategoryBytes?: number;
  },
  ...replies: Reply[]
): { http: FakeTransport; log: RecordingLogger; provider: SourceProvider } {
  const http = new FakeTransport(...replies);
  const log = new RecordingLogger();
  const deps: SourceDeps = {
    http,
    clock: options.clock ?? clock,
    log,
    role: options.role ?? 'device',
    ...(options.maxCategoryBytes === undefined
      ? {}
      : { maxCategoryBytes: options.maxCategoryBytes }),
  };
  return { http, log, provider: createXtreamProvider(SESSION, deps) };
}

// The optional members of the port, called as the data runtime calls them.
async function movieDetail(
  provider: SourceProvider,
  id: string,
  o?: SourceCallOpts,
): Promise<MovieDetail> {
  const detail = await provider.getMovieDetail?.(id, o);
  if (detail === undefined) throw new Error('no getMovieDetail');
  return detail;
}

async function seriesDetail(
  provider: SourceProvider,
  id: string,
  o?: SourceCallOpts,
): Promise<SeriesDetail> {
  const detail = await provider.getSeriesDetail?.(id, o);
  if (detail === undefined) throw new Error('no getSeriesDetail');
  return detail;
}

async function nowNext(
  provider: SourceProvider,
  item: ItemSummary,
  o?: SourceCallOpts,
): Promise<Programme[]> {
  const programmes = await provider.getNowNext?.(item, o);
  if (programmes === undefined) throw new Error('no getNowNext');
  return programmes;
}

function listAll(provider: SourceProvider, kind: CatalogueKind): AsyncIterable<ItemSummary[]> {
  // eslint-disable-next-line salon/no-list-all-items-on-device -- the role guard's own test (ADR-0004 §5)
  const pages = provider.listAllItems?.(kind);
  if (pages === undefined) throw new Error('no listAllItems');
  return pages;
}

const channel = (id: string, kind: ItemSummary['kind'] = 'live'): ItemSummary => ({
  kind,
  id,
  name: 'Example Channel',
  title: 'Example Channel',
  categoryIds: ['9101'],
});
const episode = (id: string, image?: string) => ({
  id,
  episode_num: 1,
  container_extension: 'mkv',
  ...(image === undefined ? {} : { info: { movie_image: image } }),
});
/** A listing starting at `start` (Unix seconds), an hour long, with a base64 title. */
const programme = (start: number, title = 'RXhhbXBsZSBOZXdz') => ({
  title,
  start_timestamp: String(start),
  stop_timestamp: start + 3_600,
});

describe('capabilities (ADR-0004 §2)', () => {
  it('declares what the Xtream source offers in v0.1', () => {
    expect(setup(json([])).provider.capabilities()).toStrictEqual({
      kinds: ['live', 'movie', 'series'],
      movieDetail: true,
      seriesDetail: true,
      nowNext: 'yes',
      fullEpg: 'none',
      catchup: false,
      accountStatus: true,
      liveFormats: ['m3u8', 'ts'],
      transport: 'browser',
      serverIndexable: true,
    });
  });
});

describe('detail and now/next requests (03 §6.2, SourceCallOpts)', () => {
  it.each([
    ['get_vod_info', 'vod_id', 'load-detail', 10_000],
    ['get_series_info', 'series_id', 'load-detail', 10_000],
    ['get_short_epg', 'stream_id', 'load-epg', 5_000],
  ] as const)('%s with %s: %s, %i ms', async (action, param, op, timeoutMs) => {
    const { http, provider } = setup(json({ info: [], episodes: [], epg_listings: [] }));
    if (action === 'get_vod_info') await movieDetail(provider, '9');
    if (action === 'get_series_info') await seriesDetail(provider, '9');
    if (action === 'get_short_epg') await nowNext(provider, channel('9'));
    expect(http.requests).toStrictEqual([
      {
        url: `${BASE}/player_api.php?username=USER&password=PASS&action=${action}&${param}=9`,
        timeoutMs,
        endpoint: action,
        op,
      },
    ]);
  });

  it('copies the caller’s signal and lane into every request', async () => {
    const { http, provider } = setup(json({ epg_listings: [] }));
    const { signal } = new AbortController();
    await movieDetail(provider, '1', { signal, priority: 'background' });
    await seriesDetail(provider, '2', { signal, priority: 'visible' });
    await nowNext(provider, channel('3'), { signal, priority: 'user' });
    expect(http.requests.map((r) => [r.signal, r.priority])).toStrictEqual([
      [signal, 'background'],
      [signal, 'visible'],
      [signal, 'user'],
    ]);
  });

  it.each(['', ' 1', '1&action=get_vod_streams', '../1'])(
    'an ID that is not a provider ID sends nothing: %j',
    async (id) => {
      const { http, provider } = setup(json([]));
      const errors = [
        await failureOf(movieDetail(provider, id)),
        await failureOf(seriesDetail(provider, id)),
        await failureOf(nowNext(provider, channel(id))),
      ];
      expect(errors).toStrictEqual([
        { code: 'UNKNOWN', op: 'load-detail', details: 'invalid-id' },
        { code: 'UNKNOWN', op: 'load-detail', details: 'invalid-id' },
        { code: 'UNKNOWN', op: 'load-epg', details: 'invalid-id' },
      ]);
      expect(http.requests).toHaveLength(0);
    },
  );

  it.each(['movie', 'series', 'episode'] as const)(
    'now/next is for channels only: %s',
    async (kind) => {
      const { http, provider } = setup(json([]));
      expect(await failureOf(nowNext(provider, channel('1', kind)))).toStrictEqual({
        code: 'UNKNOWN',
        op: 'load-epg',
        details: 'not-a-channel',
      });
      expect(http.requests).toHaveLength(0);
    },
  );

  it.each([
    [401, 'AUTH_REFUSED'],
    [429, 'PROVIDER_DOWN'],
    [503, 'PROVIDER_DOWN'],
    [404, 'NOT_XTREAM'],
  ])('HTTP %i → %s on details and now/next', async (status, code) => {
    const { provider } = setup({ status, body: '<html>Example</html>' });
    const errors = [
      await failureOf(movieDetail(provider, '1')),
      await failureOf(seriesDetail(provider, '2')),
      await failureOf(nowNext(provider, channel('3'))),
    ];
    expect(errors.map((e) => [e.code, e.op, e.httpStatus])).toStrictEqual([
      [code, 'load-detail', status],
      [code, 'load-detail', status],
      [code, 'load-epg', status],
    ]);
  });

  it('a body that is not Xtream JSON is NOT_XTREAM', async () => {
    const { provider } = setup({ status: 200, body: '<!doctype html>' });
    expect(await failureOf(seriesDetail(provider, '2'))).toStrictEqual({
      code: 'NOT_XTREAM',
      op: 'load-detail',
      details: 'html',
    });
  });
});

describe('details (MOV-02, SER-02)', () => {
  it('getMovieDetail reads the answer for the ID asked for', async () => {
    const { provider } = setup(
      json({ info: { plot: 'A plot.' }, movie_data: { name: 'A', container_extension: 'mp4' } }),
    );
    expect(await movieDetail(provider, '92002')).toStrictEqual({
      id: '92002',
      tags: [],
      plot: 'A plot.',
      summary: {
        kind: 'movie',
        id: '92002',
        name: 'A',
        title: 'A',
        categoryIds: [],
        container: 'mp4',
      },
    });
  });

  it('getSeriesDetail stamps fetchedAt and logs skipped episodes, never their text', async () => {
    const { log, provider } = setup(
      json({ episodes: { '1': [episode('1'), { title: 'Example without ID' }, episode('1')] } }),
    );
    const detail = await seriesDetail(provider, '93001');
    expect(detail.fetchedAt).toBe(NOW);
    expect(detail.episodes.map((e) => e.id)).toStrictEqual(['1']);
    expect(log.entries).toStrictEqual([
      {
        level: 'warn',
        message: 'skipped broken provider entries',
        fields: {
          code: 'DATA_PARTIAL',
          op: 'load-detail',
          endpoint: 'get_series_info',
          kind: 'series',
          id: '93001',
          entries: 3,
          skipped: 2,
        },
      },
    ]);
  });
});

describe('now/next (EPG-01, US-23)', () => {
  const T = NOW / 1000;

  it('decodes the listings and keeps what is on or to come, by start time', async () => {
    const { log, provider } = setup(
      json({
        epg_listings: [
          programme(T + 3_600, 'QUI='),
          programme(T - 1_800, 'QQ=='),
          programme(T - 7_200, 'QUJD'),
          { title: '' },
        ],
      }),
    );
    expect(await nowNext(provider, channel('91001'))).toStrictEqual([
      { channelId: '91001', title: 'A', start: (T - 1_800) * 1000, end: (T + 1_800) * 1000 },
      { channelId: '91001', title: 'AB', start: (T + 3_600) * 1000, end: (T + 7_200) * 1000 },
    ]);
    expect(log.entries.map((e) => e.fields)).toStrictEqual([
      {
        code: 'DATA_PARTIAL',
        op: 'load-epg',
        endpoint: 'get_short_epg',
        kind: 'live',
        id: '91001',
        entries: 4,
        skipped: 1,
      },
    ]);
  });

  it('an empty answer is no programme, not an error (G0-6)', async () => {
    const { log, provider } = setup(json({ epg_listings: [] }));
    expect(await nowNext(provider, channel('91002'))).toStrictEqual([]);
    expect(log.entries).toStrictEqual([]);
  });

  it('uses the server’s clock from the last account check (US-09 AC3), not the device’s', async () => {
    // The device runs an hour behind the server: by the server's clock, the first programme ended.
    const listings = json({ epg_listings: [programme(T - 1_800), programme(T + 1_800)] });
    const ahead = json({ ...ACTIVE, server_info: { timestamp_now: T + 3_600 } });
    const { provider } = setup(listings, ahead, listings);
    expect(await nowNext(provider, channel('1'))).toHaveLength(2);
    expect((await provider.checkAccount()).clockOffsetMs).toBe(3_600_000);
    expect((await nowNext(provider, channel('1'))).map((p) => p.start)).toStrictEqual([
      (T + 1_800) * 1000,
    ]);
  });

  it('an account check without the server’s time keeps the last offset', async () => {
    const ahead = json({ ...ACTIVE, server_info: { timestamp_now: T + 3_600 } });
    const noTime = json({ ...ACTIVE, server_info: [] });
    const listings = json({ epg_listings: [programme(T - 1_800), programme(T + 1_800)] });
    const { provider } = setup(ahead, noTime, listings);
    await provider.checkAccount();
    await provider.checkAccount();
    expect(await nowNext(provider, channel('1'))).toHaveLength(1);
  });

  it('after 3 failures in a row, sends nothing for an hour and answers [] (US-23 AC3)', async () => {
    const testClock = new TestClock();
    const { http, log, provider } = setupWith(
      { clock: testClock },
      { status: 503, body: '' },
      { status: 503, body: '' },
      { status: 200, body: 'not json' },
      json({ epg_listings: [programme(T + 60)] }),
    );
    for (const code of ['PROVIDER_DOWN', 'PROVIDER_DOWN', 'NOT_XTREAM']) {
      expect((await failureOf(nowNext(provider, channel('1')))).code).toBe(code);
    }
    expect(log.entries.filter((e) => e.level === 'info')).toStrictEqual([
      {
        level: 'info',
        message: 'now/next paused after failures in a row',
        fields: {
          op: 'load-epg',
          endpoint: 'get_short_epg',
          code: 'NOT_XTREAM',
          failures: 3,
          pauseMs: 3_600_000,
        },
      },
    ]);
    testClock.mono = 3_600_000 - 1;
    expect(await nowNext(provider, channel('1'))).toStrictEqual([]);
    expect(await nowNext(provider, channel('2'))).toStrictEqual([]);
    expect(http.requests).toHaveLength(3);
    testClock.mono = 3_600_000;
    expect(await nowNext(provider, channel('1'))).toHaveLength(1);
    expect(http.requests).toHaveLength(4);
  });

  it('a success resets the count', async () => {
    const down = { status: 503, body: '' };
    const ok = json({ epg_listings: [] });
    const { http, provider } = setup(down, down, ok, down, down, ok);
    for (let i = 0; i < 6; i += 1) await nowNext(provider, channel('1')).catch(() => undefined);
    expect(http.requests).toHaveLength(6);
  });

  it('an abort or an offline device is not a failure of the endpoint', async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = fail('UNKNOWN', 'load-epg', { details: 'aborted' });
    const offline = fail('DEVICE_OFFLINE', 'load-epg');
    const { http, provider } = setup(
      { reject: aborted },
      { reject: aborted },
      { reject: aborted },
      { reject: offline },
      { reject: offline },
      { reject: offline },
      json({ epg_listings: [] }),
    );
    for (let i = 0; i < 3; i += 1) {
      await failureOf(nowNext(provider, channel('1'), { signal: controller.signal }));
    }
    for (let i = 0; i < 3; i += 1) await failureOf(nowNext(provider, channel('1')));
    expect(await nowNext(provider, channel('1'))).toStrictEqual([]);
    expect(http.requests).toHaveLength(7);
  });
});

describe('resolvePlayback (ADR-0005; 03 §3.3)', () => {
  it('builds the original URL without any request, and logs nothing', async () => {
    const { http, log, provider } = setup(json([]));
    const source = await provider.resolvePlayback(
      { kind: 'episode', id: '94001', container: 'mkv' },
      { liveFormat: 'm3u8' },
    );
    expect(source).toStrictEqual({
      url: `${BASE}/series/USER/PASS/94001.mkv`,
      mode: 'vod',
      container: 'mkv',
    });
    expect(http.requests).toHaveLength(0);
    expect(log.entries).toHaveLength(0);
  });

  it('rejects with an AppFailure when the target makes no URL', async () => {
    const { provider } = setup(json([]));
    expect(
      await failureOf(provider.resolvePlayback({ kind: 'movie', id: '1' }, { liveFormat: 'ts' })),
    ).toStrictEqual({ code: 'UNKNOWN', op: 'play', details: 'no-container' });
  });

  it('the encoded credentials of the URL are in the redaction list', async () => {
    const http = new FakeTransport(json([]));
    const deps: SourceDeps = { http, clock, log: new RecordingLogger(), role: 'device' };
    const provider = createXtreamProvider(
      { config: SESSION.config, secrets: { username: 'U S', password: 'p@ss/w' } },
      deps,
    );
    const { url } = await provider.resolvePlayback({ kind: 'live', id: '1' }, { liveFormat: 'ts' });
    const path = url.slice(`${BASE}/live/`.length).split('/');
    expect(path.slice(0, 2).every((part) => provider.secretsForRedaction().includes(part))).toBe(
      true,
    );
  });
});

describe('listAllItems: server only (ADR-0004 §5; AGENTS.md rule 5)', () => {
  it.each(['live', 'movie', 'series'] as const)(
    'throws at the call on a device, before any request: %s',
    (kind) => {
      const { http, provider } = setup(json([]));
      let caught: unknown;
      try {
        listAll(provider, kind);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppFailure);
      expect((caught as AppFailure).error).toStrictEqual({
        code: 'UNKNOWN',
        op: 'load-category',
        details: 'list-all-items-on-device',
      });
      expect(http.requests).toHaveLength(0);
    },
  );

  it.each([
    ['movie', { stream_id: 1 }],
    ['series', { series_id: 1 }],
  ] as const)(
    'N6 the genre and the TMDB number of the %s list are the server’s alone',
    async (kind, id) => {
      const list = [{ ...id, name: 'Le Phare Gris', genre: ' Comedy, Drama ', tmdb: '2000000001' }];
      const server = setupWith({ role: 'server' }, json(list)).provider;
      const [[given] = []] = await collect(listAll(server, kind));
      expect(given?.genre).toBe('Comedy, Drama');
      expect(given?.tmdbId).toBe(2_000_000_001);
      const device = setupWith({ role: 'device' }, json(list)).provider;
      const [[kept] = []] = await collect(device.listItems(kind, '1'));
      expect(kept?.name).toBe('Le Phare Gris');
      expect(kept).not.toHaveProperty('genre');
      expect(kept).not.toHaveProperty('tmdbId');
    },
  );

  it('on the server: the unfiltered list, in pages, each item in its own categories', async () => {
    const all = films(XTREAM_PAGE_SIZE + 2).map((film, i) => ({
      ...(film as object),
      category_id: String(1 + (i % 2)),
    }));
    const { http, provider } = setupWith({ role: 'server' }, json([...all, null]));
    const pages = await collect(listAll(provider, 'movie'));
    expect(pages.map((page) => page.length)).toStrictEqual([XTREAM_PAGE_SIZE, 2]);
    expect(pages[0]?.slice(0, 2).map((item) => item.categoryIds)).toStrictEqual([['1'], ['2']]);
    expect(http.requests).toStrictEqual([
      {
        url: `${BASE}/player_api.php?username=USER&password=PASS&action=get_vod_streams`,
        timeoutMs: 30_000,
        endpoint: 'get_vod_streams',
        op: 'load-category',
      },
    ]);
  });
});

describe('the byte guard (ADR-0004 §7, US-26 AC5)', () => {
  /** One of each call the provider makes, then the `maxBytes` each request carried. */
  async function everyCall(provider: SourceProvider, http: FakeTransport) {
    await provider.checkAccount();
    await provider.listCategories('movie');
    for (const kind of ['live', 'movie', 'series'] as const) {
      await collect(provider.listItems(kind, '9201'));
    }
    await movieDetail(provider, '1');
    await seriesDetail(provider, '2');
    await nowNext(provider, channel('3'));
    return http.requests.map((r) => [r.endpoint, r.maxBytes]);
  }
  const reply = json({ ...ACTIVE, info: [], episodes: [], epg_listings: [] });

  it.each([START_MAX_CATEGORY_BYTES.tv, START_MAX_CATEGORY_BYTES.iphone, 32 * MB])(
    'a device puts its profile’s limit on every category’s items, and nowhere else: %i',
    async (maxCategoryBytes) => {
      const { http, provider } = setupWith({ maxCategoryBytes }, reply, json([]));
      expect(await everyCall(provider, http)).toStrictEqual([
        ['player_api', undefined],
        ['get_vod_categories', undefined],
        ['get_live_streams', maxCategoryBytes],
        ['get_vod_streams', maxCategoryBytes],
        ['get_series', maxCategoryBytes],
        ['get_vod_info', undefined],
        ['get_series_info', undefined],
        ['get_short_epg', undefined],
      ]);
    },
  );

  it('a device composed without a limit takes the smallest starting one, so it is never off', async () => {
    const { http, provider } = setupWith({}, json([]));
    await collect(provider.listItems('movie', '9201'));
    expect(http.requests[0]?.maxBytes).toBe(START_MAX_CATEGORY_BYTES.tv);
  });

  it('the server has none, unless it is given one; its whole lists never', async () => {
    const bare = setupWith({ role: 'server' }, json([]));
    await collect(bare.provider.listItems('movie', '9201'));
    await collect(listAll(bare.provider, 'movie'));
    expect(bare.http.requests.map((r) => r.maxBytes)).toStrictEqual([undefined, undefined]);
    const given = setupWith({ role: 'server', maxCategoryBytes: 64 * MB }, json([]));
    await collect(given.provider.listItems('movie', '9201'));
    await collect(listAll(given.provider, 'movie'));
    expect(given.http.requests.map((r) => r.maxBytes)).toStrictEqual([64 * MB, undefined]);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses a limit that is not a finite positive number: %d',
    (maxCategoryBytes) => {
      expect(() => setupWith({ maxCategoryBytes })).toThrow(RangeError);
    },
  );

  it('past the limit nothing is parsed: CATEGORY_TOO_LARGE passes on, no page, no log', async () => {
    const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4 * MB + 1 });
    const { http, log, provider } = setupWith(
      { maxCategoryBytes: 4 * MB },
      { status: 200, bodyFails: tooLarge },
    );
    const pages: ItemSummary[][] = [];
    const failure = await failureOf(
      (async () => {
        for await (const page of provider.listItems('movie', '9201')) pages.push(page);
      })(),
    );
    expect(failure).toStrictEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 4 * MB + 1,
    });
    expect(pages).toStrictEqual([]);
    expect(http.requests).toHaveLength(1);
    expect(log.entries).toStrictEqual([]);
  });
});
