// The household's library across the accounts (CORE-11c; ADR-0020 §10, §9.7; OD-15 item 1; PRD US-69
// AC3): what Home shows under "All accounts" (US-69b), with each record's account, and any one
// library for the screens of another account's item. Main thread, framework-free. No UI.
//
// - Together (AccountsView: the view `all`, two or more accounts taking part), Continue watching, Up
//   next's records and the favourite films and series come from every taking-part account's library:
//   one read per library, whatever its number of accounts. Otherwise they are the LibraryService's
//   of the account in use, and nothing more is read.
// - Merged by §10.2: what was watched, newest first, Continue watching at most 20 in all; the
//   favourites by the date they were added. Two libraries' records of one film stay two. Favourite
//   channels are rows with several sources: GroupedLive.favourites (CORE-19d2).
// - One LibraryService per library, so the order, the limits, the visibility rule (each library
//   under its own choices, §10.3), the badges and the undo of a failed write are CORE-11b's for
//   every host. The app's serves the library of the account in use; another library's is made here
//   the first time someone asks (§10.5), and kept: an account that goes out and comes back, or a
//   switch, reads nothing again.
// - One writer: a star or a removal here goes through the app's LibraryService, which writes to the
//   record's own library, as today. What it stores for another library by itself (the positions of a
//   film of another account) and what GroupedLive stores there (a channel's star) reach the ones
//   kept here through the repository's `onStored`.
// - The account a record opens or plays from is AccountsView's rule (`playsFrom`, §10.4). A library
//   with no taking-part account gives no card.
// - Library reads only: no catalogue request (US-16 AC4). Logs are the LibraryService's: codes only.
import {
  splitItemKey,
  type Account,
  type AccountId,
  type CatalogueKind,
  type Favourite,
  type ItemKey,
  type LibraryKey,
  type Progress,
} from '../../domain/index.ts';
import {
  derived,
  writable,
  type Clock,
  type Logger,
  type ReadableStore,
  type Unsubscribe,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { choicesOf } from '../sources/library-languages.ts';
import type { AccountsView, LibraryLanguages } from '../sources/types.ts';
import type { LibraryStore, StoredRecords } from './library-repository.ts';
import {
  CONTINUE_WATCHING_LIMIT,
  NO_BADGE,
  createLibraryService,
  sameItems,
} from './library-service.ts';
import type { BadgeIndex, LibraryService, LibraryServiceDeps } from './service-types.ts';

/** A library record and the account its card opens or plays from (ADR-0020 §10.4). */
export type OnAccount<T extends Favourite | Progress> = T & { readonly accountId: AccountId };

/**
 * One library, whole: its rows, badges, favourites and resume points, and the writes to it. Not the
 * positions: the player's and Settings' "Clear watch progress" stay the app's LibraryService's. A
 * channel's star in grouped Live TV is GroupedLive's. Who ends it is {@link AccountsLibrary}.
 */
export type OneLibrary = Omit<
  LibraryService,
  'recordProgress' | 'flush' | 'clearProgress' | 'dispose'
>;

/**
 * The library across the accounts (ADR-0020 §10). Its rows, `badges`, `progressOf` and `state` have
 * the LibraryService's names and shapes, so what draws one account's Home draws every account's.
 * The first use of a row, of `badges`, of `state` or of `ready` starts reading the libraries shown;
 * from then on one that joins (an account added, or back) is read at once.
 */
export interface AccountsLibrary {
  /** Loaded once every library shown is read, another one's choices included. */
  readonly state: ReadableStore<{ readonly loaded: boolean }>;
  /** Resolves once `state` is loaded; never rejects: a library that can't be read gives nothing. */
  ready(): Promise<void>;
  /** Films and episodes in progress of every library shown, newest first, at most 20 in all. */
  readonly continueWatching: ReadableStore<readonly OnAccount<Progress>[]>;
  /** Up next's records (US-34): per series of each library, the episode updated last, newest first. */
  readonly lastEpisodes: ReadableStore<readonly OnAccount<Progress>[]>;
  /** Favourite films and series of every library shown, in the order they were added, not merged. */
  readonly favourites: Readonly<
    Record<Exclude<CatalogueKind, 'live'>, ReadableStore<readonly OnAccount<Favourite>[]>>
  >;
  /** The badges of the items shown, each from its own library's index; new only when one changed. */
  readonly badges: ReadableStore<BadgeIndex>;
  /** The item's record in its own library, one of those read. */
  progressOf(itemKey: ItemKey): Progress | undefined;
  /**
   * One library, whatever the view: the grids and pages of another account's items (ADR-0020 §11.3,
   * §12). The app's own service while the account in use is on it, else the one kept here, read at
   * the first call. Ask again at each use: at a switch the app's moves to another library.
   */
  of(libraryKey: LibraryKey): OneLibrary;
  /** Ends the services kept here (the root's stop, before the app's LibraryService). */
  dispose(): void;
}

export interface AccountsLibraryDeps {
  /** The app's: the library of the account in use, and the one writer. */
  readonly library: OneLibrary;
  /** salon-library's records (CORE-08): the reads of the others, and what is stored in them. */
  readonly records: Pick<LibraryStore, 'favourites' | 'progress' | 'onStored'>;
  /** Each library's choices (CORE-19d). */
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  /** Who takes part, whether they show together, and the account a record plays from (CORE-19e). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart' | 'playsFrom'>;
  /** SessionService.accounts: when an account's server may have changed (a replace). */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The saved account records: each account's LibraryKey. */
  readonly account: (id: AccountId) => Account | undefined;
  readonly clock: Clock;
  readonly log: Logger;
}

/** A library shown, and the account its records open or play from. */
interface Shown {
  readonly libraryKey: LibraryKey;
  readonly accountId: AccountId;
}

const sameShown = (a: readonly Shown[], b: readonly Shown[]): boolean =>
  a.length === b.length &&
  a.every((one, i) => one.libraryKey === b[i]?.libraryKey && one.accountId === b[i]?.accountId);

const newest = (a: Progress, b: Progress): number => b.updatedAt - a.updatedAt;
const byAdded = (a: Favourite, b: Favourite): number => a.addedAt - b.addedAt;

export function createAccountsLibrary(deps: AccountsLibraryDeps): AccountsLibrary {
  const { library, records, languages, view, accounts, clock, log } = deps;
  /** The services of the other libraries. */
  const own = new Map<LibraryKey, LibraryService>();
  const stops: Unsubscribe[] = [];
  /** Counts what changed in them: their rows and readiness, then their badges. */
  const rowMoves = writable(0);
  const badgeMoves = writable(0);
  const moved = (): void => rowMoves.update((n) => n + 1);

  /** The libraries shown, in taking-part order; the account in use's alone when not together. */
  const shown = derived(
    [view.together, view.takingPart, accounts, library.state],
    ([together, takingPart, , { libraryKey }]): readonly Shown[] => {
      const keys = together ? takingPart.map((id) => deps.account(id)?.libraryKey) : [libraryKey];
      const found: Shown[] = [];
      for (const key of new Set(keys)) {
        if (key === undefined || key === null) continue;
        const accountId = view.playsFrom(key);
        if (accountId !== null) found.push({ libraryKey: key, accountId });
      }
      return found;
    },
    sameShown,
  );

  /**
   * The repository as the service of another library uses it: it reads its records, writes through
   * the app's service, and hears what others store. Not its own write: it knows that one, and may
   * have changed the item again since. It makes one write at a time, of a favourite or of a
   * position: the item's other record, stored meanwhile, is still somebody else's.
   */
  function storeOf(): Pick<LibraryServiceDeps, 'library' | 'onStored'> {
    type Kind = 'favourite' | 'position';
    let writing: { readonly kind: Kind; readonly itemKey: ItemKey } | null = null;
    const write = async (kind: Kind, itemKey: ItemKey, run: () => Promise<void>): Promise<void> => {
      writing = { kind, itemKey };
      try {
        await run();
      } finally {
        writing = null;
      }
    };
    const byOthers =
      (kind: Kind) =>
      ({ itemKey }: Favourite | Progress): boolean =>
        writing?.kind !== kind || writing.itemKey !== itemKey;
    return {
      library: {
        favourites: (key) => records.favourites(key),
        progress: (key) => records.progress(key),
        setFavourite: (item, on) =>
          write('favourite', item.itemKey, () => library.setFavourite(item, on)),
        removeProgress: (itemKey) =>
          write('position', itemKey, () => library.removeProgress(itemKey)),
        // Not part of OneLibrary: the app's own service saves and clears positions.
        saveProgress: () => Promise.resolve(),
        clearProgress: () => Promise.resolve(),
      },
      onStored: (listener) =>
        records.onStored((stored: StoredRecords) => {
          listener({
            libraryKey: stored.libraryKey,
            favourites: stored.favourites.filter(byOthers('favourite')),
            progress: stored.progress.filter(byOthers('position')),
          });
        }),
    };
  }

  function make(libraryKey: LibraryKey): LibraryService {
    const service = createLibraryService({
      ...storeOf(),
      active: writable({ libraryKey }),
      languages: choicesOf(languages, libraryKey),
      clock,
      log,
    });
    own.set(libraryKey, service);
    const { state, continueWatching, lastEpisodes, favourites } = service;
    const rows: readonly ReadableStore<unknown>[] = [
      state,
      continueWatching,
      lastEpisodes,
      favourites.movie,
      favourites.series,
    ];
    stops.push(
      ...rows.map((store) => store.subscribe(moved)),
      service.badges.subscribe(() => badgeMoves.update((n) => n + 1)),
    );
    return service;
  }

  /** The library's service, when it has one. */
  const heldOf = (libraryKey: LibraryKey): OneLibrary | undefined =>
    library.state.get().libraryKey === libraryKey ? library : own.get(libraryKey);

  const of = (libraryKey: LibraryKey): OneLibrary => heldOf(libraryKey) ?? make(libraryKey);

  /** The library can show: its records are read, and another one's choices, or it would show all. */
  function isRead(libraryKey: LibraryKey): boolean {
    const one = heldOf(libraryKey);
    if (one === undefined || !one.state.get().loaded) return false;
    return one === library || languages.of(libraryKey).state.get().loaded;
  }

  /** Reads the library if it isn't; resolves once it can show. */
  async function read(libraryKey: LibraryKey): Promise<void> {
    const one = of(libraryKey);
    if (isRead(libraryKey)) return;
    await Promise.all([
      one.ready(),
      ...(one === library ? [] : [languages.of(libraryKey).ready()]),
    ]);
    moved();
  }

  // Nothing is read for a screen that asks for nothing; then what is shown is kept read, an account
  // that joins and the library the app's service has just left (a switch) included.
  let asked = false;
  const keepRead = (): void => {
    if (asked) for (const { libraryKey } of shown.get()) void read(libraryKey);
  };
  const ask = (): void => {
    if (asked) return;
    asked = true;
    keepRead();
  };
  stops.push(shown.subscribe(keepRead), library.state.subscribe(keepRead));

  /** `store`, whose first use is the first need of what it shows. */
  const asking = <T>(store: ReadableStore<T>): ReadableStore<T> => ({
    get() {
      ask();
      return store.get();
    },
    subscribe(listener) {
      ask();
      return store.subscribe(listener);
    },
  });

  function rowOf<T extends Favourite | Progress>(
    pick: (one: OneLibrary) => ReadableStore<readonly T[]>,
    order: (a: T, b: T) => number,
    limit = Infinity,
  ): ReadableStore<readonly OnAccount<T>[]> {
    /** The same card as long as its record and its account are: an unchanged row keeps its array. */
    const cards = new WeakMap<T, OnAccount<T>>();
    const cardOf = (record: T, accountId: AccountId): OnAccount<T> => {
      const known = cards.get(record);
      if (known?.accountId === accountId) return known;
      const card = { ...record, accountId };
      cards.set(record, card);
      return card;
    };
    const row = derived(
      [shown, library.state, pick(library), rowMoves],
      ([libraries]): readonly OnAccount<T>[] => {
        const found: OnAccount<T>[] = [];
        for (const { libraryKey, accountId } of libraries) {
          const one = isRead(libraryKey) ? heldOf(libraryKey) : undefined;
          if (one === undefined) continue;
          for (const record of pick(one).get()) found.push(cardOf(record, accountId));
        }
        return found.sort(order).slice(0, limit);
      },
      sameItems,
    );
    return asking(row);
  }

  const badges = derived(
    [shown, library.state, library.badges, badgeMoves],
    ([libraries]): BadgeIndex => {
      const indexes = new Map<LibraryKey, BadgeIndex>();
      for (const { libraryKey } of libraries) {
        const index = heldOf(libraryKey)?.badges.get();
        if (index !== undefined) indexes.set(libraryKey, index);
      }
      const [first, ...others] = indexes.values();
      if (first !== undefined && others.length === 0) return first;
      return {
        get(itemKey) {
          const libraryKey = splitItemKey(itemKey)?.libraryKey;
          const index = libraryKey === undefined ? undefined : indexes.get(libraryKey);
          return index?.get(itemKey) ?? NO_BADGE;
        },
        size: [...indexes.values()].reduce((sum, { size }) => sum + size, 0),
      };
    },
  );

  const state = derived(
    [view.together, shown, library.state, rowMoves],
    ([together, libraries, app]) => ({
      loaded: together ? libraries.every(({ libraryKey }) => isRead(libraryKey)) : app.loaded,
    }),
    (a, b) => a.loaded === b.loaded,
  );

  return {
    state: asking(state),

    async ready() {
      ask();
      // Again only when a switch, or an account that joined, moved something during the wait.
      for (;;) {
        const libraries = shown.get();
        const app = library.state.get();
        await Promise.all([
          library.ready(),
          ...libraries.map(({ libraryKey }) => read(libraryKey)),
        ]);
        if (state.get().loaded) return;
        if (shown.get() === libraries && library.state.get() === app) return;
      }
    },

    continueWatching: rowOf((one) => one.continueWatching, newest, CONTINUE_WATCHING_LIMIT),
    lastEpisodes: rowOf((one) => one.lastEpisodes, newest),
    favourites: {
      movie: rowOf((one) => one.favourites.movie, byAdded),
      series: rowOf((one) => one.favourites.series, byAdded),
    },
    badges: asking(badges),

    progressOf(itemKey) {
      const libraryKey = splitItemKey(itemKey)?.libraryKey;
      return libraryKey === undefined ? undefined : heldOf(libraryKey)?.progressOf(itemKey);
    },

    of,

    dispose() {
      for (const stop of stops.splice(0)) stop();
      for (const service of own.values()) service.dispose();
      own.clear();
    },
  };
}
