// The data runtime (CORE-07c; ADR-0008 §1, §4; 03 §3.3, §3.4.3): the DataClient as it runs inside
// the data worker, behind CORE-02's RPC. Once per runtime it makes the one RequestScheduler over
// the raw transport (CORE-06) and opens `salon-cache` (CORE-07b); per open account session it
// creates the source's provider (CORE-04a–c) and that session's CatalogueRepository (CORE-07b).
//
// - Credentials live here only (ADR-0008 §4): in an open session's provider, until closeSession
//   or the worker ends; a draft check keeps none once it settles. Whenever the set of secrets held
//   changes, `onSecrets` gets all of them: the worker logger's redactor (03 §3.4.3, CORE-03).
// - One session per account: opening an account again replaces its session. A closeSession, or a
//   newer openSession, of the same account while an open still waits for the cache makes that open
//   reject (UNKNOWN, `start`) and keep nothing.
// - A device runtime (ADR-0004 §5, §7): every provider gets `role: 'device'` and the profile's
//   `maxCategoryBytes`; every repository gets its `cacheBudgetBytes`, and the same
//   `maxCategoryBytes`, so an oversize marker recorded under a smaller limit no longer blocks
//   (OD-13 item 3).
// - A category past that limit is read from the account's index (CMP-05), when the main thread has
//   said where it is (`indexOf`).
// - A call for an account with no open session rejects with UNKNOWN and the call's op.
// - The account check goes in its 03 §6.2 row's lane (`user`): DataClient.checkAccount carries no
//   priority, and the check the refusal classifier asks for must not wait behind lists.
// - `salon-cache` starts opening when the runtime is made, so the first session doesn't wait for
//   it. A failed open rejects that openSession (op `start`), and the next one tries again.
// - One search among the cached categories for all the sessions (CORE-16), so what it keeps in
//   memory has one limit. A session that closes and a cleared cache take their share with them.
import { fail } from '../domain/index.ts';
import type {
  AccountId,
  AccountStatus,
  CategoryTagger,
  OperationId,
  SourceSecrets,
  SourceType,
} from '../domain/index.ts';
import type {
  CapabilityLimits,
  Clock,
  Db,
  DbName,
  HttpTransport,
  Logger,
  SourceCallOpts,
  SourceDeps,
  SourceFactory,
  SourceProvider,
  StorageFactory,
  Unsubscribe,
} from '../ports/index.ts';
import type { CatalogueRepository, DataClient, IndexPlace } from '../data/index.ts';
import {
  createCachedSearch,
  createCatalogueRepository,
  createFirstAnswers,
  createIndexPages,
  createRequestScheduler,
  createTagRules,
  openCatalogueCache,
  type SessionCatalogue,
} from '../data/index.ts';
import { xtreamDataFactory } from '../sources/xtream/index.ts';

export interface DataRuntimeDeps {
  /** The raw transport (platform-web's fetch, CORE-04d); the runtime wraps it in its scheduler. */
  readonly transport: HttpTransport;
  readonly clock: Clock;
  /** The worker's logger (CORE-03), whose entries the worker forwards to the main thread. */
  readonly log: Logger;
  /** Opens `salon-cache` in this thread. */
  readonly storage: StorageFactory;
  /** Rebuilds a damaged `salon-cache` (`IdbStorage.deleteDatabase`). */
  readonly deleteDatabase?: (name: DbName) => Promise<void>;
  /** The device profile's limits, from the boot message (03 §3.4.10). */
  readonly limits: CapabilityLimits;
  /** What gives the categories their language tags: its rules load with the first list. */
  readonly tagger: CategoryTagger;
  /** Where the account's index is, as far as the main thread has said (index-place.ts). */
  readonly indexOf?: (accountId: AccountId) => IndexPlace | undefined;
  /** The source factories by type. Default: Xtream only (v0.1). */
  readonly sources?: readonly SourceFactory<unknown>[];
  /** Every secret the runtime holds, each time that set changes: the logger's `setSecrets`. */
  readonly onSecrets?: (secrets: readonly string[]) => void;
  /** The scheduler's backoff jitter; tests pass a fixed one. */
  readonly random?: () => number;
}

interface Session {
  readonly provider: SourceProvider;
  readonly catalogue: SessionCatalogue;
  readonly secrets: readonly string[];
}

const noop = (): void => undefined;

const callOpts = (signal: AbortSignal | undefined): SourceCallOpts =>
  signal === undefined ? {} : { signal };

/** The factory's provider for a config it parses; anything it refuses is a caller's bug. */
function createProvider<Config>(
  factory: SourceFactory<Config>,
  config: unknown,
  secrets: SourceSecrets,
  deps: SourceDeps,
  op: OperationId,
): SourceProvider {
  const parsed = factory.parseConfig(config);
  if (!parsed.ok) throw fail('UNKNOWN', op);
  try {
    return factory.create({ config: parsed.value, secrets }, deps);
  } catch {
    // The provider refuses missing secrets: AccountService checks the form before (ONB-02).
    throw fail('UNKNOWN', op);
  }
}

export function createDataRuntime(deps: DataRuntimeDeps): DataClient {
  const { clock, log, limits, storage, deleteDatabase } = deps;
  const sources = deps.sources ?? [xtreamDataFactory];
  const answers = createFirstAnswers(deps.transport, clock);
  const http = createRequestScheduler({
    transport: answers.transport,
    clock,
    log,
    ...(deps.random === undefined ? {} : { random: deps.random }),
  });
  const sourceDeps: SourceDeps = {
    http,
    clock,
    log,
    role: 'device',
    maxCategoryBytes: limits.maxCategoryBytes,
  };
  /** The same scheduler, asked once each time (`answerWithinMs`): the source's own options can't say it. */
  const onceDeps: SourceDeps = {
    ...sourceDeps,
    http: {
      kind: http.kind,
      canSetRestrictedHeaders: http.canSetRestrictedHeaders,
      send: (request) => http.send({ ...request, retry: 'never' }),
    },
  };
  const budget =
    limits.cacheBudgetBytes === undefined ? {} : { budgetBytes: limits.cacheBudgetBytes };
  const search = createCachedSearch({ clock, log });
  const tagRules = createTagRules({ tagger: deps.tagger, clock, log });
  const sessions = new Map<AccountId, Session>();
  /** The open of each account still waiting for the cache; a close or a newer open replaces it. */
  const opening = new Map<AccountId, object>();
  /** The secrets of the draft checks in flight. */
  const drafts = new Set<readonly string[]>();

  let cache: Promise<Db> | undefined;
  function openCache(): Promise<Db> {
    if (cache === undefined) {
      const opened = openCatalogueCache({
        storage,
        log,
        ...(deleteDatabase === undefined ? {} : { deleteDatabase }),
      });
      cache = opened;
      // openCatalogueCache logged the failure; the next session tries again.
      opened.catch(() => {
        if (cache === opened) cache = undefined;
      });
    }
    return cache;
  }

  function publishSecrets(): void {
    if (deps.onSecrets === undefined) return;
    const held = new Set<string>();
    for (const session of sessions.values()) for (const secret of session.secrets) held.add(secret);
    for (const draft of drafts) for (const secret of draft) held.add(secret);
    deps.onSecrets([...held]);
  }

  function providerFor(
    sourceType: SourceType,
    config: unknown,
    secrets: SourceSecrets,
    op: OperationId,
    from = sourceDeps,
  ): SourceProvider {
    const factory = sources.find((candidate) => candidate.type === sourceType);
    if (factory === undefined) throw fail('UNKNOWN', op);
    return createProvider(factory, config, secrets, from, op);
  }

  function opened(accountId: AccountId, op: OperationId): Session {
    const session = sessions.get(accountId);
    if (session === undefined) throw fail('UNKNOWN', op);
    return session;
  }

  /** Forgets the account's session, and stops an open of it still waiting. */
  function endSession(accountId: AccountId): void {
    opening.delete(accountId);
    const session = sessions.get(accountId);
    if (session === undefined) return;
    sessions.delete(accountId);
    session.catalogue.dispose();
    search.forget(accountId);
    publishSecrets();
  }

  void openCache();

  return {
    async openSession(request) {
      const { accountId } = request;
      const { sourceType, config, secrets } = request;
      const provider = providerFor(sourceType, config, secrets, 'start');
      let once: SourceProvider | undefined;
      endSession(accountId);
      const ticket = {};
      opening.set(accountId, ticket);
      const stillMine = (): boolean => opening.get(accountId) === ticket;
      let db: Db;
      try {
        db = await openCache();
      } catch (caught) {
        if (stillMine()) opening.delete(accountId);
        throw caught;
      }
      // Closed, or opened again, meanwhile: this session never existed.
      if (!stillMine()) throw fail('UNKNOWN', 'start');
      opening.delete(accountId);
      const catalogue = createCatalogueRepository({
        accountId,
        source: provider,
        firstAnswer: answers.wait,
        sourceOnce: () => (once ??= providerFor(sourceType, config, secrets, 'start', onceDeps)),
        db,
        clock,
        log,
        tagRules,
        maxCategoryBytes: limits.maxCategoryBytes,
        listRefused: createIndexPages({
          http: deps.transport,
          place: () => deps.indexOf?.(accountId),
          sourceKey: provider.sourceKey,
          maxCategoryBytes: limits.maxCategoryBytes,
          log,
        }),
        search,
        ...budget,
      });
      sessions.set(accountId, { provider, catalogue, secrets: provider.secretsForRedaction() });
      publishSecrets();
      log.info('data session opened', { sourceType });
      return provider.capabilities();
    },

    closeSession(accountId) {
      endSession(accountId);
      return Promise.resolve();
    },

    async checkDraft(sourceType, config, secrets, signal): Promise<AccountStatus> {
      const provider = providerFor(sourceType, config, secrets, 'check-account');
      const held = provider.secretsForRedaction();
      drafts.add(held);
      publishSecrets();
      try {
        return await provider.checkAccount(callOpts(signal));
      } finally {
        drafts.delete(held);
        publishSecrets();
      }
    },

    async checkAccount(accountId, signal) {
      return opened(accountId, 'check-account').provider.checkAccount(callOpts(signal));
    },

    catalogue(accountId): CatalogueRepository {
      const use = <T>(op: OperationId, run: (c: SessionCatalogue) => Promise<T>): Promise<T> => {
        const session = sessions.get(accountId);
        return session === undefined ? Promise.reject(fail('UNKNOWN', op)) : run(session.catalogue);
      };
      return {
        categories: (kind, o) => use('load-categories', (c) => c.categories(kind, o)),
        items: (kind, categoryId, o) => use('load-category', (c) => c.items(kind, categoryId, o)),
        movieDetail: (id, o) => use('load-detail', (c) => c.movieDetail(id, o)),
        seriesDetail: (id, o) => use('load-detail', (c) => c.seriesDetail(id, o)),
        nowNext: (channels, o) => use('load-epg', (c) => c.nowNext(channels, o)),
        searchCached: (request, o) =>
          use('search', (c) => search.search({ accountId, cache: c.cached }, request, o?.signal)),
        clear: (scope) =>
          use('clear-cache', async (c) => {
            await c.clear(scope);
            search.forget(scope === 'all' ? undefined : accountId);
          }),
        onRevalidated: (listener): Unsubscribe =>
          sessions.get(accountId)?.catalogue.onRevalidated(listener) ?? noop,
      };
    },

    async resolvePlayback(accountId, target, prefs) {
      return opened(accountId, 'play').provider.resolvePlayback(target, prefs);
    },
  };
}
