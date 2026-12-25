// The LibraryRepository over `salon-library` (CORE-08; frozen in data/api.ts; 03 §3.4.3, §4.6,
// §5.2; ADR-0007 §2, §4, §5). Main thread. Everything is keyed by LibraryKey (≈ the provider
// host), never by user name, so the library survives account replacement (LIB-05).
//
// - Timestamps are the repository's: every write stamps `updatedAt` from the Clock, and a record
//   the caller deletes (or passes with a `deletedAt`) gets `deletedAt` = the same instant, a
//   tombstone kept {@link TOMBSTONE_TTL_MS} for Later sync (ADR-0007 §5). Reads skip tombstones;
//   writing a record again brings it back. No sync methods (`changesSince`, `applyRemote`).
// - A record is stored as a fresh copy of its known fields (records.ts): no credential, user name
//   or stream URL can ride along (US-08 AC5). Its backdrop and its adult mark stay when the new copy
//   brings none (`keepKnown`): the player saves positions without them.
// - Keys are checked: an ItemKey must name the record's libraryKey and kind; progress is for films
//   and episodes only (US-40 AC5).
// - A write past the quota frees the catalogue cache once (`evictCache`) and is tried again: the
//   library is never evicted (ADR-0007 §4, 03 §6.5).
// - Every rejection is an AppFailure with the method's op: `load-library` for reads,
//   `save-library` for writes, `clear-progress` for removing progress (US-40 AC4, US-53).
// - `onStored` says each favourite and position once it is stored, whoever wrote it: a service that
//   keeps another host's library in memory follows it (CORE-11c, accounts-library.ts). After an
//   import (US-41, `runImport`) it says so for each library, whatever changed in it; the adult
//   marks that the cards add go the same way (CHORE-CARDS-20, sources/cards/adult-marks.ts).
import type { LibraryRepository } from '../../data/index.ts';
import {
  AppFailure,
  CATALOGUE_KINDS,
  fail,
  parseItemKey,
  parseLibraryKey,
  progressState,
  progressStateOf,
  splitItemKey,
  toAppError,
  type CategoryPref,
  type Favourite,
  type ItemKey,
  type ItemPrefs,
  type LibraryKey,
  type OperationId,
  type Progress,
  type ProgressInput,
  type SourcePrefs,
  type Tombstoned,
} from '../../domain/index.ts';
import type { Clock, Db, DbKey, DbTx, Logger, Unsubscribe } from '../../ports/index.ts';
import { LIBRARY_INDEXES, LIBRARY_STORES } from './library-db.ts';
import {
  cleanLanguages,
  cleanSnapshot,
  cleanSort,
  cleanTrack,
  isFiniteNumber,
  isOneOf,
  isText,
  keepKnown,
  keepPlace,
} from './records.ts';

/** How long a tombstone is kept (ADR-0007 §5, 03 §4.6): 90 days. */
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

const S = LIBRARY_STORES;
const I = LIBRARY_INDEXES;
/** Sorts after every string and number: the upper end of "every key that starts with …". */
const AFTER_ALL: DbKey = [];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Stamped<T extends Tombstoned> = Omit<T, 'updatedAt' | 'deletedAt'>;

export interface LibraryRepositoryDeps {
  /** `salon-library`, opened by `openLibraryDb`. */
  readonly db: Db;
  /** `now()` stamps `updatedAt`, `deletedAt` and `addedAt`. */
  readonly clock: Clock;
  readonly log: Logger;
  /**
   * Frees room in `salon-cache` (the data runtime's catalogue `clear`). Called once when a library
   * write hits the quota; the write is then tried once more. Without it the write rejects.
   */
  readonly evictCache?: () => Promise<void>;
}

/** Records of one library as they are stored now: a removed one has its `deletedAt`. */
export interface StoredRecords {
  readonly libraryKey: LibraryKey;
  readonly favourites: readonly Favourite[];
  readonly progress: readonly Progress[];
  /** An import stored them (US-41), and maybe choices of this library with them: read those again. */
  readonly imported?: boolean;
}

/** What one import changed in one library; no record when only its choices changed. */
export type ImportedRecords = Omit<StoredRecords, 'imported'>;

/**
 * The frozen LibraryRepository, what it stores as it stores it, and the tombstone clean-up the root
 * runs once at start.
 */
export interface LibraryStore extends LibraryRepository {
  /**
   * Called after each write of a favourite or a position that changed something, before the write's
   * promise resolves, in the order they were stored. Never for the clean-up of old tombstones.
   */
  onStored(listener: (stored: StoredRecords) => void): Unsubscribe;
  /**
   * The one transaction of an import (US-41): any store, all or nothing, op `import`. `fn` awaits
   * DbTx calls only, and starts from zero each time: past the quota it runs once more. What it
   * says it stored is told to `onStored` as `imported`, then its result is given back. By then
   * all is stored, so a listener that throws is logged, and changes nothing for the others or for
   * the result: a rejection always means that nothing was stored.
   */
  runImport<R>(
    fn: (t: DbTx) => Promise<{ readonly result: R; readonly stored: readonly ImportedRecords[] }>,
  ): Promise<R>;
  /** Deletes the tombstones older than {@link TOMBSTONE_TTL_MS}; resolves with how many. */
  pruneTombstones(): Promise<number>;
}

const isLive = (record: Tombstoned): boolean => record.deletedAt === undefined;

/** Continue watching lists these (US-40 AC2, AC4): the domain's rule (CORE-09a), the flag first. */
const isInProgress = (p: Progress): boolean => progressStateOf(p) === 'inProgress';

/** Every key whose first parts are `prefix`. */
const startingWith = (...prefix: DbKey[]) => ({ lower: prefix, upper: [...prefix, AFTER_ALL] });

/** A failure as an AppFailure for `op`, keeping its code and details. */
function failure(caught: unknown, op: OperationId): AppFailure {
  return new AppFailure({ ...toAppError(caught, op), op });
}

const invalid = (op: OperationId): AppFailure =>
  fail('UNKNOWN', op, { details: 'invalid library record' });

/** The record with the repository's timestamps: deleted now when `deleted`, live otherwise. */
function stamp<T extends Tombstoned>(record: Stamped<T>, now: number, deleted: boolean): T {
  // The cast adds back exactly the two fields Stamped<T> took out.
  return (
    deleted ? { ...record, updatedAt: now, deletedAt: now } : { ...record, updatedAt: now }
  ) as T;
}

/** The record as a tombstone deleted now. */
function tombstone<T extends Tombstoned>(record: T, now: number): T {
  return { ...record, updatedAt: now, deletedAt: now };
}

export function createLibraryRepository(deps: LibraryRepositoryDeps): LibraryStore {
  const { db, clock, log, evictCache } = deps;
  let listeners: readonly ((stored: StoredRecords) => void)[] = [];

  function tell(
    libraryKey: LibraryKey,
    { favourites = [], progress = [] }: Partial<Omit<StoredRecords, 'libraryKey'>>,
  ): void {
    if (favourites.length + progress.length === 0) return;
    for (const listener of listeners) listener({ libraryKey, favourites, progress });
  }

  async function read<R>(stores: readonly string[], fn: (t: DbTx) => Promise<R>): Promise<R> {
    try {
      return await db.tx(stores, 'readonly', fn);
    } catch (caught) {
      throw failure(caught, 'load-library');
    }
  }

  async function write<R>(
    op: OperationId,
    stores: readonly string[],
    fn: (t: DbTx) => Promise<R>,
  ): Promise<R> {
    try {
      return await db.tx(stores, 'readwrite', fn);
    } catch (caught) {
      if (toAppError(caught, op).code !== 'STORAGE_FULL' || evictCache === undefined) {
        throw failure(caught, op);
      }
    }
    log.warn('salon-library full: freeing the catalogue cache', { op, stores: stores.join(',') });
    try {
      await evictCache();
    } catch (caught) {
      log.warn('salon-library: freeing the cache failed', { code: toAppError(caught, op).code });
      throw fail('STORAGE_FULL', op);
    }
    try {
      return await db.tx(stores, 'readwrite', fn);
    } catch (caught) {
      throw failure(caught, op);
    }
  }

  /** Throws unless the ItemKey names this `libraryKey` and `kind` (LIB-05: host + kind + ID). */
  function checkItemKey(
    op: OperationId,
    itemKey: ItemKey,
    libraryKey: LibraryKey,
    kind: string,
  ): void {
    const parts = splitItemKey(itemKey);
    if (parts === null || parts.libraryKey !== libraryKey || parts.kind !== kind) {
      throw invalid(op);
    }
  }

  const repository: LibraryStore = {
    favourites(libraryKey, kind) {
      const range = kind === undefined ? startingWith(libraryKey) : startingWith(libraryKey, kind);
      return read([S.favourites], async (t) => {
        const rows = await t.query<Favourite>(S.favourites, { index: I.byLibKindAdded, range });
        // Across kinds the index groups by kind: the order they were added in (US-25 AC2).
        return rows.filter(isLive).sort((a, b) => a.addedAt - b.addedAt);
      });
    },

    async setFavourite(item, on) {
      const op: OperationId = 'save-library';
      checkItemKey(op, item.itemKey, item.libraryKey, item.kind);
      const snapshot = cleanSnapshot(item.snapshot);
      if (snapshot === null) throw invalid(op);
      const dropped = (picture: 'image' | 'backdrop'): boolean =>
        snapshot[picture] === undefined && isText(item.snapshot[picture]);
      if (dropped('image') || dropped('backdrop')) {
        log.warn('salon-library: an image URL that looked like it held credentials was dropped', {
          kind: item.kind,
        });
      }
      const favourites = await write(op, [S.favourites], async (t): Promise<Favourite[]> => {
        const existing = await t.get<Favourite>(S.favourites, item.itemKey);
        const now = clock.now();
        if (!on) {
          if (existing === undefined || !isLive(existing)) return [];
          const removed = tombstone(existing, now);
          await t.put(S.favourites, removed);
          return [removed];
        }
        // Added again after a removal: it goes to the end (US-25 AC2).
        const before = existing !== undefined && isLive(existing) ? existing : undefined;
        const record: Stamped<Favourite> = {
          itemKey: item.itemKey,
          libraryKey: item.libraryKey,
          kind: item.kind,
          snapshot: keepKnown(snapshot, before?.snapshot),
          addedAt: before?.addedAt ?? now,
        };
        const added = stamp<Favourite>(record, now, false);
        await t.put(S.favourites, added);
        return [added];
      });
      tell(item.libraryKey, { favourites });
    },

    async progress(libraryKey, o = {}) {
      const { inProgressOnly = false, limit } = o;
      if (limit !== undefined && !(limit >= 1)) return [];
      return read([S.progress], async (t) => {
        const rows = await t.query<Progress>(S.progress, {
          index: I.byLibUpdated,
          range: startingWith(libraryKey),
          reverse: true,
        });
        const kept = rows.filter((p) => isLive(p) && (!inProgressOnly || isInProgress(p)));
        return limit === undefined ? kept : kept.slice(0, Math.floor(limit));
      });
    },

    async saveProgress(input: ProgressInput) {
      const op: OperationId = 'save-library';
      const { itemKey, libraryKey, kind, positionSec, durationSec, seriesId, season, episode } =
        input;
      // Live never creates progress (US-40 AC5).
      if (!isOneOf(['movie', 'episode'], kind)) throw invalid(op);
      checkItemKey(op, itemKey, libraryKey, kind);
      const snapshot = cleanSnapshot(input.snapshot);
      const badNumber = (v: unknown): boolean => v !== undefined && !isFiniteNumber(v);
      if (
        snapshot === null ||
        !isFiniteNumber(positionSec) ||
        positionSec < 0 ||
        badNumber(durationSec) ||
        (durationSec !== undefined && durationSec <= 0) ||
        badNumber(season) ||
        badNumber(episode) ||
        (seriesId !== undefined && !isText(seriesId))
      ) {
        throw invalid(op);
      }
      const record: Mutable<Stamped<Progress>> = {
        itemKey,
        libraryKey,
        kind,
        positionSec,
        snapshot,
        // LIB-02: 95 % or more of the duration, the snapshot's when the input has none (CORE-09a).
        watched: progressState(positionSec, durationSec ?? snapshot.durationSec) === 'watched',
      };
      if (durationSec !== undefined) record.durationSec = durationSec;
      if (seriesId !== undefined) record.seriesId = seriesId;
      if (season !== undefined) record.season = season;
      if (episode !== undefined) record.episode = episode;
      const progress = await write(op, [S.progress], async (t) => {
        const existing = await t.get<Progress>(S.progress, itemKey);
        const before = existing !== undefined && isLive(existing) ? existing : undefined;
        const kept = keepPlace(
          { ...record, snapshot: keepKnown(snapshot, before?.snapshot) },
          before,
        );
        const saved = stamp<Progress>(kept, clock.now(), false);
        await t.put(S.progress, saved);
        return [saved];
      });
      tell(libraryKey, { progress });
    },

    async removeProgress(itemKey) {
      const op: OperationId = 'clear-progress';
      if (parseItemKey(itemKey) === null) throw invalid(op);
      const removed = await write(op, [S.progress], async (t) => {
        const existing = await t.get<Progress>(S.progress, itemKey);
        if (existing === undefined || !isLive(existing)) return null;
        const gone = tombstone(existing, clock.now());
        await t.put(S.progress, gone);
        return gone;
      });
      if (removed !== null) tell(removed.libraryKey, { progress: [removed] });
    },

    async clearProgress(libraryKey) {
      const op: OperationId = 'clear-progress';
      if (parseLibraryKey(libraryKey) === null) throw invalid(op);
      const progress = await write(op, [S.progress], async (t) => {
        const rows = await t.query<Progress>(S.progress, {
          index: I.byLibUpdated,
          range: startingWith(libraryKey),
        });
        const now = clock.now();
        const removed = rows.filter(isLive).map((row) => tombstone(row, now));
        for (const row of removed) await t.put(S.progress, row);
        return removed;
      });
      tell(libraryKey, { progress });
    },

    itemPrefs(itemKey) {
      return read([S.itemPrefs], async (t) => {
        const found = await t.get<ItemPrefs>(S.itemPrefs, itemKey);
        return found !== undefined && isLive(found) ? found : undefined;
      });
    },

    async setItemPrefs(prefs) {
      const op: OperationId = 'save-library';
      if (parseItemKey(prefs.itemKey) === null) throw invalid(op);
      const record: Mutable<Stamped<ItemPrefs>> = { itemKey: prefs.itemKey };
      if (prefs.audioTrack !== undefined) {
        const audio = cleanTrack(prefs.audioTrack);
        if (audio === null) throw invalid(op);
        record.audioTrack = audio;
      }
      if (prefs.textTrack !== undefined) {
        // null = the user turned subtitles off (US-44 AC1).
        const text = prefs.textTrack === null ? null : cleanTrack(prefs.textTrack);
        if (text === null && prefs.textTrack !== null) throw invalid(op);
        record.textTrack = text;
      }
      await write(op, [S.itemPrefs], (t) =>
        t.put(S.itemPrefs, stamp<ItemPrefs>(record, clock.now(), prefs.deletedAt !== undefined)),
      );
    },

    categoryPrefs(libraryKey, kind) {
      return read([S.categoryPrefs], async (t) => {
        const rows = await t.query<CategoryPref>(S.categoryPrefs, {
          range: startingWith(libraryKey, kind),
        });
        return rows.filter(isLive);
      });
    },

    async setCategoryPref(pref) {
      const op: OperationId = 'save-library';
      const { libraryKey, kind, categoryId, visibility, nameSnapshot, reason } = pref;
      if (
        parseLibraryKey(libraryKey) === null ||
        !isOneOf(CATALOGUE_KINDS, kind) ||
        !isText(categoryId) ||
        categoryId === '' ||
        !isOneOf(['show', 'hide'], visibility) ||
        !isText(nameSnapshot) ||
        reason !== 'user'
      ) {
        throw invalid(op);
      }
      const record: Stamped<CategoryPref> = {
        libraryKey,
        kind,
        categoryId,
        visibility,
        nameSnapshot,
        reason,
      };
      await write(op, [S.categoryPrefs], (t) =>
        t.put(
          S.categoryPrefs,
          stamp<CategoryPref>(record, clock.now(), pref.deletedAt !== undefined),
        ),
      );
    },

    sourcePrefs(libraryKey) {
      return read([S.sourcePrefs], async (t) => {
        const found = await t.get<SourcePrefs>(S.sourcePrefs, libraryKey);
        return found !== undefined && isLive(found) ? found : undefined;
      });
    },

    async setSourcePrefs(prefs) {
      const op: OperationId = 'save-library';
      const sort = cleanSort(prefs.sort);
      if (
        parseLibraryKey(prefs.libraryKey) === null ||
        sort === null ||
        typeof prefs.showAdult !== 'boolean'
      ) {
        throw invalid(op);
      }
      const record: Mutable<Stamped<SourcePrefs>> = {
        libraryKey: prefs.libraryKey,
        sort,
        showAdult: prefs.showAdult,
      };
      // Absent = the first-run language step isn't done on this host (ADR-0019 §4).
      if (prefs.contentLanguages !== undefined) {
        const languages = cleanLanguages(prefs.contentLanguages);
        if (languages === null) throw invalid(op);
        record.contentLanguages = languages;
      }
      await write(op, [S.sourcePrefs], (t) =>
        t.put(
          S.sourcePrefs,
          stamp<SourcePrefs>(record, clock.now(), prefs.deletedAt !== undefined),
        ),
      );
    },

    onStored(listener) {
      const entry = (stored: StoredRecords): void => listener(stored);
      listeners = [...listeners, entry];
      return () => {
        listeners = listeners.filter((one) => one !== entry);
      };
    },

    async runImport(fn) {
      const { result, stored } = await write('import', Object.values(S), fn);
      for (const records of stored) {
        for (const listener of listeners) {
          try {
            listener({ ...records, imported: true });
          } catch (caught) {
            log.warn('salon-library: a listener failed after an import', {
              code: toAppError(caught, 'import').code,
            });
          }
        }
      }
      return result;
    },

    pruneTombstones() {
      const stores = [S.favourites, S.progress, S.categoryPrefs, S.sourcePrefs, S.itemPrefs];
      return write('save-library', stores, async (t) => {
        const cutoff = clock.now() - TOMBSTONE_TTL_MS;
        const old = (record: Tombstoned): boolean =>
          record.deletedAt !== undefined && record.deletedAt <= cutoff;
        let pruned = 0;
        const prune = async <T extends Tombstoned>(
          store: string,
          rows: readonly T[],
          keyOf: (row: T) => DbKey,
        ): Promise<void> => {
          for (const row of rows.filter(old)) {
            await t.delete(store, keyOf(row));
            pruned += 1;
          }
        };
        // A tombstone's updatedAt is its deletedAt, so the old ones sit at the start of by_updated.
        const updatedBefore = { index: I.byUpdated, range: { upper: cutoff } };
        await prune(
          S.favourites,
          await t.query<Favourite>(S.favourites, updatedBefore),
          (f) => f.itemKey,
        );
        await prune(
          S.progress,
          await t.query<Progress>(S.progress, updatedBefore),
          (p) => p.itemKey,
        );
        await prune(S.categoryPrefs, await t.query<CategoryPref>(S.categoryPrefs), (c) => [
          c.libraryKey,
          c.kind,
          c.categoryId,
        ]);
        await prune(S.sourcePrefs, await t.query<SourcePrefs>(S.sourcePrefs), (s) => s.libraryKey);
        await prune(S.itemPrefs, await t.query<ItemPrefs>(S.itemPrefs), (i) => i.itemKey);
        if (pruned > 0) log.info('salon-library: old tombstones pruned', { count: pruned });
        return pruned;
      });
    },
  };
  return repository;
}
