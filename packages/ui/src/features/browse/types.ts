// What the browse feature takes and keeps (US-26; 05 §4.7: "Movies and Series share one
// template"). In their own file so the feature's entry (index.ts, in the first download) and its
// lazy screen share them without an import cycle. FE-3's own, not CORE-01 contracts.
import type {
  AccountsView,
  OriginFilters,
  OriginRail,
  OriginRails,
  SalonEntry,
  SalonEntryTitles,
  SalonPlace,
  SalonRail,
  SalonRails,
  SalonTitlesState,
} from '@salon/core/app';
import type {
  AccountId,
  ItemKey,
  ItemSummary,
  LibraryKey,
  SalonCategoryId,
  SalonView,
  SortOrder,
  SourcePrefs,
} from '@salon/core/domain';
import type { Clock, PlayContext, ReadableStore } from '@salon/core/ports';
import type { Navigation, TogetherLists, TopSection } from '../../shell/types.ts';
import type { PlayerLauncher } from '../player/types.ts';

/** The catalogue kinds S11 browses: films (US-26) and series (US-32). */
export type BrowseKind = 'movie' | 'series';

/** One registration of the S11 template: its kind, its header section and its paths (03 §3.6). */
export interface BrowseSection {
  readonly kind: BrowseKind;
  readonly section: Extract<TopSection, 'movies' | 'series'>;
  /** `/movies`: the section's own screen, top-level. `/movies/c/:catId` opens it on a category. */
  readonly path: string;
}

/** The active account, as a chosen film needs it (CORE-11a's `ActiveSession` fits). */
export interface BrowseAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/**
 * The grid a film was opened from, as it stood then (US-70 AC2): its category, and its films in the
 * order and with the filters shown. The player's own shape, so Next film walks it with no lookup.
 */
export type FilmList = NonNullable<PlayContext['zapList']>;

/** The film whose page is left, after Previous film or Next film. */
export interface LastShown {
  readonly id: string;
  readonly listId: string;
  /** Which account's: two of them can number two films the same (US-71). */
  readonly itemKey?: ItemKey;
}

/**
 * What choosing a poster does when it isn't playing it: US-27's film detail and US-33's series
 * detail open their page with the item the list already knows (US-27 AC1). `account`: the account
 * the item comes from, which the page's route names when it isn't the one in use (US-69; ADR-0020
 * §12.2); absent, the account in use. False: nothing opened.
 */
export interface ItemOpener {
  /** `list`: the grid it was chosen in (films); absent for Favourites, which mix categories. */
  open(navigation: Navigation, item: ItemSummary, account?: AccountId, list?: FilmList): boolean;
  /**
   * The film whose page is left, when Previous film or Next film had moved the player to it: the
   * grid lands the focus on it (US-70 AC10; 05 §4.11.8). Read once; null otherwise.
   */
  lastShown?(): LastShown | null;
}

/**
 * The host's source preferences in `salon-library` (CORE-08's LibraryRepository fits): the sort
 * choice is `SourcePrefs.sort` (US-26 AC3, "remembered on the device"), per provider host like the
 * rest of the record. The feature writes that one field and keeps every other one, as the
 * ContentLanguageService does for its own.
 */
export interface SourcePrefsStore {
  sourcePrefs(libraryKey: LibraryKey): Promise<SourcePrefs | undefined>;
  setSourcePrefs(prefs: SourcePrefs): Promise<void>;
  /** Called when an import (US-41) stored records of a library: its sorts are read again. */
  onStored?(
    listener: (stored: { readonly libraryKey: LibraryKey; readonly imported?: boolean }) => void,
  ): unknown;
}

/** The rail by the language they were made in and by year (UI-22; 05 §4.7.1), by the home server's indexes. */
export interface OriginLists {
  readonly rails: Readonly<Record<BrowseKind, Pick<OriginRails, 'open'>>>;
  /** Whether the cards of the entry that is open are all there will be: `count` is then a total. */
  readonly cardsOf: (
    titles: SalonTitlesState,
    rail: OriginRail,
  ) => { readonly count: number; readonly isWhole: boolean };
  /** Those that the filters offer, in their order. */
  readonly genres: OriginFilters['genres'];
  /** Where the Top 500 and Best rated end. */
  readonly topCards: number;
}

/** Salon's own categories of films and of series (US-72; ADR-0024), as the screen uses them. */
export interface SalonTitleLists {
  /** Absent: no home server that answers them; the rail is then `rails`. */
  readonly origins?: OriginLists;
  /**
   * The library, the stars and the copies, with one saved account too, whose `AppServices.across` is null.
   * Absent: the accounts' together.
   */
  readonly across?: TogetherLists;
  readonly rails: Readonly<Record<BrowseKind, Pick<SalonRails, 'open' | 'categories'>>>;
  /** The cards of an entry, or of a row under it: one entry on the device, of either kind. */
  readonly titles: Pick<SalonEntryTitles, 'open'>;
  /** The entry of a rail for a list, or for an entry's ID (core/app/salon). */
  readonly entryIn: (rail: SalonRail, place: SalonPlace) => SalonEntry | undefined;
  /**
   * Movies or Series is on screen with them; gives what to call when it is left. The home server may
   * prepare an index later: nothing on the screen waits for it.
   */
  readonly opened: () => () => void;
  /** Which list the sections open with, as the household chose: Salon's unless it said otherwise. */
  readonly view: () => SalonView;
  /**
   * Takes an entry off the rail, which draws itself again, and nothing else: its lists stay in the
   * search and in the providers' list. Rejects when the device didn't keep it.
   */
  readonly hide: (id: SalonCategoryId) => Promise<void>;
}

/**
 * What `moviesFeature` and `seriesFeature` take from the composition root. The catalogue comes
 * through AppServices.
 */
export interface BrowseDeps {
  readonly session: { readonly active: ReadableStore<BrowseAccount | null> };
  /** The player's launcher (US-42): a chosen film plays until US-27's detail page is given. */
  readonly player: PlayerLauncher;
  /**
   * The detail page: US-27's for films, US-33's for series. Omitted: a chosen film plays, and a
   * chosen series says its page is coming (a series has no stream of its own).
   */
  readonly details?: ItemOpener;
  /** Where the sort is remembered; omitted (the browser keeps nothing): for the page only. */
  readonly prefs?: SourcePrefsStore;
  /**
   * Who takes part under All accounts, the account in use first (US-69; CORE-19e): a rail nobody
   * answered is told as the first one's failure. The rails themselves come with
   * `AppServices.across`. Absent: one account at most (the page session, a test's shell).
   */
  readonly takingPart?: ReadableStore<readonly AccountId[]>;
  /**
   * The account chooser's view: with All accounts and one account alone taking part, the screen
   * says whose films these are (05 §4.7), as Live TV does. Absent: no such line.
   */
  readonly view?: AccountsView['view'];
  /**
   * Salon's own categories (US-72), a lazy chunk of the root's with two or more saved accounts, or with one
   * and a home server that sorts films by language and by year (UI-22). Null: neither, or the chunk didn't
   * load; the providers' lists alone are then there.
   */
  readonly salon?: () => Promise<SalonTitleLists | null>;
  /**
   * Whether it would be there when asked again, without asking: read each time Movies or Series opens with no
   * such categories. Absent: no.
   */
  readonly offersSalon?: () => boolean;
}

/**
 * The sort order per kind, for the active host: the stored choice, then this page's changes. It
 * follows the active host each time a screen asks (an account switch opens the screens again).
 */
export interface SortMemory {
  /** `provider` until the host's choice is read or when it has none. */
  order(kind: BrowseKind): ReadableStore<SortOrder>;
  /**
   * Applies at once, then stores it. Rejects when it couldn't be stored: the choice then lasts
   * for the page.
   */
  choose(kind: BrowseKind, order: SortOrder): Promise<void>;
}

/** The place kept in one list: the list's key, and the key of the poster the focus was last on. */
export type Place = readonly [list: string, item: string];

/**
 * Where a section was left, for the next visit in this session (05 §5.5), for whose lists it showed
 * only: another account's catalogue differs, and an entry across the accounts is no category
 * (ADR-0020 §9.8).
 */
interface Visit {
  /** The account; `all`: the accounts together; `salon`: Salon's own categories, `origins`: by language. */
  readonly accountId: AccountId | 'all' | 'salon' | 'origins';
  /** The rail entry's ID: the category's, or the key of the entry across the accounts. */
  readonly categoryId: string;
  /** The poster the focus was last on in the list shown, if it was in the grid. */
  readonly place: Place | null;
  /** Under All accounts, the account whose own grid the entry shows, one that isn't with the others. */
  readonly source?: { readonly accountId: AccountId; readonly categoryId: string } | undefined;
  /** In the rail by language, the entry that was open there, under Favourites too. */
  readonly origin?: string | undefined;
}

/** Shared by the screens of one feature instance. */
export interface BrowseShared extends BrowseDeps {
  /** The feature's one sort memory, made with the app's Clock when the first screen opens. */
  readonly sort: (clock: Pick<Clock, 'now'>) => SortMemory;
  /** Per kind: where the user was (a tab switch drops the screen's focus memory, UI-07). */
  readonly visits: Partial<Record<BrowseKind, Visit>>;
}
