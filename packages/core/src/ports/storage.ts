// IndexedDB behind a port (03 §3.4.7, §5.3, §5.7; ADR-0007). Contract file (CORE-01): a change
// needs an ADR. The type names `Db` and `DbTx` are what the lint rule `salon/no-raw-stream-url-log`
// matches as storage sinks (FND-05): keep them. Adapter: idb in platform-web (CORE-07a).
// The core has no DOM lib, so `IDBValidKey` and `IDBKeyRange` (03 §3.4.7) are replaced by the
// plain-data DbKey and DbRange below; the adapter turns them into IndexedDB's own.

/** The three databases (ADR-0007 §1): library on the main thread, cache in the data worker, diag on the main thread. */
export const DB_NAMES = ['salon-library', 'salon-cache', 'salon-diag'] as const;
export type DbName = (typeof DB_NAMES)[number];

/**
 * A key: what we use of `IDBValidKey`. Compound keys are arrays; IndexedDB keys can't hold
 * `undefined`, so a missing part is stored as `''` (ADR-0007, CapabilityMemo).
 */
export type DbKey = string | number | readonly DbKey[];

/** A key range on a store's key or on an index. */
export type DbRange =
  | { readonly only: DbKey }
  | {
      readonly lower?: DbKey;
      readonly upper?: DbKey;
      readonly lowerOpen?: boolean;
      readonly upperOpen?: boolean;
    };

export interface DbQuery {
  readonly index?: string;
  readonly range?: DbRange;
  readonly limit?: number;
  /** Newest first on an index by time. */
  readonly reverse?: boolean;
}

/**
 * Reads and writes inside one IndexedDB transaction. Values must be structured-clone data.
 * IndexedDB commits a transaction as soon as no request is pending, so code inside `Db.tx` awaits
 * only DbTx calls: no network, no timer, no message to the other thread.
 */
export interface DbTx {
  get<T>(store: string, key: DbKey): Promise<T | undefined>;
  put<T>(store: string, value: T): Promise<void>;
  delete(store: string, key: DbKey): Promise<void>;
  query<T>(store: string, query?: DbQuery): Promise<T[]>;
  /** Empties a store ("Clear cache", `SecretStore.clear()`). */
  clear(store: string): Promise<void>;
}

/**
 * A small promise wrapper over one open database (ADR-0007 §1). Its own calls run one transaction
 * each. A write past the quota (`QuotaExceededError`) rejects with an AppFailure `STORAGE_FULL`,
 * op `save-library`: the cache evicts and retries, the library evicts the cache first (03 §6.5).
 */
export interface Db extends DbTx {
  /** All or nothing: the transaction aborts if `fn` rejects (import, replace in place). */
  tx<R>(
    stores: readonly string[],
    mode: 'readonly' | 'readwrite',
    fn: (t: DbTx) => Promise<R>,
  ): Promise<R>;
  close(): void;
}

export interface DbStoreSpec {
  readonly keyPath: string | readonly string[];
  readonly autoIncrement?: boolean;
}

export interface DbIndexSpec {
  readonly keyPath: string | readonly string[];
  readonly unique?: boolean;
  readonly multiEntry?: boolean;
}

/** Schema changes, only inside the version-change transaction. */
export interface DbSchema {
  readonly storeNames: readonly string[];
  createStore(name: string, spec: DbStoreSpec): void;
  deleteStore(name: string): void;
  createIndex(store: string, name: string, spec: DbIndexSpec): void;
  deleteIndex(store: string, name: string): void;
}

/**
 * Runs inside `onupgradeneeded`, with the version-change transaction: schema changes plus data
 * migrations. `salon-library` runs its ordered migrations here, each tested against a fixture of
 * the previous version, and never deletes library data (03 §5.7); `salon-cache` and `salon-diag`
 * drop and recreate their stores. (An intersection, so the lint rule still sees a DbTx.)
 */
export type UpgradeFn = (
  tx: DbTx & DbSchema,
  oldVersion: number,
  newVersion: number,
) => Promise<void>;

/**
 * A `version` above the database's runs `upgrade`. One **below** it is an older build after a rollback
 * (ADR-0021 §7.4): `salon-library` and `salon-diag` open at the version they have and `upgrade` isn't
 * run. `salon-library` only gains stores and indexes (library-db.ts); in `salon-diag` a store that is
 * missing costs diagnostics only. `salon-cache` rejects (details `IndexedDB VersionError`), and its
 * owner builds it again. The newer build that comes back runs no step either, so it accepts the
 * records that the older one wrote meanwhile, without the fields that build doesn't know.
 */
export interface StorageFactory {
  open(name: DbName, version: number, upgrade: UpgradeFn): Promise<Db>;
}
