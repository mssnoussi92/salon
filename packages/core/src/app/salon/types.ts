// Salon's own categories over every account (US-72's DESIGN pull request; ADR-0024): the shapes the
// services and the screens will share. L3's own (core/app, not contracts), but for the last two,
// which the contract pull request takes over. Nothing makes them yet.
//
// Privacy: an entry holds providers' names of categories, as the rails do today. Logs carry counts,
// times and the entry's ID at most, never a name.
import type {
  AccountId,
  CountryId,
  GenreId,
  SalonCategory,
  SalonGroup,
  SmartWhere,
  SourceKey,
  ThemeId,
  PlatformId,
} from '../../domain/index.ts';
import type { TitlesPage, TitlesRequest } from '../../ports/index.ts';
import type { CategoryGroup, CategoryGroupMember, GroupNote } from '../sources/types.ts';

/** The rows under the entry that is open: the filter of OD-29 item 3, in the rail. */
export type Narrowing =
  /** Arabic entries whose lists name two countries or more: only those countries' lists are read. */
  | { readonly by: 'country'; readonly id: CountryId }
  /** The years, when an index answers: the genres of one theme. */
  | { readonly by: 'theme'; readonly id: ThemeId }
  /**
   * The theme `platform`, from two of them on, in the order of `PLATFORM_IDS`. One that has a single list
   * has its row like the others: it is looked for by its name. A list that doesn't say which is in the
   * whole entry only.
   */
  | { readonly by: 'platform'; readonly id: PlatformId }
  /**
   * "Others": its lists by their providers' names, equal names joined as on today's rail, whose key
   * this is. So it is never a pile without a name.
   */
  | { readonly by: 'list'; readonly key: CategoryGroup['key'] };

export interface SalonEntry {
  readonly category: SalonCategory;
  /**
   * The accounts' categories whose names say it, as one entry of the rails there are: its key is the
   * entry's ID, so grouped Live TV, the zap lists and the cards take it as it is. Null when no name
   * says it and an index does ("Top rated").
   */
  readonly lists: CategoryGroup | null;
  /** Films and series: what an index is asked, besides those lists. Null: only names can say it. */
  readonly where: SmartWhere | null;
  readonly narrowBy: readonly Narrowing[];
}

/** One language of the rail, under its name. */
export interface SalonBlock {
  readonly group: SalonGroup;
  /** At most `MAX_ENTRIES_PER_LANGUAGE`, and at least one. */
  readonly entries: readonly SalonEntry[];
}

export interface SalonRail {
  /** In the order of `SALON_GROUPS`, the household's languages in its own. */
  readonly blocks: readonly SalonBlock[];
  /**
   * `movie/fr/2025`: no rows of the rail. Left on "Films 2025", then French, puts one in the place of
   * that row, with its genres under it.
   */
  readonly yearsByLanguage: readonly SalonEntry[];
  /** `movie/all/adult`: the last entry, only when the household shows adult lists. */
  readonly adult: SalonEntry | null;
  /**
   * False only while accounts of which nothing is known yet answer for the first time, up to
   * `railSettlesAfterMs`. Settled, no entry comes or goes until the section is opened again.
   */
  readonly settled: boolean;
  readonly notes: readonly GroupNote[];
}

/** What the plan has to know of a member besides its category. In memory only: never in a log. */
export interface ServerMember {
  readonly member: CategoryGroupMember;
  /**
   * The provider's server: the account's `sourceKey`. Not `libraryKey`: an account that was replaced
   * may have kept the library of another server, where the same IDs are other channels.
   */
  readonly server: SourceKey;
  /**
   * The first account of that server found to have the same lists as this one, or this one itself
   * (ADR-0024 §5.1): equal category IDs and names, then one list with the same streams.
   */
  readonly listsOf: AccountId;
}

/** One list to ask a server for (ADR-0024 §5). */
export interface ListRead {
  readonly member: CategoryGroupMember;
  /**
   * The same category (ID and name) of the accounts whose lists are the same (`listsOf`). They
   * aren't asked. Each gives the same streams under its own login, after `member`'s.
   */
  readonly twins: readonly CategoryGroupMember[];
}

/**
 * The visible members in the order they are asked: the first list of the server in use, the first of
 * each other server in the accounts' order, then the second ones. Pure, so the same accounts give the
 * same order of rows each time.
 */
export type PlanReads = (members: readonly ServerMember[]) => readonly ListRead[];

/** What the foot of a list says while an entry isn't whole: "31 lists of 104". */
export interface ReadingState {
  readonly read: number;
  readonly lists: number;
  /**
   * - `coming`: the rest is read by itself, while the entry stays open (channels);
   * - `below`: it is read when the person nears the end (films and series, without an index);
   * - `over`: the bound is reached, the rest is in the provider's categories;
   * - `none`: it is whole. Only then can it be sorted, and only then is the count a total.
   */
  readonly rest: 'coming' | 'below' | 'over' | 'none';
}

export interface ReadingLimits {
  /** One list at a time a server, and this many servers. */
  readonly serversAtOnce: number;
  /** A list that hasn't answered after this lets the next one's rows go first. */
  readonly overtakeAfterMs: number;
  /** Films and series, without an index: the next list is asked this many cards before the end. */
  readonly aheadCards: number;
  /** Cards of an entry that indexes answer. */
  readonly maxCards: number;
  /** The very first opening: the rail waits no longer than this for accounts it knows nothing of. */
  readonly railSettlesAfterMs: number;
}

/** Proposed for `TitlesRequest` (US-72 PR 4, a contract pull request). */
export interface SalonTitlesRequest extends Omit<TitlesRequest, 'where'> {
  /** Null: the titles of `alsoIn` and no other (`{}` would be the whole catalogue). */
  readonly where: SmartWhere | null;
  /**
   * This account's categories whose names say the entry, 1,000 at most: a title in one of them is in,
   * whatever `where` says of it. `excludeCategoryIds` goes first: a hidden category gives nothing.
   */
  readonly alsoIn?: readonly string[];
  /**
   * Only titles that nothing says a language of, neither a category nor a mark of their own: "Action,
   * language not said" also has those of lists with unknown names, by the title's own genre.
   */
  readonly unsaid?: true;
  /** The first page then says how many titles each genre has (`Narrowing`). */
  readonly countGenres?: boolean;
}

/** Proposed for `TitlesPage`, in the same pull request. */
export interface SalonTitlesPage extends TitlesPage {
  readonly genres?: Readonly<Partial<Record<GenreId, number>>>;
}
