// Salon's own categories over every account (US-72; ADR-0024): the shapes that the services and the
// screens share. L3's own (core/app, not contracts). ./entries.ts makes the entries of a rail, ./rails.ts
// the rail while the accounts answer (PR 2b); ./reading.ts reads an
// entry, of Live TV (PR 3a, ./live-reading.ts) or of films and series (PR 3b, ./title-reading.ts). What an
// index is asked for an entry is the contract's `TitlesRequest` (core/ports, US-72 PR 4).
//
// Privacy: an entry holds providers' names of categories, as the rails do today. Logs carry counts,
// times and the entry's ID at most, never a name.
import type {
  AccountId,
  AppError,
  CatalogueKind,
  Category,
  CountryId,
  FilmYear,
  PlatformId,
  SalonCategory,
  SalonCategoryId,
  SalonGroup,
  SmartWhere,
  SourceKey,
  ThemeId,
} from '../../domain/index.ts';
import type { ReadableStore } from '../../ports/index.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type { MemberRef } from '../sources/grouping.ts';
import type {
  CategoryGroup,
  CategoryGroupMember,
  GroupedChannel,
  GroupNote,
  TitleKind,
} from '../sources/types.ts';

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
   * Films and series: what an index is asked, besides those lists (`whereOfEntry`, ./questions.ts).
   * Null: only names can say it, as of 4K, collections and sport.
   */
  readonly where: SmartWhere | null;
  /** Its rows: countries, then platforms, then lists by their names. */
  readonly narrowBy: readonly SalonRow[];
  /**
   * Of `other` alone: the themes that stand in it because the language has more than twelve, in the
   * order of `FOLDS_FIRST`, after its own lists.
   */
  readonly folded: readonly ThemeId[];
  /**
   * Of the rail by where films were made (US-74; ./origins): the entry's own ID, and the order of its
   * titles. Then `category` names nothing, `where` is the whole question to an index, and `lists` are
   * those of the accounts that none answers for.
   */
  readonly from?: { readonly id: string; readonly order?: 'top' };
  /**
   * Of that rail too: a row that only lists' names make, opened before they are known. Nothing is asked
   * for it and its cards are loading (`lists`), or have failed with this note: then the rail's own
   * `retry` asks again, and `update` gives it its lists.
   */
  readonly awaits?: 'lists' | GroupNote;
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
   * for the rules that read them, up to `railSettlesAfterMs` or a little more (`ReadingLimits`). Settled, no entry comes or goes until the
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
  /** Nobody has answered yet, and nothing was kept; or nobody is asked, while no account is in use. */
  | { readonly s: 'loading' }
  /**
   * Without an entry, it isn't settled while somebody of `waiting` may still answer: it takes the first
   * entries that come. **"You hide everything" is true only when it is settled, and `waiting` and
   * `notes` are empty.**
   */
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
   *
   * `isBehind`: another rail is on screen and needs what the accounts say (./origins): this one has no
   * entry then, and the indexes aren't asked for what it lacks.
   */
  open(open?: SalonCategoryId | null, options?: { readonly isBehind?: boolean }): SalonRailVisit;
  /**
   * What the lists' names say of these themes, whatever the rail folds: an entry a theme, in this order,
   * of one language or of all together (`all`). The same objects as long as the lists are the same.
   */
  saying(group: SalonGroup, themes: readonly ThemeId[]): readonly SalonEntry[];
  /**
   * Every category of the account as a rail last read it, the hidden ones too; empty before, and once
   * its server is another one: what tells two accounts with the same lists (./same-lists.ts).
   */
  categories(id: AccountId): readonly Category[];
  /**
   * Of these, the IDs of those whose names say no language and which a signal has placed with one
   * (ADR-0024 §4): an index says no language of their titles either.
   */
  placed(id: AccountId): readonly string[];
  dispose(): void;
}

/** What the indexes add to a rail of films or of series (./index-entries.ts). */
export interface IndexEntries {
  /**
   * By the ID of an entry that no list says: `there`; `may`: nobody has said it, so it doesn't come, but
   * one that is there stays; `no`: no account shows its language, or adult titles.
   */
  now(): (id: SalonCategoryId) => 'there' | 'may' | 'no';
  /**
   * Asks for what the rail lacks: `hasList` says which entries it has by their names. `changed`: something
   * was found. It ends by itself, and never rejects.
   */
  ask(
    hasList: (id: SalonCategoryId) => boolean,
    year: FilmYear,
    signal: AbortSignal,
    changed: () => void,
  ): Promise<void>;
  /** Their indexes, asked the same, have given the same. False too while nobody knows. */
  haveSameLists(a: AccountId, b: AccountId): boolean;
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
   * The first account of that server with the same categories, IDs and names, or this one itself. Only a
   * list that both were asked for tells whether what is in them is the same too (./same-lists.ts).
   */
  readonly listsOf: AccountId;
}

/** One list to ask a server for (ADR-0024 §5). */
export interface ListRead {
  readonly member: CategoryGroupMember;
  /**
   * The same category (ID and name) of the accounts whose categories are the same (`listsOf`). Once
   * their lists are known to be the same they aren't asked: each gives the same streams under its own
   * login, after `member`'s. Until then, or when they differ, each is asked after `member`.
   */
  readonly twins: readonly CategoryGroupMember[];
}

/**
 * The visible members in the order they are asked: the first list of the server in use, the first of
 * each other server in the accounts' order, then the second ones; on a server, the accounts whose
 * categories differ take turns. Pure, so the same accounts give the same order of rows each time.
 */
export type PlanReads = (members: readonly ServerMember[]) => readonly ListRead[];

/** What the foot of a list says while an entry isn't whole: "31 lists of 104". */
export interface ReadingState {
  /** Those whose channels are in the rows, those of a twin too. */
  readonly read: number;
  readonly lists: number;
  /**
   * - `coming`: the rest is read by itself, while the entry stays open (channels), or the next list is
   *   on its way (films and series);
   * - `paused`: something plays, so no more is read until it ends;
   * - `below`: it is read when the person nears the end (films and series, without an index);
   * - `over`: the bound is reached, the rest is in the provider's categories;
   * - `none`: nothing more comes. Only then can it be sorted. The count is a total when `read` is
   *   `lists`; else the notes name the accounts whose lists didn't come.
   */
  readonly rest: 'coming' | 'paused' | 'below' | 'over' | 'none';
}

/** An entry that is read (./reading.ts): `Row` is a channel, or the card of a film or a series. */
export type SalonReadState<Row> =
  /** Nothing is here yet, or nobody knows yet whether it may show. */
  | { readonly s: 'loading' }
  | {
      readonly s: 'ready';
      /**
       * One for each channel or title, in the order of the plan. **A list that comes adds rows at the end, or a
       * source to a row that is there: none moves.** No array changes once it is given, so
       * the one there was when a channel was chosen is what CH+ goes through.
       */
      readonly rows: readonly Row[];
      readonly reading: ReadingState;
      /** The accounts of which a list didn't come, each with its first reason. */
      readonly notes: readonly GroupNote[];
      /**
       * Films and series that an index gives: how many newer ones, or better ones in the Top 500 and Best
       * rated, came after the first cards were drawn and wait for `SalonEntryVisit.settle`, so that no card
       * moves. No screen says the number (`SmartCards.waiting`). Absent: none.
       */
      readonly waiting?: number;
      /**
       * The rows under a year (`SalonEntryTitles`), beside the entry's own `narrowBy`: the themes whose
       * genres its indexes have counted. They come once, all together, with the first cards or later in
       * the same visit, also when the lists were first. Absent: none, or not known yet, or no index says it.
       */
      readonly narrowBy?: readonly SalonRow[];
    }
  /** No list came: the first account that was asked, and why. */
  | { readonly s: 'failed'; readonly accountId: AccountId; readonly error: AppError };

export type SalonChannelsState = SalonReadState<GroupedChannel>;
export type SalonTitlesState = SalonReadState<TitleCard>;

/** An entry that is open. Once another is opened, it does nothing any more. */
export interface SalonReadVisit<Row> {
  readonly state: ReadableStore<SalonReadState<Row>>;
  /**
   * The same entry, as the rail has it now: an account that answered late has brought lists, or the
   * household has hidden some. What was read stays; what only a list that is gone had leaves.
   */
  update(lists: CategoryGroup): void;
  /**
   * Films and series: the person is among the cards, the first `count` of them, up to the last one on
   * screen (`TitleCardsVisit.hold`); 0 when nobody is, and after each `open`. The next list is asked
   * `aheadCards` before the end of the cards, and while `count` isn't 0 they keep their order even when a
   * list is read anew. To call at each move: it costs nothing until a list has to be asked.
   */
  hold(count: number): void;
  /** Asks again for the lists that didn't come. */
  retry(): void;
  /** The entry is left: nothing more is asked. Opened again, it goes on where it was. */
  close(): void;
}

/** Live TV has no `hold`: its rest is read by itself. */
export type SalonChannelsVisit = Omit<SalonReadVisit<GroupedChannel>, 'hold'>;
export type SalonTitlesVisit = SalonReadVisit<TitleCard>;

/** The channels of Salon's entries (./live-reading.ts). */
export interface SalonChannels {
  /**
   * The entry stayed open (`SalonEntry.lists`), or a row under it (`SalonRow.lists`): its lists alone
   * are asked, from now. The screen waits for the focus to rest before it calls this, as it does for
   * a provider's category.
   */
  open(lists: CategoryGroup): SalonChannelsVisit;
  dispose(): void;
}

/** Films and series, by the home server's indexes and by the lists (./entry-titles.ts). */
export interface SalonEntryVisit extends Omit<SalonTitlesVisit, 'update'> {
  /** The same entry, or the same row, as the rail has it now. */
  update(entry: SalonEntry, row?: SalonRow | null): void;
  /**
   * What waits takes its place, newest first: the grid is about to show its first row, or the focus has
   * left it (`TitleCardsVisit.settle`).
   */
  settle(): void;
}

/**
 * The films and the series of Salon's entries: what a screen opens. Each account's index answers, and the
 * lists of those without one come after; all of it by the lists while no index answers.
 */
export interface SalonEntryTitles {
  /**
   * The entry stayed open, or a row under it. One in all, of films or of series: opening one lets the
   * other go. The one that was open last is there as it was left.
   */
  open(entry: SalonEntry, row?: SalonRow | null): SalonEntryVisit;
  /**
   * Lets the cards go, kept for a Back or open. **The root calls it when `TitleCards` opens an entry of a
   * provider's, and `TitleCards.forget` when this opens one:** else the device holds twice its bound.
   */
  forget(): void;
}

/** The films and the series of Salon's entries, by the lists alone (./title-reading.ts). */
export interface SalonTitles {
  /**
   * The entry stayed open (`SalonEntry.lists`), or a row under it: its first list is asked now, the
   * others as the person nears the end of the cards (`hold`). One entry in all, of films or of series:
   * opening one lets the other go. Asked again, the one that was open last is there as it was left.
   *
   * `after`: cards that are there already, from the indexes. They stay first and in their order, and
   * a list adds cards after them or copies to them. The same array, or what was read is let go.
   */
  open(kind: TitleKind, lists: CategoryGroup, after?: readonly TitleCard[]): SalonTitlesVisit;
  /** Known, in the entry that was open last, to hold a copy marked adult: no other card is out. */
  isLeftOut(card: TitleCard): boolean;
  /** Lets the cards go, kept for a Back or open (`TitleCards.forget`). */
  forget(): void;
}

export interface ReadingLimits {
  /** Between two questions of a rail to the indexes, and how many in one opening (./index-entries.ts). */
  readonly railQuestionEveryMs: number;
  readonly railQuestions: number;
  /** One list at a time a server, and this many servers. */
  readonly serversAtOnce: number;
  /**
   * A server that hasn't given its list after this isn't counted any more, and lets others be asked:
   * `serversOnceLate` side by side, the late ones apart (ADR-0020 §1.6).
   */
  readonly askNextAfterMs: number;
  readonly serversOnceLate: number;
  /**
   * A list that hasn't answered after this lets the next one's rows go first. A server that hasn't
   * begun to answer gives its place away too, and is asked again after all the others.
   */
  readonly overtakeAfterMs: number;
  /** What it has to begin to answer then, the second and last time. */
  readonly lastAnswerMs: number;
  /**
   * `LoadOpts.answerWithinMs` of its other lists after that: they are asked for because the device's cache
   * may have them, which takes the time it needs. The request that one without a copy sends isn't waited for.
   */
  readonly cacheAnswerMs: number;
  /** What was learnt of two accounts' lists being the same or not, and an entry that was left. */
  readonly keptForMs: number;
  /** Channels whose names are read in one task: at most so many, and for so long. */
  readonly sliceItems: number;
  readonly sliceMs: number;
  /** Films and series, without an index: the next list is asked this many cards before the end. */
  readonly aheadCards: number;
  /** Cards of an entry that indexes answer. */
  readonly maxCards: number;
  /** While no index has given a card after this, the entry's lists are read too: the first to come shows. */
  readonly indexAloneMs: number;
  /**
   * From the rail's first entry: it waits so long for accounts it knows nothing of, then only for
   * those that haven't had `secondAnswerMs` yet. Before there is one, nothing can move.
   */
  readonly railSettlesAfterMs: number;
  /** From the first entry too: it settles then, whoever hasn't had a turn. */
  readonly railSettlesAtMostMs: number;
  /**
   * `LoadOpts.answerWithinMs` of the first question to each account. A list that the device kept
   * answers at once; a silent account gives its turn back to one that may have its names here.
   */
  readonly firstAnswerMs: number;
  /**
   * The same of the second question, which a silent account is asked in another turn, and of the first
   * one to the account in use, which waits for no turn. After it come the usual retries.
   */
  readonly secondAnswerMs: number;
  /** The accounts that answer within this of each other are drawn together. */
  readonly drawEveryMs: number;
}
