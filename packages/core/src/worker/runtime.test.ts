// The data runtime as the worker composes it (CORE-07c): the real Xtream provider, the real
// RequestScheduler and CatalogueRepository, `salon-cache` in the in-memory storage, and a raw
// transport that answers placeholder JSON. The RPC around it is tested in worker.test.ts.
import { describe, expect, it } from 'vitest';
import type { DataClient } from '../data/index.ts';
import { CACHE_STORES } from '../data/index.ts';
import {
  ACCOUNT,
  failureOf,
  flush,
  RecordingLogger,
  testClock,
  type TestClock,
} from '../data/catalogue.test-support.ts';
import { CACHED_SEARCH } from '../data/search-cached.ts';
import { createCategoryTagger, fail, type AccountId, type ItemSummary } from '../domain/index.ts';
import {
  MB,
  type CapabilityLimits,
  type HttpRequest,
  type HttpResponse,
  type SearchRequest,
  type SourceDeps,
  type SourceFactory,
} from '../ports/index.ts';
import { xtreamFactory, type XtreamConfig } from '../sources/xtream/index.ts';
import { createDataRuntime } from './runtime.ts';
import {
  A,
  B,
  BASE,
  gatedStorage,
  PanelTransport,
  PASS,
  sessionRequest,
  USER,
  type GatedStorage,
} from './worker.test-support.ts';

interface Setup {
  readonly runtime: DataClient;
  readonly clock: TestClock;
  readonly transport: PanelTransport;
  readonly storage: GatedStorage;
  readonly log: RecordingLogger;
  /** Every set of secrets the runtime published, oldest first. */
  readonly published: (readonly string[])[];
  /** The last set published. */
  readonly held: () => readonly string[];
}

const TV_LIMITS: CapabilityLimits = { maxCategoryBytes: 4 * MB };

const FILM_SEARCH: SearchRequest = {
  q: 'film',
  kinds: ['movie'],
  excludeCategoryIds: {},
  includeAdultItems: true,
  limitPerKind: 50,
};

interface ComposeOptions {
  readonly limits?: CapabilityLimits;
  /** Shared by several runtimes: a reload of the page, with the same or another profile. */
  readonly storage?: GatedStorage;
  readonly transport?: PanelTransport;
  /** `salon-cache` opens only when the test releases the storage. */
  readonly holdCache?: boolean;
  readonly sources?: readonly SourceFactory<unknown>[];
}

function compose(options: ComposeOptions = {}): Setup {
  const transport = options.transport ?? new PanelTransport();
  const storage = options.storage ?? gatedStorage();
  storage.held = options.holdCache ?? false;
  const log = new RecordingLogger();
  const clock = testClock();
  const published: (readonly string[])[] = [];
  const runtime = createDataRuntime({
    tagger: createCategoryTagger(),
    transport,
    clock,
    log,
    storage,
    limits: options.limits ?? TV_LIMITS,
    onSecrets: (secrets) => published.push(secrets),
    random: () => 0,
    ...(options.sources === undefined ? {} : { sources: options.sources }),
  });
  return {
    runtime,
    clock,
    transport,
    storage,
    log,
    published,
    held: () => published[published.length - 1] ?? [],
  };
}

/**
 * Film category 1 is `bytes` long: past a request's `maxBytes` the byte guard refuses it after a
 * streamed count, just past the limit, as the raw transport does (CORE-04d).
 */
class GuardedTransport extends PanelTransport {
  bytes = 6 * MB;

  override send(request: HttpRequest): Promise<HttpResponse> {
    if (request.maxBytes === undefined || this.bytes <= request.maxBytes) {
      return super.send(request);
    }
    this.requests.push(request);
    return Promise.reject(
      fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: request.maxBytes + 65_536 }),
    );
  }
}

/** Every record in `salon-cache`, as text. */
const stored = (storage: GatedStorage): string =>
  JSON.stringify(
    Object.values(CACHE_STORES).map((store) => storage.memory.rows('salon-cache', store)),
  );

describe('the data runtime', () => {
  it('opens a session and serves its catalogue, cached in salon-cache without credentials', async () => {
    const { runtime, transport, storage, log } = compose();
    const capabilities = await runtime.openSession(sessionRequest(A));
    expect(capabilities.kinds).toEqual(['live', 'movie', 'series']);
    expect(log.find('data session opened')).toEqual([
      { level: 'info', message: 'data session opened', fields: { sourceType: 'xtream' } },
    ]);

    const categories = await runtime.catalogue(A).categories('movie', { priority: 'user' });
    expect(categories.origin).toBe('network');
    expect(categories.data.map((c) => [c.id, c.langTags])).toEqual([
      ['1', ['fr']],
      ['2', []],
    ]);
    const films = await runtime.catalogue(A).items('movie', '1');
    expect(films.data.map((f) => f.id)).toEqual(['101']);
    // Read again: from the cache, no second request.
    await expect(runtime.catalogue(A).categories('movie')).resolves.toMatchObject({
      origin: 'cache',
    });
    expect(transport.actions()).toEqual(['get_vod_categories', 'get_vod_streams']);
    // The requests carry the account; nothing stored does.
    expect(transport.requests[0]?.url).toContain(PASS);
    await flush();
    expect(stored(storage)).toContain('Example Film');
    expect(stored(storage)).not.toContain(PASS);
    expect(stored(storage)).not.toContain(USER);
  });

  it('gives the provider and the repository the profile’s limits', async () => {
    const created: SourceDeps[] = [];
    const spying: SourceFactory<XtreamConfig> = {
      ...xtreamFactory,
      create(session, deps) {
        created.push(deps);
        return xtreamFactory.create(session, deps);
      },
    };
    const { runtime, log } = compose({
      limits: { maxCategoryBytes: 1_234_567, cacheBudgetBytes: 1 },
      sources: [spying],
    });
    await runtime.openSession(sessionRequest(A));
    await runtime.checkDraft('xtream', { baseUrl: BASE }, { username: USER, password: PASS });
    // A device's provider (ADR-0004 §5) with its byte guard (§7), behind the one scheduler.
    expect(created).toHaveLength(2);
    for (const deps of created) {
      expect(deps).toMatchObject({ role: 'device', maxCategoryBytes: 1_234_567 });
      expect(deps.http).toBe(created[0]?.http);
      expect('stats' in deps.http).toBe(true);
    }
    await runtime.catalogue(A).categories('movie');
    await runtime.catalogue(A).items('movie', '1');
    // The cache budget: the second entry pushed the first out.
    await flush();
    expect(log.find('over budget')[0]?.fields).toMatchObject({ budgetBytes: 1, evicted: 1 });
  });

  it('asks once for a load that says so, and again and again for the others (CORE-21b)', async () => {
    const { runtime, clock, transport } = compose();
    await runtime.openSession(sessionRequest(A));
    transport.send = (request) => {
      transport.requests.push(request);
      return Promise.reject(fail('PROVIDER_UNREACHABLE', request.op));
    };
    const refused = { code: 'PROVIDER_UNREACHABLE', op: 'load-categories' };
    const catalogue = runtime.catalogue(A);
    expect(await failureOf(catalogue.categories('movie', { answerWithinMs: 6_000 }))).toEqual(
      refused,
    );
    expect(transport.requests).toHaveLength(1);
    const waiting = failureOf(catalogue.categories('movie'));
    for (const ms of [1_000, 2_000, 4_000]) {
      await flush();
      clock.advance(ms);
    }
    expect(await waiting).toEqual(refused);
    expect(transport.requests).toHaveLength(5);
  });

  it('lets a category refused under a smaller limit download under a larger one (OD-13 item 3)', async () => {
    const storage = gatedStorage();
    const transport = new GuardedTransport();
    const lists = (): number => transport.actions().filter((a) => a === 'get_vod_streams').length;
    const tv = compose({ storage, transport });
    await tv.runtime.openSession(sessionRequest(A));
    const refused = {
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 4 * MB + 65_536,
    };
    expect(await failureOf(tv.runtime.catalogue(A).items('movie', '1'))).toEqual(refused);
    await flush();
    // A reload with the same profile: refused from the marker, without a request.
    const reloaded = compose({ storage, transport });
    await reloaded.runtime.openSession(sessionRequest(A));
    expect(await failureOf(reloaded.runtime.catalogue(A).items('movie', '1'))).toEqual(refused);
    expect(lists()).toBe(1);
    // A build whose profile allows 12 MB: asked again at once, and the category fits.
    const raised = compose({ storage, transport, limits: { maxCategoryBytes: 12 * MB } });
    await raised.runtime.openSession(sessionRequest(A));
    const films = await raised.runtime.catalogue(A).items('movie', '1');
    expect(films).toMatchObject({ origin: 'network' });
    expect(films.data.map((f) => f.id)).toEqual(['101']);
    expect(lists()).toBe(2);
    expect(transport.requests.map((r) => r.maxBytes).filter(Boolean)).toEqual([4 * MB, 12 * MB]);
  });

  it('keeps what a search prepared until its account closes or a cache is cleared (CORE-16)', async () => {
    const { runtime, clock, log, transport } = compose();
    const open = async (accountId: AccountId): Promise<void> => {
      await runtime.openSession(sessionRequest(accountId));
      await runtime.catalogue(accountId).items('movie', '1');
      await flush();
    };
    /** The films found, and the items the search had to prepare. */
    const search = async (accountId: AccountId): Promise<readonly [number, number]> => {
      const lines = log.find('search: cached').length;
      let films: number | undefined;
      void runtime
        .catalogue(accountId)
        .searchCached?.(FILM_SEARCH)
        .then(({ groups }) => (films = groups.movie?.length));
      for (let turns = 0; turns < 200 && films === undefined; turns += 1) {
        await flush();
        clock.advance(0);
      }
      const [line] = log.find('search: cached').slice(lines);
      return [films ?? -1, Number(line?.fields?.['items'] ?? 0)];
    };
    await open(A);
    await open(B);
    expect([await search(A), await search(B)]).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect([await search(A), await search(B)]).toEqual([
      [1, 0],
      [1, 0],
    ]);
    // Closed and opened again: its rows went, the other account's stayed.
    await runtime.closeSession(A);
    await open(A);
    expect([await search(A), await search(B)]).toEqual([
      [1, 1],
      [1, 0],
    ]);
    // A list as long as the limit, opened last: no room is left for the other account's.
    const long = Array.from({ length: CACHED_SEARCH.maxItems }, (_, i) => ({
      stream_id: 1_000 + i,
      name: 'Example Film',
      container_extension: 'mp4',
      category_id: '1',
    }));
    transport.answers.set('get_vod_streams:1', long);
    clock.advance(1_000);
    await runtime.catalogue(A).items('movie', '1', { forceRefresh: true });
    await flush();
    expect([await search(A), await search(B)]).toEqual([
      [50, CACHED_SEARCH.maxItems],
      [0, 0],
    ]);
    // Cleared: its rows leave their room at once, before anyone searches that account again.
    await runtime.catalogue(A).clear('account');
    expect([await search(B), await search(A)]).toEqual([
      [1, 1],
      [0, 0],
    ]);
    await runtime.catalogue(A).clear('all');
    expect(await search(B)).toEqual([0, 0]);
  }, 60_000);

  it('searches only when a list being read from the cache is there (CORE-16)', async () => {
    const storage = gatedStorage();
    let release = (): void => undefined;
    let held = Promise.resolve();
    const open = storage.open.bind(storage);
    // The lists are read in a transaction, which the test holds; the search reads without one.
    storage.open = async (...args) => {
      const db = await open(...args);
      return { ...db, tx: (...tx) => held.then(() => db.tx(...tx)) };
    };
    const { runtime, clock, log } = compose({ storage });
    await runtime.openSession(sessionRequest(A));
    await runtime.catalogue(A).items('movie', '1');
    await flush();

    held = new Promise((resolve) => (release = resolve));
    const list = runtime.catalogue(A).items('movie', '1');
    const search = runtime.catalogue(A).searchCached?.(FILM_SEARCH);
    const turns = async (): Promise<void> => {
      for (let i = 0; i < 5; i += 1) {
        await flush();
        clock.advance(0);
      }
      await flush();
    };
    await turns();
    expect(log.find('search: cached')).toEqual([]);
    release();
    await expect(list).resolves.toMatchObject({ origin: 'cache' });
    await turns();
    expect(log.find('search: cached')).toHaveLength(1);
    expect((await search)?.groups.movie).toHaveLength(1);
  });

  it('builds a stream URL without any request', async () => {
    const { runtime, transport } = compose();
    await runtime.openSession(sessionRequest(A));
    const source = await runtime.resolvePlayback(
      A,
      { kind: 'movie', id: '101', container: 'mp4' },
      { liveFormat: 'm3u8' },
    );
    expect(source).toMatchObject({ mode: 'vod', container: 'mp4' });
    expect(source.url).toBe(`${BASE}/movie/${USER}/${PASS}/101.mp4`);
    expect(transport.requests).toHaveLength(0);
  });

  it('checks an open account in its row’s lane, never retried', async () => {
    const { runtime, transport } = compose();
    await runtime.openSession(sessionRequest(A));
    const signal = new AbortController().signal;
    await expect(runtime.checkAccount(A, signal)).resolves.toMatchObject({
      state: 'active',
      expiresAt: null,
      maxConnections: 1,
    });
    expect(transport.requests[0]).toMatchObject({ op: 'check-account', retry: 'never' });
    expect(transport.requests[0]?.priority).toBeUndefined();
  });

  it('publishes the secrets it holds: an open session’s until it closes', async () => {
    const { runtime, held, published } = compose();
    await runtime.openSession(sessionRequest(A));
    expect(held()).toEqual(expect.arrayContaining([USER, PASS]));
    await runtime.openSession(sessionRequest(B, 'p@ss w'));
    expect(held()).toEqual(
      expect.arrayContaining([USER, PASS, 'p@ss w', 'p%40ss+w', 'p%40ss%20w']),
    );
    await runtime.closeSession(A);
    expect(held()).not.toContain(PASS);
    await runtime.closeSession(B);
    expect(held()).toEqual([]);
    // Closing an account with no session changes nothing.
    const count = published.length;
    await runtime.closeSession(B);
    expect(published).toHaveLength(count);
  });

  it('wipes the closed session: its calls reject with UNKNOWN and their op', async () => {
    const { runtime } = compose();
    await runtime.openSession(sessionRequest(A));
    const repo = runtime.catalogue(A);
    await runtime.closeSession(A);
    const channel: ItemSummary = { kind: 'live', id: '7', name: 'x', title: 'x', categoryIds: [] };
    const calls: [Promise<unknown>, string][] = [
      [runtime.checkAccount(A), 'check-account'],
      [runtime.resolvePlayback(A, { kind: 'live', id: '7' }, { liveFormat: 'ts' }), 'play'],
      [repo.categories('movie'), 'load-categories'],
      [repo.items('movie', '1'), 'load-category'],
      [repo.movieDetail('101'), 'load-detail'],
      [repo.seriesDetail('9'), 'load-detail'],
      [repo.nowNext([channel]), 'load-epg'],
      [repo.clear('account'), 'clear-cache'],
    ];
    for (const [call, op] of calls) expect(await failureOf(call)).toEqual({ code: 'UNKNOWN', op });
    // Nothing to listen to: the unsubscribe does nothing.
    expect(() => repo.onRevalidated(() => undefined)()).not.toThrow();
  });

  it('replaces an account’s session when it opens again', async () => {
    const { runtime, held } = compose();
    await runtime.openSession(sessionRequest(A));
    await runtime.openSession(sessionRequest(A, 'NEWPASS'));
    expect(held()).toContain('NEWPASS');
    expect(held()).not.toContain(PASS);
    const source = await runtime.resolvePlayback(
      A,
      { kind: 'live', id: '7' },
      { liveFormat: 'ts' },
    );
    expect(source.url).toContain('NEWPASS');
  });

  it('keeps nothing of an open that a close or a newer open overtook', async () => {
    const { runtime, storage, held } = compose({ holdCache: true });
    const first = runtime.openSession(sessionRequest(A));
    await runtime.closeSession(A);
    const second = runtime.openSession(sessionRequest(A, 'SECOND'));
    const third = runtime.openSession(sessionRequest(A, 'THIRD'));
    const other = runtime.openSession(sessionRequest(B));
    storage.release();
    expect(await failureOf(first)).toEqual({ code: 'UNKNOWN', op: 'start' });
    expect(await failureOf(second)).toEqual({ code: 'UNKNOWN', op: 'start' });
    await expect(third).resolves.toMatchObject({ kinds: ['live', 'movie', 'series'] });
    await expect(other).resolves.toBeDefined();
    expect(held()).toContain('THIRD');
    expect(held()).not.toContain('SECOND');
    const url = (await runtime.resolvePlayback(A, { kind: 'live', id: '7' }, { liveFormat: 'ts' }))
      .url;
    expect(url).toContain('THIRD');

    // A close while the only open waits for its turn: no session at all.
    await runtime.closeSession(B);
    const late = runtime.openSession(sessionRequest(B));
    await runtime.closeSession(B);
    storage.release();
    expect(await failureOf(late)).toEqual({ code: 'UNKNOWN', op: 'start' });
    expect(await failureOf(runtime.checkAccount(B))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
  });

  it('rejects an open when salon-cache can’t open, and tries again on the next one', async () => {
    const transport = new PanelTransport();
    const storage = gatedStorage();
    storage.failing = true;
    const log = new RecordingLogger();
    const runtime = createDataRuntime({
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      log,
      storage,
      limits: TV_LIMITS,
    });
    expect(await failureOf(runtime.openSession(sessionRequest(A)))).toMatchObject({
      code: 'STORAGE_LOST',
      op: 'start',
    });
    expect(log.find('salon-cache unusable')).not.toHaveLength(0);
    storage.failing = false;
    await expect(runtime.openSession(sessionRequest(A))).resolves.toBeDefined();
    await expect(runtime.catalogue(A).categories('movie')).resolves.toMatchObject({
      origin: 'network',
    });
  });

  it('checks a draft and keeps nothing of it', async () => {
    const { runtime, transport, held, published } = compose();
    const draft = runtime.checkDraft(
      'xtream',
      { baseUrl: BASE },
      { username: USER, password: 'DRAFT' },
    );
    // Held while it runs, so the redactor masks the draft’s secrets in what the check logs.
    expect(published[published.length - 1]).toContain('DRAFT');
    await expect(draft).resolves.toMatchObject({ state: 'active' });
    expect(held()).toEqual([]);
    expect(transport.requests[0]).toMatchObject({ op: 'check-account', retry: 'never' });
    // No session came of it.
    expect(await failureOf(runtime.checkAccount(A))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
  });

  it('refuses what only a caller’s bug sends: an unknown source, a bad config, no secrets', async () => {
    const { runtime, transport } = compose();
    const request = sessionRequest(A);
    expect(await failureOf(runtime.openSession({ ...request, sourceType: 'm3u' }))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
    });
    expect(await failureOf(runtime.openSession({ ...request, config: {} }))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
    });
    expect(await failureOf(runtime.checkDraft('xtream', { baseUrl: BASE }, {}))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
    expect(transport.requests).toHaveLength(0);
  });

  it('a failed check of a draft drops its secrets too', async () => {
    const { runtime, transport, held } = compose();
    transport.answers.delete('');
    expect(
      await failureOf(
        runtime.checkDraft('xtream', { baseUrl: BASE }, { username: USER, password: 'X' }),
      ),
    ).toMatchObject({ code: 'PROVIDER_DOWN', op: 'check-account' });
    expect(held()).toEqual([]);
  });

  it('takes its sources from its dependencies', async () => {
    const transport = new PanelTransport();
    const runtime = createDataRuntime({
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      log: new RecordingLogger(),
      storage: gatedStorage(),
      limits: TV_LIMITS,
      sources: [],
    });
    expect(await failureOf(runtime.openSession(sessionRequest(ACCOUNT)))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
    });
    const withXtream = createDataRuntime({
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      log: new RecordingLogger(),
      storage: gatedStorage(),
      limits: TV_LIMITS,
      sources: [xtreamFactory],
    });
    await expect(withXtream.openSession(sessionRequest(ACCOUNT))).resolves.toBeDefined();
  });
});
