// An in-memory StorageFactory for the core's Node tests (CORE-07b). Imported by tests only. It
// honours the frozen storage port the way the idb adapter (CORE-07a) does, so code tested on it
// behaves the same over IndexedDB:
// - keys and ranges in IndexedDB's order (numbers < strings < arrays, arrays part by part), compound
//   key paths, indexes ordered by their key then the primary key, `limit` (0, negative and NaN give
//   nothing; a fraction is truncated) and `reverse`;
// - values stored as copies; a record whose key path doesn't give a valid key is refused, and an
//   index skips it;
// - every Db call is one transaction; `tx` is all or nothing; transactions run one at a time;
// - an unknown store or index, a write in a read-only transaction and a closed connection reject
//   with the adapter's AppFailures; a write past `quotaBytes` rejects STORAGE_FULL, op save-library;
// - versions and upgrades: a lower version opens the newer database as it is, but for `salon-cache`,
//   which is refused (ports/storage.ts); an upgrade that rejects leaves the old
//   schema, and `seed` leaves a database at a version with a partial schema (CORE-07a §11).
import { fail, type OperationId } from '../domain/index.ts';
import type {
  Db,
  DbIndexSpec,
  DbKey,
  DbName,
  DbQuery,
  DbRange,
  DbSchema,
  DbStoreSpec,
  DbTx,
  StorageFactory,
  UpgradeFn,
} from '../ports/index.ts';

interface Row {
  readonly key: DbKey;
  readonly value: unknown;
  /** JSON length: what the quota counts. */
  readonly size: number;
}

interface StoreModel {
  readonly spec: DbStoreSpec;
  readonly indexes: Map<string, DbIndexSpec>;
  rows: Map<string, Row>;
}

interface DatabaseModel {
  version: number;
  stores: Map<string, StoreModel>;
}

/** A store as `seed` takes it. */
interface SeedStore extends DbStoreSpec {
  readonly indexes?: Readonly<Record<string, DbIndexSpec>>;
}

export interface MemoryStorage extends StorageFactory {
  /** What the web adapter adds for "Reset app": drops the database; its open connections close. */
  deleteDatabase(name: DbName): Promise<void>;
  /** Leaves `name` at `version` with only these stores, as a half-run upgrade would. */
  seed(name: DbName, version: number, stores: Readonly<Record<string, SeedStore>>): void;
  /** The stored values of a store, in key order. */
  rows(name: DbName, store: string): unknown[];
  /** The databases' versions, for the upgrade tests. */
  version(name: DbName): number | undefined;
  /** Total JSON length of everything stored; a write past it rejects STORAGE_FULL. */
  quotaBytes: number | undefined;
  /** Makes every read reject (a broken disk). */
  failReads: boolean;
  /** Counts the opens, the deletes and the transactions. */
  readonly calls: { opens: number; deletes: number; transactions: number };
}

const READ: OperationId = 'load-library';
const WRITE: OperationId = 'save-library';
const MAX_COUNT = 2 ** 32 - 1;

const notFound = (op: OperationId): Error =>
  fail('UNKNOWN', op, { details: 'IndexedDB NotFoundError' });

/** A copy, the way IndexedDB clones what it stores (plain data only). */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isKey(value: unknown): value is DbKey {
  if (typeof value === 'number') return !Number.isNaN(value);
  if (typeof value === 'string') return true;
  return Array.isArray(value) && value.every(isKey);
}

const rank = (key: DbKey): number => {
  if (typeof key === 'number') return 0;
  return typeof key === 'string' ? 1 : 2;
};

/** IndexedDB's key order. */
export function compareKeys(a: DbKey, b: DbKey): number {
  const order = rank(a) - rank(b);
  if (order !== 0) return order;
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') return a === b ? 0 : a < b ? -1 : 1;
  const left = a as readonly DbKey[];
  const right = b as readonly DbKey[];
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const part = compareKeys(left[i] as DbKey, right[i] as DbKey);
    if (part !== 0) return part;
  }
  return left.length - right.length;
}

/** A Map key for a DbKey: numbers and strings tagged apart, so 1 and '1' stay two keys. */
const encode = (key: DbKey): string =>
  JSON.stringify(key, (_, v: unknown) => {
    if (typeof v === 'number') return `n:${String(v)}`;
    return typeof v === 'string' ? `s:${v}` : v;
  });

function keyOf(value: unknown, path: string | readonly string[]): DbKey | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const part = (name: string): unknown => Reflect.get(value, name);
  const key = typeof path === 'string' ? part(path) : path.map(part);
  return isKey(key) ? key : undefined;
}

function inRange(key: DbKey, range: DbRange | undefined): boolean {
  if (range === undefined) return true;
  if ('only' in range) return compareKeys(key, range.only) === 0;
  const { lower, upper, lowerOpen = false, upperOpen = false } = range;
  if (lower !== undefined) {
    const c = compareKeys(key, lower);
    if (c < 0 || (c === 0 && lowerOpen)) return false;
  }
  if (upper !== undefined) {
    const c = compareKeys(key, upper);
    if (c > 0 || (c === 0 && upperOpen)) return false;
  }
  return true;
}

/** The port's limit as a count: undefined for none. */
function countOf(limit: number | undefined): number | undefined {
  if (limit === undefined || limit > MAX_COUNT) return undefined;
  return limit > 0 ? Math.floor(limit) : 0;
}

function snapshot(model: DatabaseModel): DatabaseModel {
  const stores = new Map<string, StoreModel>();
  for (const [name, store] of model.stores) {
    stores.set(name, {
      spec: store.spec,
      indexes: new Map(store.indexes),
      rows: new Map(store.rows),
    });
  }
  return { version: model.version, stores };
}

function restore(model: DatabaseModel, saved: DatabaseModel): void {
  model.version = saved.version;
  model.stores = saved.stores;
}

export function createMemoryStorage(): MemoryStorage {
  const databases = new Map<DbName, DatabaseModel>();
  /** Each live connection's model; a deleted database's connections close. */
  const connections = new Map<DbName, Set<{ closed: boolean }>>();
  let queue: Promise<unknown> = Promise.resolve();
  const calls = { opens: 0, deletes: 0, transactions: 0 };

  const storage: MemoryStorage = {
    quotaBytes: undefined,
    failReads: false,
    calls,
    open,
    deleteDatabase(name) {
      calls.deletes += 1;
      databases.delete(name);
      for (const connection of connections.get(name) ?? []) connection.closed = true;
      connections.delete(name);
      return Promise.resolve();
    },
    seed(name, version, stores) {
      const model: DatabaseModel = { version, stores: new Map() };
      for (const [store, { indexes = {}, ...spec }] of Object.entries(stores)) {
        model.stores.set(store, {
          spec,
          indexes: new Map(Object.entries(indexes)),
          rows: new Map(),
        });
      }
      databases.set(name, model);
    },
    rows(name, store) {
      const rows = databases.get(name)?.stores.get(store)?.rows;
      if (rows === undefined) return [];
      return [...rows.values()]
        .sort((a, b) => compareKeys(a.key, b.key))
        .map((row) => copy(row.value));
    },
    version: (name) => databases.get(name)?.version,
  };

  /** Runs `job` after every earlier transaction, as IndexedDB does for overlapping ones. */
  function serial<R>(job: () => Promise<R>): Promise<R> {
    const run = queue.then(job);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function usedBytes(model: DatabaseModel): number {
    let total = 0;
    for (const store of model.stores.values())
      for (const row of store.rows.values()) total += row.size;
    return total;
  }

  /** Store calls over `model`, limited to `scope` (all stores inside an upgrade). */
  function txApi(
    model: DatabaseModel,
    scope: readonly string[] | null,
    writable: boolean,
    ops = { read: READ, write: WRITE },
  ): DbTx {
    const store = (name: string, op: OperationId): StoreModel => {
      const found = model.stores.get(name);
      if (found === undefined || (scope !== null && !scope.includes(name))) throw notFound(op);
      return found;
    };
    const reading = (op: OperationId): void => {
      if (storage.failReads) throw fail('UNKNOWN', op, { details: 'IndexedDB UnknownError' });
    };
    const writing = (op: OperationId): void => {
      if (!writable) throw fail('UNKNOWN', op, { details: 'IndexedDB ReadOnlyError' });
    };
    /** A throw becomes a rejection, as a failed IndexedDB request would. */
    const attempt = <R>(call: () => R): Promise<R> =>
      new Promise((resolve) => {
        resolve(call());
      });
    return {
      get<T>(name: string, key: DbKey): Promise<T | undefined> {
        return attempt(() => {
          reading(ops.read);
          const row = store(name, ops.read).rows.get(encode(key));
          return row === undefined ? undefined : copy(row.value as T);
        });
      },
      put<T>(name: string, value: T): Promise<void> {
        return attempt(() => {
          writing(ops.write);
          const target = store(name, ops.write);
          const key = keyOf(value, target.spec.keyPath);
          if (key === undefined)
            throw fail('UNKNOWN', ops.write, { details: 'IndexedDB DataError' });
          const stored = copy(value);
          const size = JSON.stringify(stored).length;
          const id = encode(key);
          const before = target.rows.get(id)?.size ?? 0;
          if (
            storage.quotaBytes !== undefined &&
            usedBytes(model) - before + size > storage.quotaBytes
          ) {
            throw fail('STORAGE_FULL', 'save-library', { details: 'IndexedDB QuotaExceededError' });
          }
          target.rows.set(id, { key, value: stored, size });
        });
      },
      delete(name: string, key: DbKey): Promise<void> {
        return attempt(() => {
          writing(ops.write);
          store(name, ops.write).rows.delete(encode(key));
        });
      },
      query<T>(name: string, query: DbQuery = {}): Promise<T[]> {
        return attempt(() => {
          reading(ops.read);
          const source = store(name, ops.read);
          let keyPath: string | readonly string[] | undefined;
          if (query.index !== undefined) {
            keyPath = source.indexes.get(query.index)?.keyPath;
            if (keyPath === undefined) throw notFound(ops.read);
          }
          const limit = countOf(query.limit);
          if (limit === 0) return [];
          const entries: { key: DbKey; primary: DbKey; value: unknown }[] = [];
          for (const row of source.rows.values()) {
            const key = keyPath === undefined ? row.key : keyOf(row.value, keyPath);
            if (key !== undefined && inRange(key, query.range)) {
              entries.push({ key, primary: row.key, value: row.value });
            }
          }
          entries.sort((a, b) => compareKeys(a.key, b.key) || compareKeys(a.primary, b.primary));
          if (query.reverse === true) entries.reverse();
          return entries.slice(0, limit).map((entry) => copy(entry.value as T));
        });
      },
      clear(name: string): Promise<void> {
        return attempt(() => {
          writing(ops.write);
          store(name, ops.write).rows = new Map();
        });
      },
    };
  }

  function connect(name: DbName, model: DatabaseModel): Db {
    const state = { closed: false };
    let live = connections.get(name);
    if (live === undefined) {
      live = new Set();
      connections.set(name, live);
    }
    live.add(state);
    const tx = <R>(
      stores: readonly string[],
      mode: 'readonly' | 'readwrite',
      fn: (t: DbTx) => Promise<R>,
    ): Promise<R> => {
      const op = mode === 'readonly' ? READ : WRITE;
      if (state.closed)
        return Promise.reject(fail('UNKNOWN', op, { details: 'IndexedDB connection closed' }));
      if (stores.some((store) => !model.stores.has(store))) return Promise.reject(notFound(op));
      calls.transactions += 1;
      return serial(async () => {
        const saved = snapshot(model);
        try {
          return await fn(txApi(model, stores, mode === 'readwrite'));
        } catch (caught) {
          restore(model, saved);
          throw caught;
        }
      });
    };
    return {
      tx,
      get: (store, key) => tx([store], 'readonly', (t) => t.get(store, key)),
      put: (store, value) => tx([store], 'readwrite', (t) => t.put(store, value)),
      delete: (store, key) => tx([store], 'readwrite', (t) => t.delete(store, key)),
      query: (store, query) => tx([store], 'readonly', (t) => t.query(store, query)),
      clear: (store) => tx([store], 'readwrite', (t) => t.clear(store)),
      close() {
        state.closed = true;
        live.delete(state);
      },
    };
  }

  /** DbTx plus DbSchema over the version-change transaction (every store in scope). */
  function upgradeTx(model: DatabaseModel): DbTx & DbSchema {
    const api = txApi(model, null, true, { read: 'start', write: 'start' });
    return {
      get: (store, key) => api.get(store, key),
      put: (store, value) => api.put(store, value),
      delete: (store, key) => api.delete(store, key),
      query: (store, query) => api.query(store, query),
      clear: (store) => api.clear(store),
      get storeNames() {
        return [...model.stores.keys()];
      },
      createStore(name, spec) {
        if (model.stores.has(name))
          throw fail('UNKNOWN', 'start', { details: 'IndexedDB ConstraintError' });
        model.stores.set(name, { spec, indexes: new Map(), rows: new Map() });
      },
      deleteStore(name) {
        if (!model.stores.delete(name)) throw notFound('start');
      },
      createIndex(store, name, spec) {
        const target = model.stores.get(store);
        if (target === undefined) throw notFound('start');
        target.indexes.set(name, spec);
      },
      deleteIndex(store, name) {
        if (model.stores.get(store)?.indexes.delete(name) !== true) throw notFound('start');
      },
    };
  }

  function open(name: DbName, version: number, upgrade: UpgradeFn): Promise<Db> {
    calls.opens += 1;
    return serial(async () => {
      const existing = databases.get(name);
      const model = existing ?? { version: 0, stores: new Map<string, StoreModel>() };
      if (version < model.version && name === 'salon-cache')
        throw fail('UNKNOWN', 'start', { details: 'IndexedDB VersionError' });
      if (version > model.version) {
        const saved = snapshot(model);
        const oldVersion = model.version;
        try {
          await upgrade(upgradeTx(model), oldVersion, version);
        } catch (caught) {
          restore(model, saved);
          throw caught;
        }
        model.version = version;
      }
      databases.set(name, model);
      return connect(name, model);
    });
  }

  return storage;
}
