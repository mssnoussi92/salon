// The `salon-library` database (CORE-08; ADR-0007 §1, §5; 03 §5.3, §5.7): durable, versioned,
// migrated, never evicted. Main thread, over the frozen Db port (the idb adapter is CORE-07a).
//
// Migrations: `LIBRARY_MIGRATIONS[n]` brings the database from version n to n + 1 (`steps[0]`
// builds version 1), run in order by `upgradeInSteps` inside the version-change transaction, all
// or nothing. A step awaits only DbTx calls (ports/storage.ts) and never deletes library data
// (03 §5.7); each new step is tested against a fixture database of the version before it
// (`library.test-support.ts` builds the v1 one). Never lower the version in a release: an older
// build can't open a newer database (CORE-07a §11).
//
// CORE-07a §11: an upgrade that outlived its transaction would leave the database at the new
// version with part of its schema. The cache rebuilds itself then; the library can't, because that
// would delete the household's data, so `openLibraryDb` checks every store and index and refuses a
// damaged database without touching it.
import { upgradeInSteps, type UpgradeStep } from '../../data/index.ts';
import { AppFailure, toAppError } from '../../domain/index.ts';
import type { Clock, Db, DbName, Logger, StorageFactory, UpgradeFn } from '../../ports/index.ts';
import { retryAfterStorageAbort } from './storage-abort.ts';

/** Bump it with a new step in {@link LIBRARY_MIGRATIONS}. */
export const SALON_LIBRARY_VERSION = 1;

export const LIBRARY_STORES = {
  /** `{ key, value }`: `schemaVersion`, `installId`, `deviceId`, `createdAt`. */
  meta: 'meta',
  /** `Account` records (CORE-11a), no secrets. */
  accounts: 'accounts',
  /** The web SecretStore's records: account scope, never a library record (US-08 AC5). */
  secrets: 'secrets',
  favourites: 'favourites',
  progress: 'progress',
  categoryPrefs: 'categoryPrefs',
  sourcePrefs: 'sourcePrefs',
  itemPrefs: 'itemPrefs',
  /** Device settings `{ key, value, updatedAt }` (SettingsService). */
  settings: 'settings',
  /** Learned format failures (`CapabilityMemo`, US-28 AC3). */
  capabilityMemo: 'capabilityMemo',
} as const;

/** The index names; IndexedDB scopes an index name to its store. */
export const LIBRARY_INDEXES = {
  /** accounts: `order`. */
  byOrder: 'by_order',
  /** favourites: [libraryKey, kind, addedAt], the order they were added in (US-25 AC2). */
  byLibKindAdded: 'by_lib_kind_added',
  /** progress: [libraryKey, updatedAt], Continue watching newest first (03 §4.6). */
  byLibUpdated: 'by_lib_updated',
  /** progress: [libraryKey, seriesId], Up next; a film has no `seriesId`, so it isn't indexed. */
  bySeries: 'by_series',
  /** favourites, progress: `updatedAt`, for pruning tombstones (and Later sync). */
  byUpdated: 'by_updated',
  /** categoryPrefs: `libraryKey`. */
  byLib: 'by_lib',
} as const;

const S = LIBRARY_STORES;
const I = LIBRARY_INDEXES;

/** Version 1 (03 §5.3). `capabilityMemo` is keyed as the frozen `CapabilityMemo` says, engine included. */
const createVersion1: UpgradeStep = (tx) => {
  tx.createStore(S.meta, { keyPath: 'key' });
  tx.createStore(S.accounts, { keyPath: 'id' });
  tx.createIndex(S.accounts, I.byOrder, { keyPath: 'order' });
  tx.createStore(S.secrets, { keyPath: 'accountId' });
  tx.createStore(S.favourites, { keyPath: 'itemKey' });
  tx.createIndex(S.favourites, I.byLibKindAdded, { keyPath: ['libraryKey', 'kind', 'addedAt'] });
  tx.createIndex(S.favourites, I.byUpdated, { keyPath: 'updatedAt' });
  tx.createStore(S.progress, { keyPath: 'itemKey' });
  tx.createIndex(S.progress, I.byLibUpdated, { keyPath: ['libraryKey', 'updatedAt'] });
  tx.createIndex(S.progress, I.bySeries, { keyPath: ['libraryKey', 'seriesId'] });
  tx.createIndex(S.progress, I.byUpdated, { keyPath: 'updatedAt' });
  tx.createStore(S.categoryPrefs, { keyPath: ['libraryKey', 'kind', 'categoryId'] });
  tx.createIndex(S.categoryPrefs, I.byLib, { keyPath: 'libraryKey' });
  tx.createStore(S.sourcePrefs, { keyPath: 'libraryKey' });
  tx.createStore(S.itemPrefs, { keyPath: 'itemKey' });
  tx.createStore(S.settings, { keyPath: 'key' });
  tx.createStore(S.capabilityMemo, {
    keyPath: ['profileId', 'container', 'video', 'audio', 'engine'],
  });
  return Promise.resolve();
};

/** `LIBRARY_MIGRATIONS[n]`: version n → n + 1. Append only; never edit a released step. */
export const LIBRARY_MIGRATIONS: readonly UpgradeStep[] = [createVersion1];

/** The ordered migrations, then `meta.schemaVersion` (03 §5.3), in the same transaction. */
export const upgradeSalonLibrary: UpgradeFn = async (tx, oldVersion, newVersion) => {
  await upgradeInSteps(LIBRARY_MIGRATIONS)(tx, oldVersion, newVersion);
  await tx.put(S.meta, { key: 'schemaVersion', value: newVersion });
};

/** Rejects when a store or an index of the current version is missing. */
async function checkSchema(db: Db): Promise<void> {
  // Built here, not at module level, so a bundle that never opens the library drops it all.
  const indexes: readonly (readonly [store: string, index: string])[] = [
    [S.accounts, I.byOrder],
    [S.favourites, I.byLibKindAdded],
    [S.favourites, I.byUpdated],
    [S.progress, I.byLibUpdated],
    [S.progress, I.bySeries],
    [S.progress, I.byUpdated],
    [S.categoryPrefs, I.byLib],
  ];
  await db.tx(Object.values(S), 'readonly', async (t) => {
    for (const [store, index] of indexes) await t.query(store, { index, limit: 1 });
  });
}

/** A failure as an AppFailure for op `start`, keeping its code and details. */
function startFailure(caught: unknown): AppFailure {
  return new AppFailure({ ...toAppError(caught, 'start'), op: 'start' });
}

export interface OpenLibraryDeps {
  /** The main thread's StorageFactory (the web: CORE-07a's `createIdbStorage`). */
  readonly storage: StorageFactory;
  /** Times the pause before an open the browser aborted is tried again. */
  readonly clock: Clock;
  readonly log: Logger;
}

const NAME: DbName = 'salon-library';

/**
 * Opens `salon-library` at the current version, migrating it if it is older. An open the browser
 * aborted (it cleared the origin's data meanwhile) is tried once more. A database that is newer
 * (a rollback), blocked, or lacks a store or an index is refused, and nothing in it is deleted.
 * Rejects with an AppFailure, op `start`.
 */
export async function openLibraryDb(deps: OpenLibraryDeps): Promise<Db> {
  const { storage, clock, log } = deps;
  let db: Db;
  try {
    db = await retryAfterStorageAbort(
      clock,
      () => storage.open(NAME, SALON_LIBRARY_VERSION, upgradeSalonLibrary),
      log,
    );
  } catch (caught) {
    const failure = startFailure(caught);
    log.error('salon-library: open failed', {
      code: failure.error.code,
      details: failure.error.details,
    });
    throw failure;
  }
  try {
    await checkSchema(db);
  } catch (caught) {
    db.close();
    const failure = startFailure(caught);
    log.error('salon-library: schema incomplete, left as it is', {
      code: failure.error.code,
      details: failure.error.details,
    });
    throw failure;
  }
  return db;
}
