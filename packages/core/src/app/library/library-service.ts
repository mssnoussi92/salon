// The LibraryService (CORE-11b; 03 §2.3, §3.4.4, §3.5 `library.index`, §4.6; LIB-01 to LIB-03,
// LIB-05, PAR-02 lite): the household's favourites, progress and watched state for the active
// provider host, over CORE-08's LibraryRepository. Main thread.
//
// - The library belongs to the provider host (`libraryKey`, LIB-05): the service follows the
//   active account's `libraryKey`, reads that host's favourites and progress once, and keeps them
//   in memory, so Home's rows and the grids' badges need no request (US-16 AC4). Another account on
//   the same host changes nothing; another host starts empty until its library is read.
// - The badge index (03 §3.5) is a Map from ItemKey to `{ fav, progress, pct }`: one lookup per
//   tile. Its store changes only when a badge does (the bar moves by a hundredth), not at every
//   position saved.
// - The rows (Continue watching, the favourites per section) leave out what the one visibility
//   rule hides (CORE-18b `isRecordVisible`, US-16 AC5): they change when a record or the household's
//   choices do. "Show adult categories" is the ContentLanguageService's switch (its one writer).
//   The channel watched last (CORE-11e) follows the same two rules: the active host's, and visible.
// - Favourites and removals apply at once in memory, then are written, one write at a time. A write
//   that fails puts the old value back, unless a newer change replaced it, and rejects with an
//   AppFailure (`save-library`, `clear-progress`).
// - Progress (the seam PLY-01b calls): applied in memory at once, stored at most once per item per
//   5 s with the latest position (03 §4.6), and at once on `flush()` (pause, Back, error, hidden;
//   the service also flushes on the page's `hidden` and `frozen`). It never throws: a refused
//   record or a failed write is logged with a code. A paced write keeps its own host, so an account
//   switch during playback still stores the old host's position there.
// - Several accounts (CORE-11c, accounts-library.ts): one of these per library. The app's follows the
//   account in use; another library's also follows what is stored there, whoever writes it
//   (`onStored`). While it writes a record itself, the memory keeps what was asked here last; what
//   is stored of that record meanwhile waits, and the last of it shows once the write has ended.
// - Logs carry codes, ops and kinds only: never a title, an image or a URL.
import {
  AppFailure,
  CATALOGUE_KINDS,
  ITEM_KINDS,
  fail,
  parseItemKey,
  progressShare,
  progressState,
  progressStateOf,
  splitItemKey,
  toAppError,
  type CatalogueKind,
  type Favourite,
  type ItemKey,
  type ItemKind,
  type LastChannel,
  type LibraryKey,
  type LibrarySnapshot,
  type OperationId,
  type Progress,
  type ProgressInput,
  type ProgressState,
} from '../../domain/index.ts';
import { derived, writable, type ReadableStore, type Unsubscribe } from '../../ports/index.ts';
import {
  cleanSnapshot,
  isFiniteNumber,
  isOneOf,
  isRecord,
  isText,
  keepBackdrop,
  keepPlace,
} from './records.ts';
import type {
  BadgeIndex,
  LibraryBadge,
  LibraryService,
  LibraryServiceDeps,
  LibraryState,
  RecordOptions,
} from './service-types.ts';

/** At most one progress write per item in this time (03 §4.6). */
export const PROGRESS_WRITE_GAP_MS = 5_000;
/** Continue watching's length (US-40 AC4, UX §4.5). */
export const CONTINUE_WATCHING_LIMIT = 20;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** No star and no marker. */
export const NO_BADGE: LibraryBadge = { fav: false, progress: 'none' };

/** One item's paced writes. */
interface Pace {
  /** `Clock.monotonic()` of the last write. */
  lastWrite: number | undefined;
  /** The latest position not stored yet. */
  pending: ProgressInput | undefined;
  /** The pacing timer, while one is armed. */
  timer: Unsubscribe | undefined;
}

/** One item's record while this service writes it. */
interface Writing<T> {
  /** Its writes that haven't ended, those waiting in the queue included. */
  count: number;
  /** What was stored last since the first of them began (`onStored`): theirs, or somebody else's. */
  stored: T | undefined;
}

type Writes<T> = Map<ItemKey, Writing<T>>;

/** The memory of the active host. */
interface Memory {
  readonly favourites: Map<ItemKey, Favourite>;
  readonly progress: Map<ItemKey, Progress>;
  readonly badges: Map<ItemKey, LibraryBadge>;
  readonly favouriteWrites: Writes<Favourite>;
  readonly progressWrites: Writes<Progress>;
}

const emptyMemory = (): Memory => ({
  favourites: new Map(),
  progress: new Map(),
  badges: new Map(),
  favouriteWrites: new Map(),
  progressWrites: new Map(),
});

export const sameItems = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

const sameBadge = (a: LibraryBadge, b: LibraryBadge): boolean =>
  a.fav === b.fav && a.progress === b.progress && a.pct === b.pct;

/** A failure as an AppFailure for `op`, keeping its code and details. */
function failure(caught: unknown, op: OperationId): AppFailure {
  return new AppFailure({ ...toAppError(caught, op), op });
}

const invalid = (op: OperationId): AppFailure =>
  fail('UNKNOWN', op, { details: 'invalid library record' });

/** True when `itemKey` names `libraryKey` and `kind` (LIB-05: host + kind + ID). */
function keyMatches(itemKey: ItemKey, libraryKey: LibraryKey, kind: string): boolean {
  const parts = splitItemKey(itemKey);
  return parts !== null && parts.libraryKey === libraryKey && parts.kind === kind;
}

/** The record's duration, or its snapshot's when it has none (as the repository stamps it). */
const durationOf = (record: Progress): number | undefined =>
  record.durationSec ?? record.snapshot.durationSec;

/** CORE-09a's state of a stored record: one answer for the badge, the rows, the cards and "Resume". */
export const stateOf = (record: Progress): ProgressState =>
  progressStateOf({ ...record, durationSec: durationOf(record) });

/** Records as they are stored now: a removed one leaves the memory, one being written here waits. */
function keepStored<T extends Favourite | Progress>(
  map: Map<ItemKey, T>,
  writes: Writes<T>,
  records: readonly T[],
): void {
  for (const record of records) {
    const writing = writes.get(record.itemKey);
    if (writing !== undefined) writing.stored = record;
    else if (record.deletedAt === undefined) map.set(record.itemKey, record);
    else map.delete(record.itemKey);
  }
}

/** The badge of one item from its records: what a tile draws (US-31 AC1). */
function badgeOf(favourite: boolean, record: Progress | undefined): LibraryBadge {
  if (record === undefined) return favourite ? { fav: true, progress: 'none' } : NO_BADGE;
  const progress = stateOf(record);
  const badge: Mutable<LibraryBadge> = { fav: favourite, progress };
  if (progress === 'inProgress') {
    const share = progressShare(record.positionSec, durationOf(record));
    if (share !== undefined) badge.pct = Math.round(share * 100) / 100;
  }
  return badge;
}

/**
 * The input as it is stored, or null when the repository would refuse it: films and episodes only
 * (US-40 AC5), the key naming the host and the kind, a title, sane numbers. An item that `ended` is
 * stored at its end, so the repository's rule stamps it watched (US-31 AC1).
 */
function storedInput(input: ProgressInput, ended: boolean): ProgressInput | null {
  if (!isRecord(input)) return null;
  const { itemKey, libraryKey, kind, positionSec, durationSec, seriesId, season, episode } = input;
  const snapshot = cleanSnapshot(input.snapshot);
  const badNumber = (v: unknown): boolean => v !== undefined && !isFiniteNumber(v);
  if (
    !isOneOf(['movie', 'episode'], kind) ||
    !isText(itemKey) ||
    !keyMatches(itemKey, libraryKey, kind) ||
    snapshot === null ||
    !isFiniteNumber(positionSec) ||
    positionSec < 0 ||
    badNumber(durationSec) ||
    (durationSec !== undefined && durationSec <= 0) ||
    badNumber(season) ||
    badNumber(episode) ||
    (seriesId !== undefined && !isText(seriesId))
  ) {
    return null;
  }
  const clean: ProgressInput = { ...input, snapshot };
  if (!ended) return clean;
  const duration = durationSec ?? snapshot.durationSec;
  if (duration !== undefined) return { ...clean, positionSec: Math.max(positionSec, duration) };
  return positionSec > 0 ? { ...clean, durationSec: positionSec } : clean;
}

/** The record the repository will store for `input` (CORE-08 `saveProgress`), stamped `now`. */
function progressRecord(input: ProgressInput, now: number): Progress {
  const { snapshot } = input;
  const record: Mutable<Progress> = {
    itemKey: input.itemKey,
    libraryKey: input.libraryKey,
    kind: input.kind,
    positionSec: input.positionSec,
    snapshot,
    watched:
      progressState(input.positionSec, input.durationSec ?? snapshot.durationSec) === 'watched',
    updatedAt: now,
  };
  if (input.durationSec !== undefined) record.durationSec = input.durationSec;
  if (input.seriesId !== undefined) record.seriesId = input.seriesId;
  if (input.season !== undefined) record.season = input.season;
  if (input.episode !== undefined) record.episode = input.episode;
  return record;
}

export function createLibraryService(deps: LibraryServiceDeps): LibraryService {
  const { active, library, languages, clock, log, lifecycle } = deps;
  const keyOf = (): LibraryKey | null => active.get()?.libraryKey ?? null;

  let memory = emptyMemory();
  const state = writable<LibraryState>({ libraryKey: null, loaded: true });
  /** Bumped at every change of a record in memory: the rows recompute. */
  const records = writable(0);
  /** Bumped when a badge changed: the grids redraw. */
  const badgeChanges = writable(0);
  /** `undefined` before the first follow, so the first one reads. */
  let followed: LibraryKey | null | undefined;
  /** Bumped at each host change: a read for an older host is dropped. */
  let generation = 0;
  let loading: Promise<void> = Promise.resolve();
  /** Progress recorded for the active host while its library was being read. */
  let early = new Map<ItemKey, Progress>();
  const paces = new Map<ItemKey, Pace>();
  /** The writes, one at a time, in call order. */
  let queue: Promise<void> = Promise.resolve();

  /** Recomputes the items' badges; tells the grids once, and only when one changed. */
  function rebadge(itemKeys: Iterable<ItemKey>): void {
    let any = false;
    for (const itemKey of itemKeys) {
      const next = badgeOf(memory.favourites.has(itemKey), memory.progress.get(itemKey));
      if (sameBadge(memory.badges.get(itemKey) ?? NO_BADGE, next)) continue;
      if (sameBadge(next, NO_BADGE)) memory.badges.delete(itemKey);
      else memory.badges.set(itemKey, next);
      any = true;
    }
    if (any) badgeChanges.update((n) => n + 1);
  }

  /** The items' records changed in memory: the rows recompute, the badges that moved redraw. */
  function changed(itemKeys: Iterable<ItemKey>): void {
    rebadge(itemKeys);
    records.update((n) => n + 1);
  }

  /** The record in memory in place of the item's earlier one, whose backdrop and place it keeps. */
  function remember(record: Progress): void {
    const { itemKey } = record;
    const before = memory.progress.get(itemKey);
    const snapshot = keepBackdrop(record.snapshot, before?.snapshot);
    memory.progress.set(itemKey, keepPlace({ ...record, snapshot }, before));
  }

  /** The record in memory, when it belongs to the active host. */
  function putProgress(record: Progress): void {
    if (record.libraryKey !== state.get().libraryKey) return;
    remember(record);
    changed([record.itemKey]);
  }

  async function load(
    store: NonNullable<typeof library>,
    libraryKey: LibraryKey,
    mine: number,
  ): Promise<void> {
    try {
      const [favourites, progress] = await Promise.all([
        store.favourites(libraryKey),
        store.progress(libraryKey),
      ]);
      if (mine !== generation) return;
      for (const favourite of favourites) memory.favourites.set(favourite.itemKey, favourite);
      for (const record of progress) memory.progress.set(record.itemKey, record);
    } catch (caught) {
      if (mine !== generation) return;
      log.warn('library: the favourites and progress could not be read', {
        code: toAppError(caught, 'load-library').code,
      });
    }
    // What was recorded meanwhile is newer than what the read found, unless the read found later.
    for (const record of early.values()) {
      const stored = memory.progress.get(record.itemKey);
      if (stored === undefined || stored.updatedAt <= record.updatedAt) remember(record);
    }
    early = new Map();
    // The stores first, so a listener of `state` reads the host's rows.
    changed([...memory.favourites.keys(), ...memory.progress.keys()]);
    state.set({ libraryKey, loaded: true });
  }

  /** The active host now; at a change, starts empty and reads its library. */
  function follow(): LibraryKey | null {
    const now = keyOf();
    if (now === followed) return now;
    followed = now;
    generation += 1;
    memory = emptyMemory();
    early = new Map();
    records.update((n) => n + 1);
    badgeChanges.update((n) => n + 1);
    const reads = now !== null && library !== undefined;
    loading = reads ? load(library, now, generation) : Promise.resolve();
    state.set({ libraryKey: now, loaded: !reads });
    return now;
  }

  const stops: Unsubscribe[] = [
    active.subscribe(() => {
      follow();
    }),
  ];
  follow();

  /** The active host, once its library is read; rejects when there is none or it changed. */
  async function host(op: OperationId): Promise<LibraryKey> {
    const libraryKey = follow();
    if (libraryKey === null) throw fail('UNKNOWN', op);
    const mine = generation;
    await loading;
    follow();
    if (generation !== mine) throw fail('UNKNOWN', op);
    return libraryKey;
  }

  /** Runs `write` after the writes before it; a failure rejects this call only. */
  function serial(write: () => Promise<void>): Promise<void> {
    const result = queue.then(write);
    queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Writes an item's record, already changed in `map`, in its turn. When its last write here ends,
   * the memory takes what was stored last meanwhile; when nothing was, a failure runs `undo`.
   */
  async function writeOwn<T extends Favourite | Progress>(
    map: Map<ItemKey, T>,
    writes: Writes<T>,
    itemKey: ItemKey,
    write: () => Promise<void>,
    undo: () => void,
  ): Promise<void> {
    const writing = writes.get(itemKey) ?? { count: 0, stored: undefined };
    writes.set(itemKey, writing);
    writing.count += 1;
    try {
      await serial(write);
    } catch (caught) {
      if (writing.stored === undefined) undo();
      throw caught;
    } finally {
      writing.count -= 1;
      if (writing.count === 0) {
        writes.delete(itemKey);
        if (writing.stored !== undefined) {
          keepStored(map, writes, [writing.stored]);
          changed([itemKey]);
        }
      }
    }
  }

  // Progress: paced writes (03 §4.6).

  function writeProgress(itemKey: ItemKey): void {
    const pace = paces.get(itemKey);
    const input = pace?.pending;
    if (pace === undefined || input === undefined) return;
    pace.pending = undefined;
    pace.lastWrite = clock.monotonic();
    if (library === undefined) return;
    serial(() => library.saveProgress(input)).catch((caught: unknown) => {
      log.warn('library: a position could not be saved', {
        code: toAppError(caught, 'save-library').code,
        kind: input.kind,
      });
    });
  }

  function schedule(input: ProgressInput): void {
    let pace = paces.get(input.itemKey);
    if (pace === undefined) {
      pace = { lastWrite: undefined, pending: undefined, timer: undefined };
      paces.set(input.itemKey, pace);
    }
    pace.pending = input;
    if (pace.timer !== undefined) return;
    const wait =
      pace.lastWrite === undefined ? 0 : pace.lastWrite + PROGRESS_WRITE_GAP_MS - clock.monotonic();
    if (wait <= 0) {
      writeProgress(input.itemKey);
      return;
    }
    const armed = pace;
    armed.timer = clock.after(wait, () => {
      armed.timer = undefined;
      writeProgress(input.itemKey);
    });
  }

  /** Drops what is waiting for `itemKey`: a removed record isn't written back. */
  function cancelPending(itemKey: ItemKey): void {
    const pace = paces.get(itemKey);
    if (pace === undefined) return;
    pace.timer?.();
    pace.timer = undefined;
    pace.pending = undefined;
  }

  function flush(): Promise<void> {
    for (const [itemKey, pace] of paces) {
      if (pace.pending === undefined) continue;
      pace.timer?.();
      pace.timer = undefined;
      writeProgress(itemKey);
    }
    return queue;
  }

  for (const event of ['hidden', 'frozen'] as const) {
    const stop = lifecycle?.on(event, () => {
      void flush();
    });
    if (stop !== undefined) stops.push(stop);
  }

  // What is stored in this host's library, once its own read is in: that read may be older.
  const stopStored = deps.onStored?.(({ libraryKey, favourites: stars, progress }) => {
    if (libraryKey !== followed) return;
    const mine = generation;
    void loading.then(() => {
      if (mine !== generation) return;
      keepStored(memory.favourites, memory.favouriteWrites, stars);
      keepStored(memory.progress, memory.progressWrites, progress);
      changed([...stars, ...progress].map(({ itemKey }) => itemKey));
    });
  });
  if (stopStored !== undefined) stops.push(stopStored);

  // The stores the screens read.

  const visible = (kind: ItemKind, record: LibrarySnapshot): boolean =>
    languages.isRecordVisible(kind, record.snapshot);

  const progress = derived(
    [records, languages.state],
    (): readonly Progress[] =>
      [...memory.progress.values()]
        .filter((record) => visible(record.kind, record))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    sameItems,
  );

  const everyRecord = derived(
    [records],
    (): readonly (Progress | Favourite)[] => [
      ...memory.progress.values(),
      ...memory.favourites.values(),
    ],
    sameItems,
  );

  const continueWatching = derived(
    [progress],
    ([all]): readonly Progress[] =>
      all.filter((record) => stateOf(record) === 'inProgress').slice(0, CONTINUE_WATCHING_LIMIT),
    sameItems,
  );

  // Up next's source (US-34): per series, the record updated last, whatever its state, so a series
  // whose last episode is watched still has a next one. Home works the next episode out from it.
  const lastEpisodes = derived(
    [progress],
    ([all]): readonly Progress[] => {
      const last = new Map<string, Progress>();
      for (const record of all) {
        const seriesId =
          record.kind === 'episode' ? (record.seriesId ?? record.snapshot.seriesId) : undefined;
        if (seriesId !== undefined && !last.has(seriesId)) last.set(seriesId, record);
      }
      return [...last.values()];
    },
    sameItems,
  );

  const favouritesOf = (kind: CatalogueKind): ReadableStore<readonly Favourite[]> =>
    derived(
      [records, languages.state],
      (): readonly Favourite[] =>
        [...memory.favourites.values()]
          .filter((favourite) => favourite.kind === kind && visible(kind, favourite))
          .sort((a, b) => a.addedAt - b.addedAt),
      sameItems,
    );
  const favourites = {} as Record<CatalogueKind, ReadableStore<readonly Favourite[]>>;
  for (const kind of CATALOGUE_KINDS) favourites[kind] = favouritesOf(kind);

  const lastChannel = derived(
    [deps.lastChannel ?? writable<LastChannel | null>(null), state, languages.state],
    // Like the rows, nothing before the host's library is read.
    ([record, { libraryKey, loaded }]) =>
      loaded && record?.libraryKey === libraryKey && visible('live', record) ? record : null,
  );

  const badges = derived([badgeChanges], (): BadgeIndex => {
    const index = memory.badges;
    return { get: (itemKey) => index.get(itemKey) ?? NO_BADGE, size: index.size };
  });

  const service: LibraryService = {
    // Read-only to callers: `set` and `update` stay here.
    state: {
      get() {
        follow();
        return state.get();
      },
      subscribe: (listener) => state.subscribe(listener),
    },

    ready() {
      follow();
      return loading;
    },

    badges,
    progress,
    records: everyRecord,
    continueWatching,
    lastEpisodes,
    favourites,
    lastChannel,

    isFavourite(itemKey) {
      follow();
      return memory.favourites.has(itemKey);
    },

    progressOf(itemKey) {
      follow();
      return memory.progress.get(itemKey);
    },

    resumeAt(itemKey) {
      const record = service.progressOf(itemKey);
      return record !== undefined && stateOf(record) === 'inProgress'
        ? record.positionSec
        : undefined;
    },

    async setFavourite(item: LibrarySnapshot, on: boolean) {
      const op: OperationId = 'save-library';
      const snapshot = isRecord(item) ? cleanSnapshot(item.snapshot) : null;
      if (
        snapshot === null ||
        !isOneOf(ITEM_KINDS, item.kind) ||
        !isText(item.itemKey) ||
        !keyMatches(item.itemKey, item.libraryKey, item.kind) ||
        typeof on !== 'boolean'
      ) {
        throw invalid(op);
      }
      const { itemKey } = item;
      const mine = item.libraryKey === follow();
      if (mine) await host(op);
      const before = mine ? memory.favourites.get(itemKey) : undefined;
      let after: Favourite | undefined;
      if (mine) {
        const now = clock.now();
        if (on) {
          // Known fields only, as the repository stores them (records.ts).
          after = {
            itemKey,
            libraryKey: item.libraryKey,
            kind: item.kind,
            snapshot: keepBackdrop(snapshot, before?.snapshot),
            addedAt: before?.addedAt ?? now,
            updatedAt: now,
          };
          memory.favourites.set(itemKey, after);
        } else {
          memory.favourites.delete(itemKey);
        }
        changed([itemKey]);
      }
      const store = library;
      if (store === undefined) return;
      const kept = memory;
      try {
        await writeOwn(
          kept.favourites,
          kept.favouriteWrites,
          itemKey,
          () => store.setFavourite({ ...item, snapshot }, on),
          () => {
            // Put the old value back, unless the host changed or a newer change replaced this one.
            if (!mine || kept !== memory || memory.favourites.get(itemKey) !== after) return;
            if (before === undefined) memory.favourites.delete(itemKey);
            else memory.favourites.set(itemKey, before);
            changed([itemKey]);
          },
        );
      } catch (caught) {
        log.warn('library: a favourite could not be saved', {
          code: toAppError(caught, op).code,
          kind: item.kind,
        });
        throw failure(caught, op);
      }
    },

    async toggleFavourite(item) {
      if (isRecord(item) && item.libraryKey === follow()) await host('save-library');
      const on = !(isRecord(item) && memory.favourites.has(item.itemKey));
      await service.setFavourite(item, on);
      return on;
    },

    recordProgress(input: ProgressInput, o: RecordOptions = {}) {
      const stored = storedInput(input, o.ended === true);
      if (stored === null) {
        log.warn('library: a position was refused', {
          kind: isRecord(input) && isText(input.kind) ? input.kind : 'unknown',
        });
        return;
      }
      const record = progressRecord(stored, clock.now());
      if (stored.libraryKey === follow()) {
        if (state.get().loaded) putProgress(record);
        else early.set(record.itemKey, record);
      }
      schedule(stored);
    },

    flush,

    async removeProgress(itemKey) {
      const op: OperationId = 'clear-progress';
      if (!isText(itemKey) || parseItemKey(itemKey) === null) throw invalid(op);
      cancelPending(itemKey);
      const mine = splitItemKey(itemKey)?.libraryKey === follow();
      if (mine) await host(op);
      const before = mine ? memory.progress.get(itemKey) : undefined;
      if (before !== undefined) {
        memory.progress.delete(itemKey);
        changed([itemKey]);
      }
      const store = library;
      if (store === undefined) return;
      const kept = memory;
      try {
        await writeOwn(
          kept.progress,
          kept.progressWrites,
          itemKey,
          () => store.removeProgress(itemKey),
          () => {
            if (before === undefined || kept !== memory || memory.progress.has(itemKey)) return;
            memory.progress.set(itemKey, before);
            changed([itemKey]);
          },
        );
      } catch (caught) {
        log.warn('library: a position could not be removed', {
          code: toAppError(caught, op).code,
        });
        throw failure(caught, op);
      }
    },

    async clearProgress() {
      const op: OperationId = 'clear-progress';
      const libraryKey = await host(op);
      for (const [itemKey, pace] of paces) {
        if (pace.pending?.libraryKey === libraryKey) cancelPending(itemKey);
      }
      const removed = [...memory.progress.values()];
      memory.progress.clear();
      changed(removed.map((record) => record.itemKey));
      const store = library;
      if (store === undefined) return;
      const kept = memory;
      try {
        await serial(() => store.clearProgress(libraryKey));
      } catch (caught) {
        if (kept === memory) {
          // What was recorded since stays; the rest comes back.
          const back = removed.filter((record) => !memory.progress.has(record.itemKey));
          for (const record of back) memory.progress.set(record.itemKey, record);
          changed(back.map((record) => record.itemKey));
        }
        log.warn('library: the watch progress could not be cleared', {
          code: toAppError(caught, op).code,
        });
        throw failure(caught, op);
      }
    },

    showAdult: derived([languages.state], ([s]) => s.showAdult),

    setShowAdult(on) {
      return languages.setShowAdult(on);
    },

    dispose() {
      for (const stop of stops) stop();
      for (const pace of paces.values()) pace.timer?.();
      paces.clear();
    },
  };
  return service;
}
