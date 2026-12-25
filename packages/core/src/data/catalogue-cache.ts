// The `salon-cache` database (CORE-07b; ADR-0007 §1, §3, §4; 03 §5.3, §5.7): owned by the data
// worker, disposable, never migrated. A version change drops every store and creates them again.
//
// Each cached entry (a kind's category list, one category's contents, one detail) is two records
// written in one transaction: its data in `categories`, `items` or `details`, and a small `usage`
// record with what the cache policy needs (when it was fetched, its content hash, its size, when it
// was last used, its sourceKey). So a read touches `lastUsedAt` without rewriting a multi-megabyte
// list, an unchanged revalidation only moves `fetchedAt`, and the 50 MB budget per sourceKey is the
// sum of the `usage` records of that source, walked least recently used first (US-55 AC5).
//
// CORE-07a §11: an upgrade that outlived its transaction leaves the database at the new version
// with part of its schema, and the next open at that version runs no upgrade. `openCatalogueCache`
// checks every store and index after opening and, when one is missing, deletes the database and
// opens it again; the same for any failed open (a newer version left by a later build, a blocked or
// failed upgrade). The cache can always be rebuilt from the provider.
import { AppFailure, toAppError } from '../domain/index.ts';
import type { AccountId, CatalogueKind, SourceKey } from '../domain/index.ts';
import type { Db, DbName, Logger, StorageFactory, UpgradeFn } from '../ports/index.ts';

/**
 * Bump it to change a store or an index: the cache is dropped and rebuilt (03 §5.7). A new optional
 * field in a record needs no bump when older records still read: `OversizeRecord.limitBytes`
 * (BUG-OVERSIZE-1) and `PayloadRecord.rulesVersion` for titles (US-29b) kept version 1.
 */
export const SALON_CACHE_VERSION = 1;

export const CACHE_STORES = {
  categories: 'categories',
  items: 'items',
  details: 'details',
  usage: 'usage',
  oversize: 'oversize',
} as const;

/** The stores that hold an entry's data. */
export type PayloadStore = 'categories' | 'items' | 'details';

/** The indexes, by store. */
export const CACHE_INDEXES = {
  /** [sourceKey, lastUsedAt]: the budget walk, least recently used first. */
  bySourceLastUsed: 'by_source_lastUsed',
  /** lastUsedAt: the quota eviction across every source. */
  byLastUsed: 'by_lastUsed',
  /** accountId: "Clear cache" for one account. */
  byAccount: 'by_account',
} as const;

/** `categories`, `items`, `details`: an entry's data. `id` is `''` for a kind's category list. */
export interface PayloadRecord<T> {
  readonly accountId: AccountId;
  readonly kind: CatalogueKind;
  readonly id: string;
  readonly data: T;
  /**
   * The version of the rules the data was made with: `CATEGORY_RULES_VERSION` for `categories` (the
   * languages' and the themes' in one number), the clean-title rules' `dataVersion` for `items` and
   * `details`. Absent for what was stored before clean titles (US-29b for films and series,
   * CHORE-NAMES-20 for channels), and for categories that the rules couldn't be loaded for.
   */
  readonly rulesVersion?: number;
}

/** `usage`: one per entry, keyed [accountId, store, kind, id]. */
export interface UsageRecord {
  readonly accountId: AccountId;
  readonly store: PayloadStore;
  readonly kind: CatalogueKind;
  readonly id: string;
  /** The source whose 50 MB budget the entry counts against. */
  readonly sourceKey: SourceKey;
  /** Epoch ms of the network answer the data came from (or that confirmed it). */
  readonly fetchedAt: number;
  readonly hash: string;
  /** The data's size as JSON text, in UTF-16 units: the budget's measure. */
  readonly bytes: number;
  /** Epoch ms of the last read or write. */
  readonly lastUsedAt: number;
}

/** `oversize`: the category raised CATEGORY_TOO_LARGE on this device (ADR-0004 §7). */
export interface OversizeRecord {
  readonly accountId: AccountId;
  readonly kind: CatalogueKind;
  readonly id: string;
  /** Where the guard stopped: just past the limit (a streamed count) or the whole size. */
  readonly approxBytes?: number;
  /**
   * The byte limit that refused the category (`limits.maxCategoryBytes`). The marker blocks only
   * while the device's limit is no larger (OD-13 item 3). Absent in a marker written before
   * BUG-OVERSIZE-1, or by a repository that knew no limit.
   */
  readonly limitBytes?: number;
  /** Epoch ms. The marker lasts as long as a category list (6 h). */
  readonly seenAt: number;
}

const ENTRY_KEY = ['accountId', 'kind', 'id'] as const;

/** Drops every store and creates the current ones: the cache is never migrated (03 §5.7). */
export const upgradeSalonCache: UpgradeFn = (tx) => {
  for (const name of [...tx.storeNames]) tx.deleteStore(name);
  tx.createStore(CACHE_STORES.categories, { keyPath: ENTRY_KEY });
  tx.createStore(CACHE_STORES.items, { keyPath: ENTRY_KEY });
  tx.createStore(CACHE_STORES.details, { keyPath: ENTRY_KEY });
  tx.createStore(CACHE_STORES.usage, { keyPath: ['accountId', 'store', 'kind', 'id'] });
  tx.createIndex(CACHE_STORES.usage, CACHE_INDEXES.bySourceLastUsed, {
    keyPath: ['sourceKey', 'lastUsedAt'],
  });
  tx.createIndex(CACHE_STORES.usage, CACHE_INDEXES.byLastUsed, { keyPath: 'lastUsedAt' });
  tx.createIndex(CACHE_STORES.usage, CACHE_INDEXES.byAccount, { keyPath: 'accountId' });
  tx.createStore(CACHE_STORES.oversize, { keyPath: ENTRY_KEY });
  tx.createIndex(CACHE_STORES.oversize, CACHE_INDEXES.byAccount, { keyPath: 'accountId' });
  return Promise.resolve();
};

const ALL_STORES = Object.values(CACHE_STORES);

/** Every store and index the current version creates; rejects when one is missing. */
async function checkSchema(db: Db): Promise<void> {
  await db.tx(ALL_STORES, 'readonly', async (t) => {
    await t.query(CACHE_STORES.usage, { index: CACHE_INDEXES.bySourceLastUsed, limit: 1 });
    await t.query(CACHE_STORES.usage, { index: CACHE_INDEXES.byLastUsed, limit: 1 });
    await t.query(CACHE_STORES.usage, { index: CACHE_INDEXES.byAccount, limit: 1 });
    await t.query(CACHE_STORES.oversize, { index: CACHE_INDEXES.byAccount, limit: 1 });
  });
}

export interface OpenCatalogueCacheDeps {
  readonly storage: StorageFactory;
  /**
   * Deletes a database (the web adapter's `IdbStorage.deleteDatabase`). Without it a damaged
   * cache can't be rebuilt, and the open rejects.
   */
  readonly deleteDatabase?: (name: DbName) => Promise<void>;
  readonly log: Logger;
}

const NAME: DbName = 'salon-cache';

/** A failure as an AppFailure for op `start`, keeping its code and details. */
function startFailure(caught: unknown): AppFailure {
  return new AppFailure({ ...toAppError(caught, 'start'), op: 'start' });
}

async function openChecked(storage: StorageFactory): Promise<Db> {
  const db = await storage.open(NAME, SALON_CACHE_VERSION, upgradeSalonCache);
  try {
    await checkSchema(db);
  } catch (caught) {
    db.close();
    throw caught;
  }
  return db;
}

/**
 * Opens `salon-cache` at the current version, in the data worker. A database that fails to open or
 * lacks a store or an index is deleted and opened again, once. Rejects with an AppFailure, op
 * `start`.
 */
export async function openCatalogueCache(deps: OpenCatalogueCacheDeps): Promise<Db> {
  const { storage, deleteDatabase, log } = deps;
  try {
    return await openChecked(storage);
  } catch (caught) {
    const failure = startFailure(caught);
    log.warn('salon-cache unusable', {
      code: failure.error.code,
      op: 'start',
      details: failure.error.details,
      rebuild: deleteDatabase !== undefined,
    });
    if (deleteDatabase === undefined) throw failure;
  }
  try {
    await deleteDatabase(NAME);
    return await openChecked(storage);
  } catch (caught) {
    throw startFailure(caught);
  }
}
