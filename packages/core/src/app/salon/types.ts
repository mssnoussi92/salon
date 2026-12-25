// Salon's own categories over every account (US-72; ADR-0024): the shapes that the services and the
// screens share. L3's own (core/app, not contracts). ./entries.ts makes the entries of a rail, ./rails.ts
// the rail while the accounts answer (PR 2b); the reading of an entry comes with PR 3a and 3b. What an
// index is asked for an entry is the contract's `TitlesRequest` (core/ports, US-72 PR 4).
//
// Privacy: an entry holds providers' names of categories, as the rails do today. Logs carry counts,
// times and the entry's ID at most, never a name.
import type {
  AccountId,
  AppError,
  CatalogueKind,
  CountryId,
  PlatformId,
  SalonCategory,
  SalonCategoryId,
  SalonGroup,
  SmartWhere,
  SourceKey,
  ThemeId,
} from '../../domain/index.ts';
import type { ReadableStore } from '../../ports/index.ts';
import type { MemberRef } from '../sources/grouping.ts';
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

/** Where a channel or a title was chosen (`entryIn`, ./entries.ts). */
export interface SalonPlace {
  /** The entry it was chosen in. */
  readonly entry?: SalonCategoryId;
  /** The account's category it came from. */
  readonly member?: MemberRef;
}

/** A row under the open entry, and what it leaves of it. */
export interface SalonRow {
  readonly by: Narrowing;
  /**
   * The entry's lists that say it, as a group that is read like the entry's: a country chosen asks for
   * these alone (AC10). Its key is `by.key` for a list, else the entry's and the row's
   * (`live/ar/sport/eg`); its name is a provider's, for the rows of `list`. Null: only an index can
   * answer, title by title (`theme`).
   */
  readonly lists: CategoryGroup | null;
}

export interface SalonEntry {
  readonly category: SalonCategory;
  /**
   * The accounts' categories whose names say it, as one entry of the rails there are: its key is the
   * entry's ID, so grouped Live TV, the zap lists and the cards take it as it is. **The visible ones
   * only:** what the household hides isn't even named here. Those whose names say the language come
   * first, then those that a signal placed (ADR-0024 §4). Null when no name says it and an index does
   * ("Top rated").
   */
  readonly lists: CategoryGroup | null;
  /**
   * Films and series: what an index is asked, besides those lists. Null: only names can say it, as
   * everywhere until PR 6.
   */
  readonly where: SmartWhere | null;
  /** Its rows: countries, then platforms, then lists by their names. */
  readonly narrowBy: readonly SalonRow[];
  /**
   * Of `other` alone: the themes that stand in it because the language has more than twelve, in the
   * order of `FOLDS_FIRST`, after its own lists.
   */
  readonly folded: readonly ThemeId[];
}

/** One language of the rail, under its name. */
export interface SalonBlock {
  readonly group: SalonGroup;
  /**
   * At least one, and at most `MAX_ENTRIES_PER_LANGUAGE`. There are more in two cases, because nothing
   * may be lost and nothing taken from under the focus: the entry that is open would have to fold, or
   * the household took "Others" off the rail and nothing can fold into it.
   */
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
   * False only while accounts of which nothing is known yet answer for the first time, or names wait
   * for the rules that read them, up to `railSettlesAfterMs`. Settled, no entry comes or goes until the
   * section is opened again, but for what the household itself takes away.
   */
  readonly settled: boolean;
  /** The accounts that failed, and of which nothing was kept. */
  readonly notes: readonly GroupNote[];
  /**
   * The accounts whose lists aren't all here, for the foot to name: those that haven't answered yet, and
   * those that answered after the rail settled with an entry that isn't on it. It comes at the next
   * opening; until then its lists are in the provider's categories.
   */
  readonly waiting: readonly AccountId[];
}

/** A rail that is open. */
export type SalonRailState =
  /** Nobody has answered yet, and nothing was kept. */
  | { readonly s: 'loading' }
  /** Without a block: the household hides everything there is. */
  | { readonly s: 'ready'; readonly rail: SalonRail }
  /** Nobody answered: the first account that was asked, and why it didn't. */
  | { readonly s: 'failed'; readonly accountId: AccountId; readonly error: AppError };

/**
 * One rail on a screen. The section has one and the player's list has its own: each is settled by itself,
 * and each is told which entry is open **in it**.
 */
export interface SalonRailVisit {
  readonly state: ReadableStore<SalonRailState>;
  /** The entry that is open now, never folded nor taken away while it is; null: none. */
  hold(id: SalonCategoryId | null): void;
  /** Asks the accounts that failed again. */
  retry(): void;
  /** The screen is left: nothing more is asked for it. Its state stays as it is. */
  close(): void;
}

/** Salon's rail of one kind (./rails.ts). */
export interface SalonRails {
  readonly kind: CatalogueKind;
  /**
   * The section opens, or the player's list: its entries are decided now. `open`: the entry it opens on,
   * as for `hold`: the one left last, or the one that the channel playing was chosen in.
   */
  open(open?: SalonCategoryId | null): SalonRailVisit;
  dispose(): void;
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
  /**
   * From the rail's first drawing: it waits no longer than this for accounts it knows nothing of.
   * Before anything is drawn, nothing can move.
   */
  readonly railSettlesAfterMs: number;
  /**
   * `LoadOpts.answerWithinMs` of the first question to each account. A list that the device kept
   * answers at once; a silent account gives its turn back to one that may have its names here.
   */
  readonly firstAnswerMs: number;
  /** The accounts that answer within this of each other are drawn together. */
  readonly drawEveryMs: number;
}
