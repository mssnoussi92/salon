// Films and series by the language they were made in and by year (US-74; ADR-0024 §1.1 to §1.3, §2, §6.1):
// the shapes that the screens of 05 §4.7.1 share with the service. L3's own, no contract. DESIGN.md
// beside this file has the reasons.
//
// Privacy: no number of the home server's is in any of them, and no score. Logs carry counts, codes and
// times: never an entry, a filter, a name or an account.
import type {
  AccountId,
  ArabRegion,
  FilmYear,
  OriginGroup,
  SmartKind,
  SmartWhere,
  ThemeId,
} from '../../../domain/index.ts';
import type { ReadableStore } from '../../../ports/index.ts';
import type { GroupNote } from '../../sources/types.ts';
import type { SalonEntry } from '../types.ts';

/**
 * A row of the list that Left opens: all languages, a group of ADR-0024 §1.1, a country inside Arabic, or
 * what one can read or hear. `dub-ar`: dubbed into Arabic. `unsaid`: nobody says the language.
 */
export type OriginPlace = 'all' | OriginGroup | `ar/${ArabRegion}` | 'sub' | 'dub-ar' | 'unsaid';

/** What a row of the rail holds of its place. */
export type OriginRow =
  /** All years. */
  | { readonly by: 'all' }
  /** Best rated; of the place `all`, the Top 500. */
  | { readonly by: 'best' }
  /** A year (`from` is `to`), or a decade. */
  | { readonly by: 'years'; readonly from: FilmYear; readonly to: FilmYear }
  /** Before 1950. */
  | { readonly by: 'before'; readonly year: FilmYear }
  /** Year not known. */
  | { readonly by: 'undated' }
  /** What only lists' names say (Ramadan, platforms, 4K…), and adult titles: an entry of US-72. */
  | { readonly by: 'theme'; readonly theme: ThemeId };

/** `movie/from/ar/egypt/1990-1999`: for the focus memory. Never one of `SalonCategoryId`'s. */
export type OriginEntryId = `${SmartKind}/from/${string}`;

export interface OriginEntry {
  readonly id: OriginEntryId;
  readonly place: OriginPlace;
  readonly row: OriginRow;
  /**
   * What `SalonEntryTitles.open` and `update` take. Another object when what it asks has changed, or whom:
   * an account has joined. With `awaits`, the lists that make the row aren't known yet. Its `category` names nothing, but for a theme: the words are `place`'s and `row`'s.
   */
  readonly opens: SalonEntry;
  /** Nothing with the filters that are on: it is there only for as long as it is held. */
  readonly isEmpty?: true;
}

/** The filters of one kind: in memory only, and forgotten at a new start. */
export interface OriginFilters {
  /** Of `ORIGIN_GENRES`; one of them is enough. */
  readonly genres: readonly ThemeId[];
  readonly ratingMin: 7 | 8 | null;
  readonly availableIn: 'ar' | 'fr' | null;
}

export interface OriginRail {
  /**
   * Left's list, in its order: `all`, the household's languages in its own order, the others. The
   * countries stand right after `ar`. One without a title isn't there, but for the open one.
   */
  readonly places: readonly OriginPlace[];
  /** The Top 500, which stands above the row Filters whatever the place. Null: no title has a score. */
  readonly top: OriginEntry | null;
  /** The language or the country that is open. */
  readonly place: OriginPlace;
  /**
   * Its rows, All years first. Those of `sub` and `dub-ar` are asked for when one opens them: until then
   * there is All years alone. Never empty.
   */
  readonly entries: readonly OriginEntry[];
  /** The entry that is open: one of `entries`, or `top`. */
  readonly open: OriginEntry;
  readonly filters: OriginFilters;
  /** What "Available in" offers, in the household's order. None in `sub` and `dub-ar`. */
  readonly availableIn: readonly ('ar' | 'fr')[];
  /** Answers are on their way: rows may still come, or leave after a change of filters. */
  readonly isAsking: boolean;
  /** The home server is still sorting an account: for the wall of Year not known, Language not said. */
  readonly isSorting: boolean;
  /** Nobody answered the last question, and nobody has since: an entry that isn't loaded can't be. */
  readonly isAway: boolean;
  /** Those without an index that answers: they are in it by the names of their lists. For the foot. */
  readonly byNames: readonly AccountId[];
  /** Those of which not even the lists are known. */
  readonly notes: readonly GroupNote[];
}

export type OriginRailState =
  /** Which of the two rails it is isn't known yet: for 3 s at most, 1 s on a device that never had it. */
  | { readonly s: 'asking' }
  /**
   * The rail of today (`SalonRails`; with one saved account, the provider's categories), until the next
   * opening. `isAway`: this device had the years last time and the home server doesn't answer.
   */
  | { readonly s: 'today'; readonly isAway: boolean }
  | { readonly s: 'ready'; readonly rail: OriginRail };

export interface OriginRailVisit {
  readonly state: ReadableStore<OriginRailState>;
  /**
   * The focus rests on this row, or it is open. It stays while it is held, also without a title, unless
   * the household switches it off.
   */
  hold(id: OriginEntryId): void;
  /**
   * Left's list: opens a place of `places` on the same row when it is known to have it, else on All years.
   * `OriginRail.open` says which, as soon as this returns.
   */
  enter(place: OriginPlace): void;
  /** For the whole rail. Each index is asked once; the rows stay until all have answered. */
  filter(filters: OriginFilters): void;
  /** Asks again those that didn't answer. */
  retry(): void;
  close(): void;
}

/** One kind's. */
export interface OriginRails {
  readonly kind: SmartKind;
  /**
   * The section opens. `at`: the entry left last, by its ID; another rail's ID, or none: All years of the
   * household's first language.
   */
  open(at?: string | null): OriginRailVisit;
  /** For the cards: what the shelves have said of two accounts, and of one's index. */
  haveSameLists(a: AccountId, b: AccountId): boolean;
  isSorted(id: AccountId): boolean;
  /**
   * Whether the account's index has a title in the entry, with the filters that are in `where`. Undefined:
   * it hasn't said so for them, or what it said may be so no more.
   */
  hasTitles(id: AccountId, entry: string, where: SmartWhere): boolean | undefined;
  dispose(): void;
}
