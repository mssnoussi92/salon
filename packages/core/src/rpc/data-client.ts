// The frozen DataClient (data/api.ts) served through the worker RPC (CORE-02; ADR-0008 §3,
// 03 §3.4.3). The worker entry (CORE-07c) calls `serveDataClient(self, runtime)`, where `runtime`
// is the DataClient implemented inside the worker, and forwards its logger's entries; the main
// thread calls `connectDataClient(worker)` and gets a DataClient back.
//
// - `catalogue(id)` is a local proxy: `catalogue(id).items(...)` crosses as the call
//   `catalogue.items(id, ...)`. The repository itself stays in the worker.
// - `onRevalidated` listens on the `revalidated` channel, filtered by account. The server
//   forwards a repository's events from the moment its session opens until it closes. An open
//   still in flight when its account is closed, opened again or the server closes forwards nothing.
// - The `log` channel carries the worker's entries, redacted with the secrets the worker holds.
//   The main side passes them to its logger's `ingest`, which redacts them again (CORE-03).
import { fail, type AccountId } from '../domain/index.ts';
import type { CatalogueRepository, DataClient, Revalidated } from '../data/index.ts';
import { LOG_LEVELS } from '../ports/index.ts';
import type { LogEntry, SourceCapabilities, Unsubscribe } from '../ports/index.ts';
import { createRpcClient } from './client.ts';
import type { RpcClientOptions } from './client.ts';
import { isRecord } from './protocol.ts';
import type { RpcMethods, RpcPort, SignalSlot } from './protocol.ts';
import { createRpcServer } from './server.ts';
import type { RpcServerOptions } from './server.ts';

const LOG_CHANNEL = 'log';
const REVALIDATED_CHANNEL = 'revalidated';

/** The repository methods that cross as calls; `onRevalidated` is a channel. */
type RemoteCatalogue = Required<Omit<CatalogueRepository, 'onRevalidated'>>;

/** The DataClient as the wire sees it: flat, with the account first in each repository call. */
type DataWire = Omit<DataClient, 'catalogue'> & {
  readonly [K in Extract<keyof RemoteCatalogue, string> as `catalogue.${K}`]: (
    accountId: AccountId,
    ...args: Parameters<RemoteCatalogue[K]>
  ) => ReturnType<RemoteCatalogue[K]>;
};

const arg = (at: number): SignalSlot => ({ at, kind: 'arg' });
const options = (at: number): SignalSlot => ({ at, kind: 'options' });

/**
 * One row per method (03 §6.1 ops). Positions count the account in front of a repository
 * call's own arguments.
 */
const DATA_CLIENT_METHODS: RpcMethods<DataWire> = {
  openSession: { op: 'start' },
  closeSession: { op: 'switch-account' },
  checkDraft: { op: 'check-account', signal: arg(3) },
  checkAccount: { op: 'check-account', signal: arg(1) },
  resolvePlayback: { op: 'play' },
  'catalogue.categories': { op: 'load-categories', signal: options(2) },
  'catalogue.items': { op: 'load-category', signal: options(3) },
  'catalogue.movieDetail': { op: 'load-detail', signal: options(2) },
  'catalogue.seriesDetail': { op: 'load-detail', signal: options(2) },
  'catalogue.nowNext': { op: 'load-epg', signal: options(2) },
  'catalogue.searchCached': { op: 'search', signal: options(2) },
  'catalogue.clear': { op: 'clear-cache' },
};

function isLogEntry(value: unknown): value is LogEntry {
  return (
    isRecord(value) &&
    typeof value.at === 'number' &&
    (LOG_LEVELS as readonly unknown[]).includes(value.level) &&
    (value.thread === 'main' || value.thread === 'worker') &&
    typeof value.message === 'string'
  );
}

function isRevalidated(value: unknown): value is Revalidated {
  return (
    isRecord(value) &&
    typeof value.changed === 'boolean' &&
    isRecord(value.ref) &&
    typeof value.ref.store === 'string'
  );
}

/** The main thread's DataClient over the worker, plus its log channel. */
export interface RemoteDataClient extends DataClient {
  /**
   * The worker's log entries. Pass each to the main logger's `ingest`, which checks it and
   * redacts it again with the main thread's secrets (03 §3.4.3, CORE-03).
   */
  onLog(listener: (entry: LogEntry) => void): Unsubscribe;
  /** For a worker that failed, or a teardown: every call still waiting rejects with UNKNOWN. */
  close(): void;
}

export function connectDataClient(
  port: RpcPort,
  clientOptions: RpcClientOptions = {},
): RemoteDataClient {
  const rpc = createRpcClient<DataWire>(port, DATA_CLIENT_METHODS, clientOptions);
  const catalogue = (accountId: AccountId): CatalogueRepository => ({
    categories: (kind, o) => rpc.call('catalogue.categories', accountId, kind, o),
    items: (kind, categoryId, o) => rpc.call('catalogue.items', accountId, kind, categoryId, o),
    movieDetail: (id, o) => rpc.call('catalogue.movieDetail', accountId, id, o),
    seriesDetail: (id, o) => rpc.call('catalogue.seriesDetail', accountId, id, o),
    nowNext: (channels, o) => rpc.call('catalogue.nowNext', accountId, channels, o),
    searchCached: (request, o) => rpc.call('catalogue.searchCached', accountId, request, o),
    clear: (scope) => rpc.call('catalogue.clear', accountId, scope),
    onRevalidated: (listener) =>
      rpc.on(REVALIDATED_CHANNEL, (payload) => {
        if (!isRecord(payload) || payload.accountId !== accountId) return;
        if (isRevalidated(payload.event)) listener(payload.event);
      }),
  });
  return {
    openSession: (session) => rpc.call('openSession', session),
    closeSession: (accountId) => rpc.call('closeSession', accountId),
    checkDraft: (sourceType, config, secrets, signal) =>
      rpc.call('checkDraft', sourceType, config, secrets, signal),
    checkAccount: (accountId, signal) => rpc.call('checkAccount', accountId, signal),
    catalogue,
    resolvePlayback: (accountId, target, prefs) =>
      rpc.call('resolvePlayback', accountId, target, prefs),
    onLog: (listener) =>
      rpc.on(LOG_CHANNEL, (payload) => {
        if (isLogEntry(payload)) listener(payload);
      }),
    close: () => rpc.close(),
  };
}

/** The worker's end: what the worker entry keeps after serving its DataClient. */
export interface DataClientServer {
  /**
   * Sends one entry of the worker's logger, already redacted there: pass it to that logger's
   * `onEntry` as is (CORE-03). Never logs, so it can't loop.
   */
  readonly forwardLog: (entry: LogEntry) => void;
  /** Stops listening, aborts the calls still running and stops forwarding revalidations. */
  close(): void;
}

export function serveDataClient(
  port: RpcPort,
  data: DataClient,
  serverOptions: RpcServerOptions = {},
): DataClientServer {
  const forwarding = new Map<AccountId, Unsubscribe>();
  /**
   * The latest openSession of each account still in flight (CORE-07c). Only that one may start
   * forwarding when it settles: a closeSession of the account, a newer openSession or `close()`
   * meanwhile means its session is gone, and a subscription would outlive it.
   */
  const opening = new Map<AccountId, object>();
  let closed = false;
  const stopForwarding = (accountId: AccountId): void => {
    forwarding.get(accountId)?.();
    forwarding.delete(accountId);
  };
  const server = createRpcServer<DataWire>(
    port,
    DATA_CLIENT_METHODS,
    {
      async openSession(session) {
        const { accountId } = session;
        const ticket = {};
        opening.set(accountId, ticket);
        let latest = false;
        let capabilities: SourceCapabilities;
        try {
          capabilities = await data.openSession(session);
        } finally {
          latest = opening.get(accountId) === ticket;
          if (latest) opening.delete(accountId);
        }
        if (closed || !latest) return capabilities;
        stopForwarding(accountId);
        const forward = (event: Revalidated): void =>
          server.emit(REVALIDATED_CHANNEL, { accountId, event });
        forwarding.set(accountId, data.catalogue(accountId).onRevalidated(forward));
        return capabilities;
      },
      closeSession(accountId) {
        opening.delete(accountId);
        stopForwarding(accountId);
        return data.closeSession(accountId);
      },
      checkDraft: (...args) => data.checkDraft(...args),
      checkAccount: (...args) => data.checkAccount(...args),
      resolvePlayback: (...args) => data.resolvePlayback(...args),
      'catalogue.categories': (id, ...args) => data.catalogue(id).categories(...args),
      'catalogue.items': (id, ...args) => data.catalogue(id).items(...args),
      'catalogue.movieDetail': (id, ...args) => data.catalogue(id).movieDetail(...args),
      'catalogue.seriesDetail': (id, ...args) => data.catalogue(id).seriesDetail(...args),
      'catalogue.nowNext': (id, ...args) => data.catalogue(id).nowNext(...args),
      'catalogue.searchCached': (id, ...args) =>
        data.catalogue(id).searchCached?.(...args) ?? Promise.reject(fail('UNKNOWN', 'search')),
      'catalogue.clear': (id, scope) => data.catalogue(id).clear(scope),
    },
    serverOptions,
  );
  return {
    forwardLog: (entry) => server.emit(LOG_CHANNEL, entry),
    close() {
      closed = true;
      opening.clear();
      for (const accountId of [...forwarding.keys()]) stopForwarding(accountId);
      server.close();
    },
  };
}
