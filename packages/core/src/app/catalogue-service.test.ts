// The CatalogueService (CORE-10): a fake DataClient the test answers by hand, then the real worker
// RPC (CORE-02, CORE-07c) over the in-process channel with a fake data runtime behind it.
// Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Cached,
  CatalogueRepository,
  DataClient,
  LoadOpts,
  Revalidated,
} from '../data/index.ts';
import {
  ACCOUNT,
  OTHER_ACCOUNT,
  RecordingLogger,
  category,
  flush,
  item,
} from '../data/catalogue.test-support.ts';
import {
  AppFailure,
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type AppError,
  type MovieDetail,
  type Programme,
  type SeriesDetail,
} from '../domain/index.ts';
import type { ReadableStore, SourceCapabilities, Unsubscribe } from '../ports/index.ts';
import { connectDataClient, serveDataClient } from '../rpc/index.ts';
import { createInProcessChannel } from '../rpc/in-process.ts';
// Through @salon/core/app, as the composition root imports them.
import {
  createCatalogueService,
  writable,
  type ActiveAccount,
  type CatalogueService,
  type CatalogueServiceDeps,
} from './index.ts';

const A = ACCOUNT;
const B = OTHER_ACCOUNT;
const STREAM_URL = 'http://provider.example:8080/movie/USER/PASS/5.mp4';

const cached = <T>(data: T): Cached<T> => ({ data, fetchedAt: 2, stale: false, origin: 'cache' });
const ITEMS_REF = { store: 'items', kind: 'movie', categoryId: '7' } as const;
const changed = (ref: Revalidated['ref'] = ITEMS_REF): Revalidated => ({ ref, changed: true });
const MOVIE: MovieDetail = { id: '5', plot: 'A plot.', tags: [] };
const SERIES: SeriesDetail = { id: '9', seasons: [{ number: 1 }], episodes: [], fetchedAt: 3 };
const PROGRAMME: Programme = { channelId: 'ch42', title: 'News', start: 1, end: 2 };

/** A session as SessionService.active will hold it: more than the id (03 §3.4.4). */
interface Session extends ActiveAccount {
  readonly status: 'active' | 'expired';
}
const session = (id: AccountId, status: Session['status'] = 'active'): Session => ({ id, status });

/** A repository call the fake holds until the test answers it. */
interface Held {
  readonly accountId: AccountId;
  readonly method: string;
  readonly args: readonly unknown[];
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
}

/** The DataClient's `catalogue`: every call waits for the test; revalidation listeners by account. */
function fakeData() {
  const held: Held[] = [];
  /** Live listeners, and every listener ever added (a channel may still call a dropped one). */
  const live = new Map<AccountId, Set<(event: Revalidated) => void>>();
  const ever = new Map<AccountId, ((event: Revalidated) => void)[]>();
  let throwing = false;
  function hold<T>(accountId: AccountId, method: string, args: readonly unknown[]): Promise<T> {
    if (throwing) throw new TypeError(`sync failure at ${STREAM_URL}`);
    return new Promise<T>((resolve, reject) => {
      held.push({ accountId, method, args, resolve: resolve as (value: unknown) => void, reject });
    });
  }
  const repository = (accountId: AccountId): CatalogueRepository => ({
    categories: (...args) => hold(accountId, 'categories', args),
    items: (...args) => hold(accountId, 'items', args),
    movieDetail: (...args) => hold(accountId, 'movieDetail', args),
    seriesDetail: (...args) => hold(accountId, 'seriesDetail', args),
    nowNext: (...args) => hold(accountId, 'nowNext', args),
    clear: () => Promise.reject(new Error('the service never clears')),
    onRevalidated(listener) {
      const set = live.get(accountId) ?? new Set();
      live.set(accountId, set.add(listener));
      ever.set(accountId, [...(ever.get(accountId) ?? []), listener]);
      return () => {
        set.delete(listener);
      };
    },
  });
  return {
    data: { catalogue: repository } satisfies Pick<DataClient, 'catalogue'>,
    held,
    /** The last call made. */
    last(): Held {
      const call = held[held.length - 1];
      if (call === undefined) throw new Error('no call');
      return call;
    },
    /** The repository's own calls throw before returning a promise. */
    throwSync(): void {
      throwing = true;
    },
    /** The account's repository announces a revalidation to its live listeners. */
    emit(accountId: AccountId, event: Revalidated): void {
      for (const listener of [...(live.get(accountId) ?? [])]) listener(event);
    },
    /** An event that was already on its way: every listener ever added gets it. */
    emitLate(accountId: AccountId, event: Revalidated): void {
      for (const listener of ever.get(accountId) ?? []) listener(event);
    },
    /** How many listeners the service keeps on the account's repository. */
    subscriptions: (accountId: AccountId): number => live.get(accountId)?.size ?? 0,
    /** How many times the service subscribed to the account's repository. */
    subscribed: (accountId: AccountId): number => ever.get(accountId)?.length ?? 0,
  };
}

function setup(initial: Session | null = session(A)) {
  const fake = fakeData();
  const active = writable<Session | null>(initial);
  const log = new RecordingLogger();
  const service = createCatalogueService({ data: fake.data, active, log });
  return { fake, active, log, service };
}

/** How a promise settled, once the microtasks ran. */
function track<T>(promise: Promise<T>) {
  const state: { value?: T; failure?: unknown; settled: boolean } = { settled: false };
  promise.then(
    (value) => {
      state.value = value;
      state.settled = true;
    },
    (failure: unknown) => {
      state.failure = failure;
      state.settled = true;
    },
  );
  return state;
}

/** The AppError a promise rejected with; fails the test if it resolved or threw something else. */
async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await promise.then(
    () => undefined,
    (failure: unknown) => failure,
  );
  expect(caught).toBeInstanceOf(AppFailure);
  return (caught as AppFailure).error;
}

describe('createCatalogueService', () => {
  it('gives a CatalogueService and takes SessionService.active as it will be', () => {
    expectTypeOf(createCatalogueService).returns.toEqualTypeOf<CatalogueService>();
    expectTypeOf<ReadableStore<Session | null>>().toExtend<CatalogueServiceDeps['active']>();
    expectTypeOf<CatalogueServiceDeps['data']>().toEqualTypeOf<Pick<DataClient, 'catalogue'>>();
  });
});

describe('CatalogueService calls', () => {
  it("sends each call to the active account's repository with its arguments as given, and returns its answer as is", async () => {
    const { fake, service } = setup();
    // Taken off the object: the methods don't use `this`.
    const { categories, items, movieDetail, seriesDetail, nowNext } = service;
    const controller = new AbortController();
    const opts: LoadOpts = { priority: 'user', signal: controller.signal, forceRefresh: true };
    const seriesOpts = { priority: 'background', maxAgeMs: 6 * 3_600_000 } as const;
    const channels = [item('live', '42')];
    const epgOpts = { signal: controller.signal };

    const answers = {
      categories: cached([category('movie', '7', 'Example')]),
      items: cached([item('movie', '5')]),
      movieDetail: cached(MOVIE),
      seriesDetail: cached(SERIES),
      nowNext: new Map([['42', [PROGRAMME]]]),
    };
    const calls = [
      categories('movie', opts),
      items('movie', '7', opts),
      movieDetail('5', opts),
      seriesDetail('9', seriesOpts),
      nowNext(channels, epgOpts),
    ] as const;

    expect(fake.held.map((h) => [h.accountId, h.method])).toEqual([
      [A, 'categories'],
      [A, 'items'],
      [A, 'movieDetail'],
      [A, 'seriesDetail'],
      [A, 'nowNext'],
    ]);
    const [c, i, m, s, n] = fake.held;
    expect(c?.args).toEqual(['movie', opts]);
    expect(c?.args[1]).toBe(opts);
    expect(i?.args).toEqual(['movie', '7', opts]);
    expect(i?.args[2]).toBe(opts);
    expect(m?.args[1]).toBe(opts);
    expect(s?.args).toEqual(['9', seriesOpts]);
    expect(s?.args[1]).toBe(seriesOpts);
    expect(n?.args[0]).toBe(channels);
    expect(n?.args[1]).toBe(epgOpts);

    c?.resolve(answers.categories);
    i?.resolve(answers.items);
    m?.resolve(answers.movieDetail);
    s?.resolve(answers.seriesDetail);
    n?.resolve(answers.nowNext);
    const [rc, ri, rm, rs, rn] = await Promise.all(calls);
    expect(rc).toBe(answers.categories);
    expect(ri).toBe(answers.items);
    expect(rm).toBe(answers.movieDetail);
    expect(rs).toBe(answers.seriesDetail);
    expect(rn).toBe(answers.nowNext);
  });

  it("rejects at once with UNKNOWN and the method's op when no account is active, and sends nothing", async () => {
    const { fake, service } = setup(null);
    const ops = await Promise.all([
      failureOf(service.categories('live')),
      failureOf(service.items('movie', '7')),
      failureOf(service.movieDetail('5')),
      failureOf(service.seriesDetail('9')),
      failureOf(service.nowNext([item('live', '42')])),
    ]);
    expect(ops).toEqual([
      { code: 'UNKNOWN', op: 'load-categories' },
      { code: 'UNKNOWN', op: 'load-category' },
      { code: 'UNKNOWN', op: 'load-detail' },
      { code: 'UNKNOWN', op: 'load-detail' },
      { code: 'UNKNOWN', op: 'load-epg' },
    ]);
    expect(fake.held).toEqual([]);
  });

  it('goes to the account active when the call is made', () => {
    const { fake, active, service } = setup();
    void service.categories('live').catch(() => undefined);
    active.set(session(B));
    void service.categories('live');
    expect(fake.held.map((h) => h.accountId)).toEqual([A, B]);
  });

  it('rejects a call still waiting when the account changes, at once, and drops its late answer', async () => {
    const { fake, active, service } = setup();
    const stale = track(service.items('movie', '7'));
    const forA = fake.last();

    active.set(session(B));
    await flush(5);
    expect(stale.settled).toBe(true);
    expect((stale.failure as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-category' });

    // A's answer arrives late: nobody gets it.
    forA.resolve(cached([item('movie', '5')]));
    await flush(5);
    expect(stale.value).toBeUndefined();

    // B's calls go on as usual.
    const fresh = service.items('movie', '7');
    const answer = cached([item('movie', '6')]);
    fake.last().resolve(answer);
    expect(await fresh).toBe(answer);
  });

  it('drops a late rejection of a dropped call as well', async () => {
    const { fake, active, service } = setup();
    const stale = track(service.movieDetail('5'));
    const forA = fake.last();
    active.set(null);
    await flush(5);
    expect((stale.failure as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
    // Handled: an unhandled rejection would fail the run.
    forA.reject(fail('PROVIDER_DOWN', 'load-detail'));
    await flush(5);
    expect((stale.failure as AppFailure).error.code).toBe('UNKNOWN');
  });

  it('rejects every waiting call when no account is active any more', async () => {
    const { active, service } = setup();
    const waiting = [
      failureOf(service.categories('live')),
      failureOf(service.nowNext([item('live', '42')])),
    ];
    active.set(null);
    expect(await Promise.all(waiting)).toEqual([
      { code: 'UNKNOWN', op: 'load-categories' },
      { code: 'UNKNOWN', op: 'load-epg' },
    ]);
  });

  it('keeps waiting calls when the store changes but the account stays (status, countdown)', async () => {
    const { fake, active, service } = setup();
    const call = service.categories('live');
    active.set(session(A, 'expired'));
    const answer = cached([category('live', '1', 'Example')]);
    fake.last().resolve(answer);
    expect(await call).toBe(answer);
  });

  it("reaches the new account from a store listener that runs before the service's own", async () => {
    const fake = fakeData();
    const active = writable<Session | null>(session(A));
    let fromListener: Promise<unknown> | undefined;
    // Subscribed before the service exists, so it runs first: the router opening Home, say.
    active.subscribe((value) => {
      if (value?.id === B) fromListener = service.categories('live');
    });
    const service = createCatalogueService({ data: fake.data, active, log: new RecordingLogger() });
    const stale = track(service.categories('live'));

    active.set(session(B));
    expect(fake.held.map((h) => h.accountId)).toEqual([A, B]);
    const answer = cached([category('live', '2', 'Example')]);
    fake.last().resolve(answer);
    expect(await fromListener).toBe(answer);
    expect((stale.failure as AppFailure).error.op).toBe('load-categories');
  });

  it("passes the caller's signal down, and an aborted call's AppFailure on as it is", async () => {
    const { fake, service } = setup();
    const controller = new AbortController();
    const call = service.items('live', '3', { signal: controller.signal });
    const held = fake.last();
    expect((held.args[2] as LoadOpts).signal).toBe(controller.signal);
    controller.abort();
    // What the DataClient does with an aborted signal (03 §3.4.3).
    const aborted = fail('UNKNOWN', 'load-category');
    held.reject(aborted);
    await expect(call).rejects.toBe(aborted);
  });

  it('keeps AppFailures as they are, extras included', async () => {
    const { fake, service } = setup();
    const call = service.items('movie', 'huge');
    const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 9e6 });
    fake.last().reject(tooLarge);
    await expect(call).rejects.toBe(tooLarge);
  });

  it("turns a foreign rejection or throw into UNKNOWN with the method's op, and no message", async () => {
    const { fake, log, service } = setup();
    const call = service.movieDetail('5');
    fake.last().reject(new Error(`fetch failed: ${STREAM_URL}`));
    const caught = await call.then(
      () => undefined,
      (failure: unknown) => failure,
    );
    expect(caught).toBeInstanceOf(AppFailure);
    expect((caught as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
    expect(JSON.stringify({ message: (caught as Error).message })).not.toContain('PASS');

    fake.throwSync();
    expect(await failureOf(service.seriesDetail('9'))).toEqual({
      code: 'UNKNOWN',
      op: 'load-detail',
    });
    expect(log.lines).toEqual([]);
  });
});

describe('CatalogueService.onRevalidated', () => {
  it('holds one subscription to the active account while it has listeners', () => {
    const { fake, service } = setup();
    expect(fake.subscriptions(A)).toBe(0);
    const first: Revalidated[] = [];
    const second: Revalidated[] = [];
    const stopFirst = service.onRevalidated((e) => first.push(e));
    const stopSecond = service.onRevalidated((e) => second.push(e));
    expect(fake.subscriptions(A)).toBe(1);

    const event = changed();
    fake.emit(A, event);
    expect(first).toEqual([event]);
    expect(first[0]).toBe(event);
    expect(second).toEqual([event]);

    stopFirst();
    stopFirst();
    expect(fake.subscriptions(A)).toBe(1);
    fake.emit(A, changed({ store: 'categories', kind: 'live' }));
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);

    stopSecond();
    expect(fake.subscriptions(A)).toBe(0);
    // Listening again subscribes again.
    service.onRevalidated(() => undefined);
    expect(fake.subscriptions(A)).toBe(1);
  });

  it('moves its listeners with an account switch, and drops the old account’s events', () => {
    const { fake, active, service } = setup();
    const seen: Revalidated[] = [];
    service.onRevalidated((e) => seen.push(e));

    active.set(session(B));
    expect(fake.subscriptions(A)).toBe(0);
    expect(fake.subscriptions(B)).toBe(1);

    // One already on its way from A, and one from B.
    fake.emitLate(A, changed({ store: 'movie-detail', id: '5' }));
    const fromB = changed({ store: 'series-detail', id: '9' });
    fake.emit(B, fromB);
    expect(seen).toEqual([fromB]);
  });

  it('waits for an active account, and lets go while there is none', () => {
    const { fake, active, service } = setup(null);
    const seen: Revalidated[] = [];
    service.onRevalidated((e) => seen.push(e));
    expect(fake.subscriptions(A)).toBe(0);

    active.set(session(A));
    expect(fake.subscriptions(A)).toBe(1);
    active.set(null);
    expect(fake.subscriptions(A)).toBe(0);
    fake.emitLate(A, changed());
    expect(seen).toEqual([]);

    active.set(session(B));
    const event = changed();
    fake.emit(B, event);
    expect(seen).toEqual([event]);
  });

  it('keeps its one subscription when the store changes but the account stays', () => {
    const { fake, active, service } = setup();
    service.onRevalidated(() => undefined);
    active.set(session(A, 'expired'));
    active.set(session(A));
    expect(fake.subscribed(A)).toBe(1);
    expect(fake.subscriptions(A)).toBe(1);
  });

  it('drops an old account’s event that arrives before its own store listener ran', () => {
    const fake = fakeData();
    const active = writable<Session | null>(session(A));
    // Runs before the service's listener: A's repository speaks once more meanwhile.
    active.subscribe(() => fake.emit(A, changed()));
    const service = createCatalogueService({ data: fake.data, active, log: new RecordingLogger() });
    const seen: Revalidated[] = [];
    service.onRevalidated((e) => seen.push(e));

    active.set(session(B));
    expect(seen).toEqual([]);
    expect(fake.subscriptions(A)).toBe(0);
    expect(fake.subscriptions(B)).toBe(1);
  });

  it('logs a listener that throws with the store only, and calls the others', () => {
    const { fake, log, service } = setup();
    const seen: Revalidated[] = [];
    service.onRevalidated(() => {
      throw new Error(`broken at ${STREAM_URL}`);
    });
    service.onRevalidated((e) => seen.push(e));
    fake.emit(A, changed());
    expect(seen).toHaveLength(1);
    expect(log.lines).toEqual([
      { level: 'warn', message: 'a revalidation listener threw', fields: { store: 'items' } },
    ]);
  });

  it('does not call a listener that an earlier one removed during the same event', () => {
    const { fake, service } = setup();
    const seen: string[] = [];
    let stopSecond: Unsubscribe = () => undefined;
    service.onRevalidated(() => {
      seen.push('first');
      stopSecond();
    });
    stopSecond = service.onRevalidated(() => seen.push('second'));
    fake.emit(A, changed());
    fake.emit(A, changed());
    expect(seen).toEqual(['first', 'first']);
  });

  it('stops an event when one of its listeners switches the account', () => {
    const { fake, active, service } = setup();
    const seen: string[] = [];
    service.onRevalidated(() => {
      seen.push('first');
      active.set(session(B));
    });
    service.onRevalidated(() => seen.push('second'));
    fake.emit(A, changed());
    expect(seen).toEqual(['first']);
    expect(fake.subscriptions(B)).toBe(1);
  });

  it('stops listening when the last listener leaves during an event', () => {
    const { fake, service } = setup();
    let calls = 0;
    const stop = service.onRevalidated(() => {
      calls += 1;
      stop();
    });
    fake.emit(A, changed());
    fake.emitLate(A, changed());
    expect(calls).toBe(1);
    expect(fake.subscriptions(A)).toBe(0);
  });
});

describe('CatalogueService over the worker RPC', () => {
  // Placeholders only (AGENTS.md rule 2).
  const LIBRARY = libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  );
  const CAPABILITIES: SourceCapabilities = {
    kinds: ['live', 'movie', 'series'],
    movieDetail: true,
    seriesDetail: true,
    nowNext: 'yes',
    fullEpg: 'none',
    catchup: false,
    accountStatus: true,
    liveFormats: ['m3u8'],
    transport: 'browser',
    serverIndexable: true,
  };
  const request = (accountId: AccountId) =>
    ({
      accountId,
      libraryKey: LIBRARY,
      sourceType: 'xtream',
      config: { server: 'http://provider.example:8080' },
      secrets: { username: 'USER', password: 'PASS' },
    }) as const;

  /** The data runtime behind the RPC: open sessions, their listeners, `items` held by the test. */
  function fakeRuntime() {
    const open = new Map<AccountId, Set<(event: Revalidated) => void>>();
    const held: { accountId: AccountId; signal?: AbortSignal; resolve: () => void }[] = [];
    const notUsed = () => Promise.reject(fail('UNKNOWN', 'check-account'));
    const runtime: DataClient = {
      openSession(s) {
        open.set(s.accountId, new Set());
        return Promise.resolve(CAPABILITIES);
      },
      closeSession(accountId) {
        open.delete(accountId);
        return Promise.resolve();
      },
      checkDraft: notUsed,
      checkAccount: notUsed,
      resolvePlayback: () => Promise.reject(fail('UNKNOWN', 'play')),
      catalogue: (accountId) => ({
        categories: (kind) =>
          open.has(accountId)
            ? Promise.resolve(cached([category(kind, accountId === A ? 'a' : 'b', 'Example')]))
            : Promise.reject(fail('UNKNOWN', 'load-categories')),
        items: (_kind, _categoryId, o) =>
          new Promise((resolve) => {
            held.push({
              accountId,
              ...(o?.signal === undefined ? {} : { signal: o.signal }),
              resolve: () => resolve(cached([item('movie', '5')])),
            });
          }),
        movieDetail: () => Promise.resolve(cached(MOVIE)),
        seriesDetail: () => Promise.resolve(cached(SERIES)),
        nowNext: () => Promise.resolve(new Map()),
        clear: () => Promise.resolve(),
        onRevalidated(listener) {
          const set = open.get(accountId);
          set?.add(listener);
          return () => set?.delete(listener);
        },
      }),
    };
    return {
      runtime,
      held,
      emit(accountId: AccountId, event: Revalidated): void {
        for (const listener of [...(open.get(accountId) ?? [])]) listener(event);
      },
    };
  }

  function overRpc() {
    const { port1, port2 } = createInProcessChannel();
    const worker = fakeRuntime();
    const server = serveDataClient(port2, worker.runtime);
    const client = connectDataClient(port1);
    const active = writable<ActiveAccount | null>(null);
    const service = createCatalogueService({ data: client, active, log: new RecordingLogger() });
    return { worker, server, client, active, service };
  }

  it('moves listeners from A to B through closeSession and openSession, and rejects A’s waiting call', async () => {
    const { worker, server, client, active, service } = overRpc();
    const seen: Revalidated[] = [];
    // A screen listens before any account is active (WSK-01 boots, then logs in).
    service.onRevalidated((e) => seen.push(e));
    await client.openSession(request(A));
    active.set({ id: A });

    expect((await service.categories('movie')).data.map((c) => c.id)).toEqual(['a']);
    const fromA = changed();
    worker.emit(A, fromA);
    await flush(20);
    expect(seen).toEqual([fromA]);

    const stale = track(service.items('movie', '7'));
    await flush(20);
    expect(worker.held).toHaveLength(1);

    // The switch of 03 §4.9: close the old session, open the new one, then make it active.
    await client.closeSession(A);
    await client.openSession(request(B));
    active.set({ id: B });
    await flush(20);
    expect((stale.failure as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    worker.held[0]?.resolve();

    worker.emit(A, changed({ store: 'categories', kind: 'live' }));
    const fromB = changed({ store: 'movie-detail', id: '5' });
    worker.emit(B, fromB);
    await flush(20);
    expect(seen).toEqual([fromA, fromB]);
    expect(stale.value).toBeUndefined();
    expect((await service.categories('movie')).data.map((c) => c.id)).toEqual(['b']);
    server.close();
    client.close();
  });

  it('lets an abort reach the data runtime', async () => {
    const { worker, server, client, active, service } = overRpc();
    await client.openSession(request(A));
    active.set({ id: A });
    const controller = new AbortController();
    const call = service.items('movie', '7', { priority: 'user', signal: controller.signal });
    await flush(20);
    expect(worker.held[0]?.signal?.aborted).toBe(false);

    controller.abort();
    expect(await failureOf(call)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    await flush(20);
    expect(worker.held[0]?.signal?.aborted).toBe(true);
    server.close();
    client.close();
  });
});
