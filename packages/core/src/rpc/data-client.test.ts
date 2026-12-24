// The frozen DataClient served through the worker RPC (CORE-02), with a fake DataClient in the
// worker's place. Every scenario runs over the in-process test channel and over Node's real
// MessageChannel (structured clone, macrotask delivery), so the in-process copy can't hide a value
// a real port would refuse (an AbortSignal, an AppFailure).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, createRedactor } from '../app/index.ts';
import type { AppLogger } from '../app/index.ts';
import type { Cached, CatalogueRepository, DataClient, Revalidated } from '../data/index.ts';
import {
  AppFailure,
  accountIdFromBytes,
  fail,
  libraryKeyOf,
  sourceKeyOf,
} from '../domain/index.ts';
import type {
  AccountId,
  AccountStatus,
  AppError,
  Category,
  ItemSummary,
  MovieDetail,
  Programme,
  SeriesDetail,
} from '../domain/index.ts';
import type {
  LogEntry,
  PlaybackSource,
  SearchRequest,
  SearchResults,
  SourceCapabilities,
} from '../ports/index.ts';
import { connectDataClient, serveDataClient } from './data-client.ts';
import type { DataClientServer, RemoteDataClient } from './data-client.ts';
import { createInProcessChannel } from './in-process.ts';
import { RPC_VERSION } from './protocol.ts';
import type { RpcPort } from './protocol.ts';

// Placeholders only (AGENTS.md rule 2).
const ORIGIN = { scheme: 'http', host: 'provider.example', port: 8080 } as const;
const LIBRARY = libraryKeyOf(sourceKeyOf('xtream', ORIGIN));
const STREAM_URL = 'http://provider.example:8080/live/USER/PASS/1.m3u8';
const A = accountIdFromBytes(new Array<number>(16).fill(10));
const B = accountIdFromBytes(new Array<number>(16).fill(11));

const CAPABILITIES: SourceCapabilities = {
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
};
const STATUS: AccountStatus = {
  state: 'active',
  expiresAt: null,
  maxConnections: 1,
  checkedAt: 4,
};
const CATEGORY: Category = {
  kind: 'movie',
  id: '7',
  name: 'Category 7',
  order: 1,
  adult: false,
  langTags: ['fr'],
};
const ITEM: ItemSummary = {
  kind: 'live',
  id: '42',
  name: 'Channel 42',
  title: 'Channel 42',
  categoryIds: ['7'],
};
const MOVIE: MovieDetail = { id: '5', plot: 'A plot.', tags: ['4K'] };
const SERIES: SeriesDetail = {
  id: '9',
  seasons: [{ number: 1 }],
  episodes: [],
  fetchedAt: 3,
};
const PROGRAMME: Programme = { channelId: 'ch42', title: 'News', start: 1, end: 2 };
const SEARCH: SearchRequest = {
  q: 'channel',
  kinds: ['live'],
  excludeCategoryIds: { live: ['8'] },
  includeAdultItems: false,
  limitPerKind: 50,
};
const FOUND: SearchResults = {
  scope: 'cached-only',
  groups: { live: [{ ...ITEM, langTags: ['fr'], rank: 1 }] },
};
const SOURCE: PlaybackSource = { url: STREAM_URL, mode: 'live', container: 'm3u8' };

const cached = <T>(data: T): Cached<T> => ({ data, fetchedAt: 2, stale: false, origin: 'cache' });

const session = (accountId: AccountId) =>
  ({
    accountId,
    libraryKey: LIBRARY,
    sourceType: 'xtream',
    config: { server: 'http://provider.example:8080' },
    secrets: { username: 'USER', password: 'PASS' },
  }) as const;

interface Call {
  readonly method: string;
  readonly args: readonly unknown[];
}

/**
 * The DataClient the worker would hold. It records each call, keeps each handler's signal by
 * method, and holds `checkDraft` until the test releases it.
 */
function fakeData() {
  const calls: Call[] = [];
  const signals = new Map<string, AbortSignal>();
  const listeners = new Map<AccountId, Set<(event: Revalidated) => void>>();
  let releaseDraft: (status: AccountStatus) => void = () => undefined;
  const seen = (method: string, args: readonly unknown[], signal?: AbortSignal): void => {
    calls.push({ method, args });
    if (signal !== undefined) signals.set(method, signal);
  };
  const repository = (accountId: AccountId): CatalogueRepository => ({
    categories(kind, o) {
      seen('categories', [accountId, kind, o], o?.signal);
      return Promise.resolve(cached([CATEGORY]));
    },
    items(kind, categoryId, o) {
      seen('items', [accountId, kind, categoryId, o], o?.signal);
      if (categoryId === 'huge') {
        return Promise.reject(fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 9e6 }));
      }
      return Promise.resolve(cached([ITEM]));
    },
    movieDetail(id, o) {
      seen('movieDetail', [accountId, id, o], o?.signal);
      return Promise.resolve(cached(MOVIE));
    },
    seriesDetail(id, o) {
      seen('seriesDetail', [accountId, id, o], o?.signal);
      return Promise.resolve(cached(SERIES));
    },
    nowNext(channels, o) {
      seen('nowNext', [accountId, channels, o], o?.signal);
      return Promise.resolve(new Map([[ITEM.id, [PROGRAMME]]]));
    },
    searchCached(request, o) {
      seen('searchCached', [accountId, request, o], o?.signal);
      return Promise.resolve(FOUND);
    },
    onRevalidated(listener) {
      const set = listeners.get(accountId) ?? new Set();
      listeners.set(accountId, set.add(listener));
      return () => {
        set.delete(listener);
      };
    },
    clear(scope) {
      seen('clear', [accountId, scope]);
      return Promise.resolve();
    },
  });
  const data: DataClient = {
    openSession(request) {
      seen('openSession', [request]);
      return Promise.resolve(CAPABILITIES);
    },
    closeSession(accountId) {
      seen('closeSession', [accountId]);
      return Promise.resolve();
    },
    checkDraft(sourceType, config, secrets, signal) {
      seen('checkDraft', [sourceType, config, secrets, signal], signal);
      return new Promise((resolve) => {
        releaseDraft = resolve;
      });
    },
    checkAccount(accountId, signal) {
      seen('checkAccount', [accountId, signal], signal);
      return Promise.resolve(STATUS);
    },
    catalogue: repository,
    resolvePlayback(accountId, target, prefs) {
      seen('resolvePlayback', [accountId, target, prefs]);
      if (target.id === 'broken') {
        // A foreign error holding the stream URL: it must never cross as such.
        return Promise.reject(new Error(`fetch failed: ${STREAM_URL}`));
      }
      return Promise.resolve(SOURCE);
    },
  };
  return {
    data,
    calls,
    signals,
    releaseDraft: (status: AccountStatus) => releaseDraft(status),
    /** The worker's repository announces a revalidation. */
    revalidate(accountId: AccountId, event: Revalidated): void {
      for (const listener of [...(listeners.get(accountId) ?? [])]) listener(event);
    },
    /** How many revalidation listeners the server keeps on an account. */
    forwarding: (accountId: AccountId): number => listeners.get(accountId)?.size ?? 0,
  };
}

/** A port pair and how to free it. */
interface Pair {
  readonly port1: RpcPort;
  readonly port2: RpcPort;
  close(): void;
}

/** Node's MessagePort: an RpcPort that must be closed, or it keeps the test process alive. */
interface NodeMessagePort extends RpcPort {
  close(): void;
}
// The core's tsconfig loads no Node types (types: []): the global is typed by hand.
const NodeMessageChannel = Reflect.get(globalThis, 'MessageChannel') as new () => {
  readonly port1: NodeMessagePort;
  readonly port2: NodeMessagePort;
};

const inProcess = (): Pair => ({ ...createInProcessChannel(), close: () => undefined });

const TRANSPORTS: readonly (readonly [string, () => Pair])[] = [
  ['the in-process channel', inProcess],
  [
    'a real MessageChannel',
    () => {
      const { port1, port2 } = new NodeMessageChannel();
      return {
        port1,
        port2,
        close() {
          port1.close();
          port2.close();
        },
      };
    },
  ],
];

const opened: Pair[] = [];
afterEach(() => {
  for (const pair of opened.splice(0)) pair.close();
});

/** Wraps the worker's port to record each message it posted, as it handed it to the port. */
function spied(port: RpcPort): RpcPort & { readonly sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    postMessage(message) {
      port.postMessage(message);
      sent.push(message);
    },
    addEventListener: (type, listener) => port.addEventListener(type, listener),
    removeEventListener: (type, listener) => port.removeEventListener(type, listener),
    start: () => port.start?.(),
  };
}

/**
 * What crossed, as text, an Error's message and stack included: JSON.stringify alone writes an
 * Error as `{}`, which would hide a leaked one.
 */
function wireText(messages: readonly unknown[]): string {
  return JSON.stringify(messages, (_key, value: unknown) =>
    value instanceof Error
      ? { name: value.name, message: value.message, stack: value.stack }
      : value,
  );
}

interface Setup {
  readonly fake: ReturnType<typeof fakeData>;
  readonly remote: RemoteDataClient;
  readonly server: DataClientServer;
  readonly port1: RpcPort;
  readonly port2: RpcPort;
  /** What the worker posted, before the clone. */
  readonly workerSent: readonly unknown[];
  /** What reached the main thread's port, after the clone. */
  readonly mainReceived: readonly unknown[];
}

function connect(
  open: () => Pair,
  workerLog?: AppLogger,
  wrap: (data: DataClient) => DataClient = (data) => data,
): Setup {
  const pair = open();
  opened.push(pair);
  const fake = fakeData();
  const workerPort = spied(pair.port2);
  const server = serveDataClient(
    workerPort,
    wrap(fake.data),
    workerLog === undefined ? {} : { log: workerLog },
  );
  const mainReceived: unknown[] = [];
  pair.port1.addEventListener('message', (event) => mainReceived.push(event.data));
  const remote = connectDataClient(pair.port1);
  return {
    fake,
    remote,
    server,
    port1: pair.port1,
    port2: pair.port2,
    workerSent: workerPort.sent,
    mainReceived,
  };
}

/** The rejection of `promise`, which must be an AppFailure. */
async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(caught).toBeInstanceOf(AppFailure);
  return (caught as AppFailure).error;
}

/**
 * Waits until everything the worker sent before now has arrived: one port delivers in order, so
 * a call's answer comes after the events posted before it.
 */
async function drain(remote: RemoteDataClient): Promise<void> {
  await remote.catalogue(B).clear('account');
}

describe.each(TRANSPORTS)('the DataClient over %s', (_name, open) => {
  it('round-trips every method, with its arguments and its result', async () => {
    const { fake, remote } = connect(open);
    await expect(remote.openSession(session(A))).resolves.toEqual(CAPABILITIES);
    await expect(remote.checkAccount(A)).resolves.toEqual(STATUS);
    const repo = remote.catalogue(A);
    await expect(repo.categories('movie', { priority: 'user' })).resolves.toEqual(
      cached([CATEGORY]),
    );
    await expect(repo.items('live', '7')).resolves.toEqual(cached([ITEM]));
    await expect(repo.movieDetail('5', { forceRefresh: true })).resolves.toEqual(cached(MOVIE));
    await expect(repo.seriesDetail('9', { maxAgeMs: 6 })).resolves.toEqual(cached(SERIES));
    // A Map crosses as a Map (03 §3.4.3: now/next is keyed by stream ID).
    const nowNext = await repo.nowNext([ITEM]);
    expect(nowNext).toBeInstanceOf(Map);
    expect([...nowNext]).toEqual([[ITEM.id, [PROGRAMME]]]);
    await expect(repo.searchCached?.(SEARCH)).resolves.toEqual(FOUND);
    await expect(repo.clear('all')).resolves.toBeUndefined();
    await expect(
      remote.resolvePlayback(A, { kind: 'live', id: '42' }, { liveFormat: 'm3u8' }),
    ).resolves.toEqual(SOURCE);
    await expect(remote.closeSession(A)).resolves.toBeUndefined();

    // Each reached the worker once, for the right account, its options kept and a signal added.
    const signal: unknown = expect.objectContaining({ aborted: false });
    expect(fake.calls).toEqual([
      { method: 'openSession', args: [session(A)] },
      { method: 'checkAccount', args: [A, signal] },
      { method: 'categories', args: [A, 'movie', { priority: 'user', signal }] },
      { method: 'items', args: [A, 'live', '7', { signal }] },
      { method: 'movieDetail', args: [A, '5', { forceRefresh: true, signal }] },
      { method: 'seriesDetail', args: [A, '9', { maxAgeMs: 6, signal }] },
      { method: 'nowNext', args: [A, [ITEM], { signal }] },
      { method: 'searchCached', args: [A, SEARCH, { signal }] },
      { method: 'clear', args: [A, 'all'] },
      { method: 'resolvePlayback', args: [A, { kind: 'live', id: '42' }, { liveFormat: 'm3u8' }] },
      { method: 'closeSession', args: [A] },
    ]);
  });

  it('carries the draft’s secrets to the worker and its status back', async () => {
    const { fake, remote } = connect(open);
    const draft = remote.checkDraft('xtream', { server: 'x' }, { username: 'USER' });
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    expect(fake.calls[0]?.args.slice(0, 3)).toEqual([
      'xtream',
      { server: 'x' },
      { username: 'USER' },
    ]);
    fake.releaseDraft(STATUS);
    await expect(draft).resolves.toEqual(STATUS);
  });

  it('an abort rejects at once with the method’s op and reaches the worker’s handler', async () => {
    const { fake, remote } = connect(open);
    const controller = new AbortController();
    const draft = remote.checkDraft('xtream', {}, { password: 'PASS' }, controller.signal);
    await vi.waitFor(() => expect(fake.signals.get('checkDraft')).toBeDefined());
    controller.abort();
    expect(await failureOf(draft)).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    await vi.waitFor(() => expect(fake.signals.get('checkDraft')?.aborted).toBe(true));
    // The handler's late answer is dropped.
    fake.releaseDraft(STATUS);
    await drain(remote);
  });

  it('an options signal aborts with the repository method’s op', async () => {
    const { remote } = connect(open);
    const controller = new AbortController();
    controller.abort();
    const repo = remote.catalogue(A);
    expect(await failureOf(repo.items('movie', '7', { signal: controller.signal }))).toEqual({
      code: 'UNKNOWN',
      op: 'load-category',
    });
    expect(await failureOf(repo.nowNext([ITEM], { signal: controller.signal }))).toEqual({
      code: 'UNKNOWN',
      op: 'load-epg',
    });
    const search = repo.searchCached?.(SEARCH, { signal: controller.signal });
    expect(await failureOf(Promise.resolve(search))).toEqual({ code: 'UNKNOWN', op: 'search' });
    expect(await failureOf(remote.checkAccount(A, controller.signal))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
  });

  it('keeps an AppFailure’s fields; a foreign error crosses as UNKNOWN only', async () => {
    const { remote } = connect(open);
    expect(await failureOf(remote.catalogue(A).items('movie', 'huge'))).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 9e6,
    });
    const caught = await remote
      .resolvePlayback(A, { kind: 'live', id: 'broken' }, { liveFormat: 'ts' })
      .catch((reason: unknown) => reason);
    expect(caught).toBeInstanceOf(AppFailure);
    expect((caught as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'play' });
    expect(JSON.stringify(caught)).not.toContain('PASS');
  });

  it('sends a failure as AppError data only: a foreign error’s message never crosses', async () => {
    const { remote, workerSent, mainReceived } = connect(open);
    const huge = await failureOf(remote.catalogue(A).items('movie', 'huge'));
    const broken = await failureOf(
      remote.resolvePlayback(A, { kind: 'live', id: 'broken' }, { liveFormat: 'ts' }),
    );
    expect(huge).toEqual({ code: 'CATEGORY_TOO_LARGE', op: 'load-category', approxBytes: 9e6 });
    expect(broken).toEqual({ code: 'UNKNOWN', op: 'play' });
    // The worker's answers, before the clone and after it: plain data, `null` for the foreign
    // error. A real port would carry an Error across, its message included.
    const answers = [
      { rpc: RPC_VERSION, kind: 'error', id: 1, error: huge },
      { rpc: RPC_VERSION, kind: 'error', id: 2, error: null },
    ];
    expect(workerSent).toEqual(answers);
    expect(mainReceived).toEqual(answers);
    for (const crossed of [wireText(workerSent), wireText(mainReceived)]) {
      expect(crossed).not.toContain('PASS');
      expect(crossed).not.toContain('provider.example');
    }
  });

  it('forwards revalidations of an open session to that account’s listeners only', async () => {
    const { fake, remote } = connect(open);
    const event: Revalidated = {
      ref: { store: 'items', kind: 'movie', categoryId: '7' },
      changed: true,
    };
    const onA = vi.fn();
    const onB = vi.fn();
    const stopA = remote.catalogue(A).onRevalidated(onA);
    remote.catalogue(B).onRevalidated(onB);

    // Not open yet: the server doesn't listen.
    expect(fake.forwarding(A)).toBe(0);
    await remote.openSession(session(A));
    await remote.openSession(session(B));
    // Opening again (a switch back) doesn't forward twice.
    await remote.openSession(session(A));
    expect(fake.forwarding(A)).toBe(1);

    fake.revalidate(A, event);
    await drain(remote);
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onA).toHaveBeenCalledWith(event);
    expect(onB).not.toHaveBeenCalled();

    stopA();
    fake.revalidate(A, event);
    fake.revalidate(B, event);
    await drain(remote);
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onB).toHaveBeenCalledTimes(1);

    await remote.closeSession(B);
    expect(fake.forwarding(B)).toBe(0);
  });

  it('forwards the worker’s log entries, redacted there and again on the main thread', async () => {
    const clock = { now: () => 1_000 };
    // The worker holds the open session's secret; the main thread every saved account's.
    const workerRedactor = createRedactor();
    workerRedactor.setSecrets(['PASS']);
    const workerLog = createLogger({ thread: 'worker', clock, redactor: workerRedactor });
    const mainRedactor = createRedactor();
    mainRedactor.setSecrets(['HIDDEN']);
    const mainLog = createLogger({ thread: 'main', clock, redactor: mainRedactor });

    const { remote, server } = connect(open, workerLog);
    workerLog.onEntry(server.forwardLog);
    const crossed: LogEntry[] = [];
    remote.onLog((entry) => {
      crossed.push(entry);
      mainLog.ingest(entry);
    });

    workerLog.warn('session PASS HIDDEN', { detail: 'PASS' });
    await drain(remote);

    // Redacted in the worker before it crossed: the worker's secret never reaches the main thread.
    expect(crossed).toHaveLength(1);
    expect(JSON.stringify(crossed)).not.toContain('PASS');
    expect(crossed[0]?.message).toContain('HIDDEN');
    // The main logger redacted it again, with the secret only it knew.
    const kept = mainLog.entries();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ thread: 'worker', level: 'warn', at: 1_000 });
    expect(JSON.stringify(kept)).not.toMatch(/PASS|HIDDEN/);
  });

  it('close() rejects the calls still waiting and stops the worker forwarding', async () => {
    const { fake, remote, server } = connect(open);
    await remote.openSession(session(A));
    const draft = remote.checkDraft('xtream', {}, {});
    await vi.waitFor(() => expect(fake.signals.get('checkDraft')).toBeDefined());
    server.close();
    expect(fake.forwarding(A)).toBe(0);
    expect(fake.signals.get('checkDraft')?.aborted).toBe(true);
    // The server answered the running call as it closed.
    expect(await failureOf(draft)).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    remote.close();
    expect(await failureOf(remote.checkAccount(A))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
  });
});

describe.each(TRANSPORTS)('an openSession still in flight over %s (CORE-07c)', (_name, open) => {
  /** The fake DataClient whose openSession answers only when the test releases it, in any order. */
  function held() {
    const waiting = new Map<number, () => void>();
    let next = 0;
    const setup = connect(open, undefined, (data) => ({
      ...data,
      openSession(request) {
        const id = next;
        next += 1;
        return new Promise((resolve, reject) => {
          waiting.set(id, () => {
            data.openSession(request).then(resolve, reject);
          });
        });
      },
    }));
    /** Lets the `n`th openSession (from 0) answer, once the worker has received it. */
    const release = async (n: number): Promise<void> => {
      await vi.waitFor(() => expect(waiting.has(n)).toBe(true));
      waiting.get(n)?.();
    };
    return { ...setup, release };
  }

  it('forwards nothing for an account closed meanwhile', async () => {
    const { fake, remote, release } = held();
    const opening = remote.openSession(session(A));
    // The worker gets the close while the open waits.
    await remote.closeSession(A);
    await release(0);
    await expect(opening).resolves.toEqual(CAPABILITIES);
    expect(fake.forwarding(A)).toBe(0);
  });

  it('forwards for the newest open of an account only, whichever answers first', async () => {
    const { fake, remote, release } = held();
    const first = remote.openSession(session(A));
    const second = remote.openSession(session(A));
    const third = remote.openSession(session(A));
    await release(1);
    await expect(second).resolves.toEqual(CAPABILITIES);
    await release(2);
    await release(0);
    await Promise.all([first, third]);
    expect(fake.forwarding(A)).toBe(1);
  });

  it('a close of another account leaves the open alone', async () => {
    const { fake, remote, release } = held();
    const opening = remote.openSession(session(A));
    await remote.closeSession(B);
    await release(0);
    await opening;
    expect(fake.forwarding(A)).toBe(1);
  });

  it('forwards nothing once the server closed', async () => {
    const { fake, remote, server, release } = held();
    const opening = remote.openSession(session(A));
    await release(0).then(() => server.close());
    // Answered as the server closed (or with the result, when it came first): nothing forwards.
    await opening.catch(() => undefined);
    await vi.waitFor(() => expect(fake.calls.map((c) => c.method)).toContain('openSession'));
    expect(fake.forwarding(A)).toBe(0);
  });
});

describe('the DataClient proxy', () => {
  it('rejects a search the worker’s repository doesn’t have (`searchCached` is optional)', async () => {
    const { remote } = connect(inProcess, undefined, (data) => ({
      ...data,
      catalogue(accountId) {
        const repository = { ...data.catalogue(accountId) };
        delete repository.searchCached;
        return repository;
      },
    }));
    const search = remote.catalogue(A).searchCached?.(SEARCH);
    expect(await failureOf(Promise.resolve(search))).toEqual({ code: 'UNKNOWN', op: 'search' });
  });

  it('drops an event on its channels that isn’t one, and keeps listening', async () => {
    const { remote, port2, server } = connect(inProcess);
    const onLog = vi.fn();
    const onRevalidated = vi.fn();
    remote.onLog(onLog);
    remote.catalogue(A).onRevalidated(onRevalidated);
    const event = (channel: string, payload: unknown): void => {
      port2.postMessage({ rpc: RPC_VERSION, kind: 'event', channel, payload });
    };
    event('log', { at: 1, level: 'loud', thread: 'worker', message: 'x' });
    event('log', { at: 1, level: 'info', thread: 'elsewhere', message: 'x' });
    event('log', 'x');
    event('revalidated', 'x');
    event('revalidated', { accountId: A, event: { ref: 'items', changed: true } });
    event('revalidated', { accountId: A, event: { ref: { store: 'items' }, changed: 'yes' } });
    event('revalidated', { accountId: A });
    const entry: LogEntry = { at: 1, level: 'info', thread: 'worker', message: 'ok' };
    server.forwardLog(entry);
    await drain(remote);
    expect(onLog).toHaveBeenCalledTimes(1);
    expect(onLog).toHaveBeenCalledWith(entry);
    expect(onRevalidated).not.toHaveBeenCalled();
  });

  it('forwards the worker RPC’s own warnings without looping', async () => {
    const workerLog = createLogger({ thread: 'worker', clock: { now: () => 5 } });
    const { remote, server, port1 } = connect(inProcess, workerLog);
    workerLog.onEntry(server.forwardLog);
    const crossed: LogEntry[] = [];
    remote.onLog((entry) => crossed.push(entry));
    port1.postMessage({ rpc: RPC_VERSION, kind: 'result', id: 1, value: STREAM_URL });
    await drain(remote);
    expect(crossed).toEqual([
      {
        at: 5,
        level: 'warn',
        thread: 'worker',
        message: 'rpc: malformed message',
        fields: { kind: 'result' },
      },
    ]);
  });
});
