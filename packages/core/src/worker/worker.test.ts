// Both ends of the data worker (CORE-07c): `connectDataWorker` as the main thread uses it and
// `serveDataWorker` as the worker entry runs it, over Node's real MessageChannel (structured clone).
// A port pair stands in for the Worker and its `self`, with the `error` event a test fires by hand.
// Not over CORE-02's in-process channel: it hands a message to the listeners there when it was
// posted, while a real port dispatches it to those there when it arrives, and the worker's RPC
// server starts listening while it handles the boot message, after the main thread's first calls
// were posted. The browser test (apps/web) runs the real worker.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, type AppLogger } from '../app/index.ts';
import { films, testClock, type TestClock } from '../data/catalogue.test-support.ts';
import type { IndexPlace } from '../data/index.ts';
import { AppFailure, createCategoryTagger, fail } from '../domain/index.ts';
import type { AccountId, AppError, IndexId } from '../domain/index.ts';
import {
  MB,
  type HttpRequest,
  type HttpResponse,
  type LogEntry,
  type SearchRequest,
} from '../ports/index.ts';
import type { RemoteDataClient, RpcMessageEvent, RpcPort } from '../rpc/index.ts';
import { bootMessage, FALLBACK_LIMITS, readBoot } from './boot.ts';
import { connectDataWorker } from './connect.ts';
import { serveDataWorker } from './serve.ts';
import {
  A,
  B,
  gatedStorage,
  PanelTransport,
  PASS,
  sessionRequest,
  USER,
  type GatedStorage,
} from './worker.test-support.ts';

type MessageListener = (event: RpcMessageEvent) => void;
type ErrorListener = (event: { preventDefault(): void }) => void;

/** A port with the `error` event a Worker (main side) or its `self` (worker side) also has. */
interface ErrorPort extends RpcPort {
  addEventListener(type: 'message', listener: MessageListener): void;
  addEventListener(type: 'error', listener: ErrorListener): void;
  /** Fires `error` as the browser would; true when a listener prevented its default. */
  fail(): boolean;
  readonly errorListeners: number;
}

function withErrors(port: RpcPort): ErrorPort {
  const errors = new Set<ErrorListener>();
  const listen = (type: 'message' | 'error', listener: MessageListener | ErrorListener): void => {
    if (type === 'error') errors.add(listener as ErrorListener);
    else port.addEventListener('message', listener as MessageListener);
  };
  return {
    postMessage: (message) => port.postMessage(message),
    addEventListener: listen,
    removeEventListener: (type, listener) => port.removeEventListener(type, listener),
    start: () => port.start?.(),
    fail() {
      let prevented = false;
      for (const listener of [...errors]) {
        listener({
          preventDefault: () => {
            prevented = true;
          },
        });
      }
      return prevented;
    },
    get errorListeners() {
      return errors.size;
    },
  };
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

interface Pair {
  readonly port1: RpcPort;
  readonly port2: RpcPort;
  close(): void;
}

function channel(): Pair {
  const { port1, port2 } = new NodeMessageChannel();
  return {
    port1,
    port2,
    close() {
      port1.close();
      port2.close();
    },
  };
}

const opened: Pair[] = [];
afterEach(() => {
  for (const pair of opened.splice(0)) pair.close();
});

interface Started {
  readonly client: RemoteDataClient;
  readonly worker: ErrorPort;
  readonly scope: ErrorPort;
  readonly transport: PanelTransport;
  readonly storage: GatedStorage;
  /** The worker's. */
  readonly clock: TestClock;
  readonly mainLog: AppLogger;
  readonly onFailed: () => void;
}

/** Starts the worker end on one port, then connects the main end on the other. */
function start(pair: Pair, limits = { maxCategoryBytes: 4_000_000 }): Started {
  opened.push(pair);
  const transport = new PanelTransport();
  const storage = gatedStorage();
  const clock = testClock();
  const scope = withErrors(pair.port2);
  serveDataWorker(scope, {
    tagger: createCategoryTagger(),
    transport,
    clock,
    storage,
    random: () => 0,
  });
  const worker = withErrors(pair.port1);
  const mainLog = createLogger({ thread: 'main', clock: { now: () => 7 } });
  const onFailed = vi.fn();
  const client = connectDataWorker(worker, { limits, log: mainLog, onFailed });
  return { client, worker, scope, transport, storage, clock, mainLog, onFailed };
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

/** The worker's entries the main logger kept. */
const fromWorker = (log: AppLogger): LogEntry[] =>
  log.entries().filter((entry) => entry.thread === 'worker');

describe('the data worker', () => {
  it('boots with the limits, then serves the DataClient', async () => {
    const { client, transport } = start(channel(), { maxCategoryBytes: 1_000_000 });
    await expect(client.openSession(sessionRequest(A))).resolves.toMatchObject({
      kinds: ['live', 'movie', 'series'],
    });
    const categories = await client.catalogue(A).categories('movie');
    expect(categories).toMatchObject({ origin: 'network', stale: false });
    expect(categories.data.map((c) => c.id)).toEqual(['1', '2']);
    await expect(client.catalogue(A).categories('movie')).resolves.toMatchObject({
      origin: 'cache',
    });
    await expect(
      client.resolvePlayback(
        A,
        { kind: 'movie', id: '101', container: 'mp4' },
        { liveFormat: 'm3u8' },
      ),
    ).resolves.toMatchObject({ mode: 'vod', container: 'mp4' });
    expect(await failureOf(client.catalogue(A).items('movie', '9'))).toEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-category',
    });
    await client.closeSession(A);
    expect(await failureOf(client.checkAccount(A))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
    expect(transport.actions()).toEqual(['get_vod_categories', 'get_vod_streams']);
  });

  // F12 of CORE-16's design; F1 to F11 and F13 are in data/search-cached.test.ts.
  it('F12 searches what is cached: a rejection is an AppFailure with the op `search`', async () => {
    const { client, transport, clock } = start(channel());
    const request: SearchRequest = {
      q: 'film',
      kinds: ['movie'],
      excludeCategoryIds: {},
      includeAdultItems: true,
      limitPerKind: 50,
    };
    const search = (accountId = A, signal?: AbortSignal) => {
      const o = signal === undefined ? {} : { signal };
      return (
        client.catalogue(accountId).searchCached?.(request, o) ??
        Promise.reject(new Error('no search'))
      );
    };
    const failed = { code: 'UNKNOWN', op: 'search' };
    /** The search takes a turn each time the clock moves. */
    const settled = async <T>(promise: Promise<T>): Promise<T> => {
      let isOver = false;
      const settle = (): boolean => (isOver = true);
      promise.then(settle, settle);
      await vi.waitFor(
        () => {
          clock.advance(0);
          expect(isOver).toBe(true);
        },
        { interval: 1, timeout: 20_000 },
      );
      return promise;
    };

    expect(await failureOf(search())).toEqual(failed);
    await client.openSession(sessionRequest(A));
    await client.openSession(sessionRequest(B));
    await client.catalogue(A).items('movie', '1');
    const asked = transport.requests.length;
    await expect(settled(search())).resolves.toEqual({
      scope: 'cached-only',
      groups: { movie: [expect.objectContaining({ id: '101', langTags: [], rank: 2 })] },
    });
    // The other account has opened nothing.
    await expect(settled(search(B))).resolves.toEqual({
      scope: 'cached-only',
      groups: { movie: [] },
    });
    expect(transport.requests).toHaveLength(asked);

    const controller = new AbortController();
    const aborted = search(A, controller.signal);
    controller.abort();
    expect(await failureOf(aborted)).toEqual(failed);
    // Its account closes while it waits for its turn.
    const closed = search();
    await client.closeSession(A);
    expect(await failureOf(settled(closed))).toEqual(failed);
    expect(await failureOf(search())).toEqual(failed);
  });

  it('forwards the worker’s entries, redacted with the open session’s secrets', async () => {
    const { client, worker, mainLog } = start(channel());
    await client.openSession(sessionRequest(A));
    // A call the worker doesn't know, named after the password: its warning names the method.
    worker.postMessage({ rpc: 1, kind: 'call', id: 999, method: PASS, args: [] });
    await client.closeSession(A);
    const entries = fromWorker(mainLog);
    expect(entries.map((entry) => entry.message)).toEqual([
      'data session opened',
      'rpc: unknown method or malformed call',
    ]);
    expect(entries[1]?.fields?.['method']).not.toBe(PASS);
    expect(JSON.stringify(mainLog.entries())).not.toContain(PASS);
    expect(JSON.stringify(mainLog.entries())).not.toContain(USER);
  });

  it('closes the client when the worker fails: waiting and later calls reject UNKNOWN', async () => {
    const { client, worker, storage, mainLog, onFailed } = start(channel());
    storage.held = true;
    const opening = client.openSession(sessionRequest(A));
    worker.fail();
    worker.fail();
    expect(await failureOf(opening)).toEqual({ code: 'UNKNOWN', op: 'start' });
    expect(await failureOf(client.catalogue(A).categories('live'))).toEqual({
      code: 'UNKNOWN',
      op: 'load-categories',
    });
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(mainLog.entries().filter((entry) => entry.level === 'error')).toEqual([
      { at: 7, level: 'error', thread: 'main', message: 'the data worker failed' },
    ]);
  });
});

describe('a category too large for the device (CMP-05)', () => {
  /** The panel's films are past the byte guard; the companion has 700 of them in one index. */
  class HouseTransport extends PanelTransport {
    readonly pages: string[] = [];

    override send(request: HttpRequest): Promise<HttpResponse> {
      const { url, op } = request;
      if (!url.startsWith('/api/v1/')) {
        this.requests.push(request);
        return Promise.reject(fail('CATEGORY_TOO_LARGE', op, { approxBytes: 5 * MB }));
      }
      this.pages.push(url);
      const { pathname, searchParams } = new URL(url, 'http://salon');
      const offset = Number(searchParams.get('offset'));
      const items = films(700).slice(offset, offset + 500);
      const isThere = pathname === `/api/v1/index/${INDEX_ID}/categories/movie/20/items`;
      return Promise.resolve({
        status: isThere ? 200 : 404,
        finalUrl: url,
        text: () => Promise.resolve(JSON.stringify({ items, total: 700 })),
      });
    }
  }
  const INDEX_ID = '0123456789abcdef0123456789abcdef' as IndexId;

  function startHouse(indexOf: (accountId: AccountId) => IndexPlace | undefined) {
    const pair = channel();
    opened.push(pair);
    const transport = new HouseTransport();
    const scope = withErrors(pair.port2);
    serveDataWorker(scope, {
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      storage: gatedStorage(),
    });
    const limits = { maxCategoryBytes: 4 * MB };
    return { transport, client: connectDataWorker(withErrors(pair.port1), { limits, indexOf }) };
  }

  it('opens from the index of that account, as its record has it at that moment', async () => {
    const places = new Map<AccountId, IndexPlace>();
    const { client, transport } = startHouse((accountId) => places.get(accountId));
    await client.openSession(sessionRequest(A));
    await client.openSession(sessionRequest(B));
    // Refused before the account had an index: no request to the companion.
    const refusal = { code: 'CATEGORY_TOO_LARGE', op: 'load-category', approxBytes: 5 * MB };
    expect(await failureOf(client.catalogue(A).items('movie', '20'))).toEqual(refusal);
    expect(transport.pages).toEqual([]);

    // A build's answer came: the next visit opens it, and the provider isn't asked again.
    places.set(A, { baseUrl: '/api/v1', indexId: INDEX_ID });
    const { data } = await client.catalogue(A).items('movie', '20');
    expect(data).toEqual(films(700));
    expect(transport.pages).toHaveLength(2);
    expect(transport.requests).toHaveLength(1);

    // The other account has none, and an index that is gone is none.
    expect(await failureOf(client.catalogue(B).items('movie', '20'))).toEqual(refusal);
    expect(transport.pages).toHaveLength(2);
    places.set(B, { baseUrl: '/api/v1', indexId: 'f'.repeat(32) as IndexId });
    expect(await failureOf(client.catalogue(B).items('movie', '20'))).toEqual(refusal);
    expect(transport.pages).toHaveLength(3);
  });

  it('forgets an index that the account’s record no longer has', async () => {
    let place: IndexPlace | undefined = { baseUrl: '/api/v1', indexId: INDEX_ID };
    const { client, transport } = startHouse(() => place);
    await client.openSession(sessionRequest(A));
    await client.catalogue(A).items('movie', '20');
    place = undefined;
    await failureOf(client.catalogue(A).items('movie', '21'));
    expect(transport.pages.every((url) => url.includes('/movie/20/'))).toBe(true);
  });
});

describe('the data worker’s boot message', () => {
  it('ignores everything before its boot message, and any later one', async () => {
    const pair = channel();
    opened.push(pair);
    const scope = withErrors(pair.port2);
    const transport = new PanelTransport();
    serveDataWorker(scope, {
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      storage: gatedStorage(),
    });
    // Not booted: no RPC server yet, so nothing answers; no error handler either.
    pair.port1.postMessage({ rpc: 1, kind: 'call', id: 1, method: 'closeSession', args: [A] });
    expect(scope.fail()).toBe(false);
    const worker = withErrors(pair.port1);
    const client = connectDataWorker(worker, { limits: { maxCategoryBytes: 2_000_000 } });
    worker.postMessage(bootMessage({ maxCategoryBytes: 1 }));
    await client.openSession(sessionRequest(A));
    expect(scope.errorListeners).toBe(1);
  });

  it('falls back to the TV limits on a malformed boot message, and says so', async () => {
    const pair = channel();
    opened.push(pair);
    const scope = withErrors(pair.port2);
    const transport = new PanelTransport();
    serveDataWorker(scope, {
      tagger: createCategoryTagger(),
      transport,
      clock: testClock(),
      storage: gatedStorage(),
    });
    const mainLog = createLogger({ thread: 'main', clock: { now: () => 1 } });
    const client = connectDataWorker(withErrors(pair.port1), {
      limits: { maxCategoryBytes: Number.NaN },
      log: mainLog,
    });
    await client.openSession(sessionRequest(A));
    expect(fromWorker(mainLog).map((entry) => entry.message)).toContain(
      'data worker: malformed boot message, TV limits used',
    );
  });

  it('after the boot, logs an uncaught error without its message and keeps it from the main side', async () => {
    const { client, scope, onFailed, mainLog } = start(channel());
    await client.openSession(sessionRequest(A));
    expect(scope.fail()).toBe(true);
    await client.closeSession(A);
    expect(onFailed).not.toHaveBeenCalled();
    expect(fromWorker(mainLog).filter((entry) => entry.level === 'error')).toMatchObject([
      { message: 'data worker: uncaught error' },
    ]);
  });

  it('reads only a well-formed boot message', () => {
    expect(readBoot(bootMessage({ maxCategoryBytes: 5, cacheBudgetBytes: 6 }))).toEqual({
      maxCategoryBytes: 5,
      cacheBudgetBytes: 6,
    });
    expect(readBoot(bootMessage({ maxCategoryBytes: 5 }))).toEqual({ maxCategoryBytes: 5 });
    for (const other of [undefined, null, 'boot', { rpc: 1 }, { salonDataBoot: 2 }]) {
      expect(readBoot(other)).toBeUndefined();
    }
    for (const limits of [
      undefined,
      'x',
      {},
      { maxCategoryBytes: 0 },
      { maxCategoryBytes: Number.POSITIVE_INFINITY },
      { maxCategoryBytes: '5' },
      { maxCategoryBytes: 5, cacheBudgetBytes: -1 },
    ]) {
      expect(readBoot({ salonDataBoot: 1, limits })).toBe('malformed');
    }
    expect(FALLBACK_LIMITS).toEqual({ maxCategoryBytes: 4 * MB });
  });
});
