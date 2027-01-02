// One card per film and per series across the accounts (CORE-20; DESIGN.md; ADR-0020 §13; OD-24):
// the shapes. L3's own (core/app, not contracts). The pure rules are beside this file with their tests,
// and so are `TitleCards`, `CardLibrary` and `CardMemory`; the rest is DESIGN.md §12's pull requests,
// and cards.spec.test.ts says what it must do.
//
// Privacy: nothing here holds a host, a nickname, a login or a stream URL. Logs carry counts, codes
// and times only.
import type {
  AccountId,
  AppError,
  Favourite,
  ItemKey,
  ItemSummary,
  LangTag,
  LibrarySnapshot,
  Progress,
  SeriesDetail,
} from '../../../domain/index.ts';
import type { PlayOrigin, ReadableStore } from '../../../ports/index.ts';
import type { OnAccount } from '../../library/accounts-library.ts';
import type { SnapshotExtras } from '../../library/snapshot.ts';
import type { EpisodeCopy } from '../episode-item.ts';
import type {
  AccountItem,
  AccountSearch,
  AccountsView,
  CategoryGroup,
  CategoryGroupMember,
  FindRun,
  GroupedListsDeps,
  GroupedTitles,
  TitleKind,
} from '../types.ts';

/**
 * One film or one series, whichever accounts have it, in whichever languages and qualities. The shape
 * of a row of Live TV and of a card of the search, so the player's previous and next film walk cards
 * as CH+ and CH− walk rows (`zapEntriesOfRows`).
 */
export interface TitleCard {
  /** Unique in its list, and the same from one visit to the next for a film whose year is known. */
  readonly key: string;
  /**
   * The copies, in the order they came. The first one gives the picture, the title, the year and the
   * place in the order chosen: it never changes while the list is open. Which one opens is another
   * question (`copiesInOrder`).
   */
  readonly sources: readonly [AccountItem, ...AccountItem[]];
}

/** The order chosen for a grid (US-26 AC3), over the copy a card shows; null: Provider order. */
export type ItemOrder = ((a: ItemSummary, b: ItemSummary) => number) | null;

/** An account whose part of the entry isn't among the cards: its own grid is one press away. */
export interface MemberApart {
  readonly member: CategoryGroupMember;
  /**
   * - `too-many`: with it the entry would pass the device's `maxCopies`;
   * - `too-large`: its list alone passes the byte guard (CATEGORY_TOO_LARGE);
   * - `failed`: it didn't answer (`error`), and a Try again asks it again.
   */
  readonly why: 'too-many' | 'too-large' | 'failed';
  readonly error?: AppError;
}

/** What the grid draws of the entry that is open. */
export type EntryCards =
  | { readonly s: 'loading' }
  /** No account gave anything: the first account's failure. */
  | { readonly s: 'failed'; readonly error: AppError; readonly accountId: AccountId }
  | {
      readonly s: 'ready';
      /**
       * In the order chosen. A card that didn't change is the same object, until a list is read again
       * behind: all are new then, with the keys they had.
       */
      readonly cards: readonly TitleCard[];
      /** Found, and to be placed above what the person looks at: `TitleCardsVisit.settle`. */
      readonly waiting: number;
      /** Accounts still to come, "Loading the other accounts…": empty when the list is whole. */
      readonly coming: readonly AccountId[];
      readonly apart: readonly MemberApart[];
    };

/** The entry that is open. */
export interface TitleCardsVisit {
  readonly state: ReadableStore<EntryCards>;
  /**
   * The person is among the cards (the remote's focus, a finger, the pointer, a scroll): the first
   * `count` keep their place, up to the last one on screen. 0 when nobody is among them.
   */
  hold(count: number): void;
  /** Another order: every card takes its place in it, and nothing is held any more. */
  sort(order: ItemOrder): void;
  /**
   * What waits takes its place: the grid is about to show its first row (Back in the grid, an empty
   * scroll at the top), or the focus has left it.
   */
  settle(): void;
  /** Asks the accounts that failed again. */
  retry(): void;
  /**
   * Nothing is asked for any more. The cards stay for a Back, until another entry opens, of films or
   * of series.
   */
  close(): void;
}

/**
 * The entries of Movies' and Series' rails as cards, one entry at a time. Beside `GroupedTitles`, which
 * keeps the rail, "Hide this category" and one account's list (an account apart, one account chosen).
 *
 * One object for the two kinds, because the bound is the device's (`CardLimits.maxCopies`): an entry of
 * Series lets the films go, and the other way round.
 */
export interface TitleCards {
  /**
   * Opens an entry: the first visible account's films as fast as its own grid, the others' as they
   * come. The entry that was open last, asked again, is there at once as it was left: Back from a
   * film finds its card, whichever account's. Accounts that were still to come go on from there. Any
   * other entry, of either kind, lets it go first: its state says `loading` again.
   *
   * To call again with the new rail's entry when the rail changed (`GroupedTitles.onChanged`): the
   * same accounts, servers, categories and adult switches are the same entry, and what is held stays
   * held; accounts that joined are read after the others, and nothing moves; else it is read anew.
   * `more`: accounts are still to answer (`onPartial`), so one that the entry has and `group` hasn't
   * may be one of them, and its films stay. `order` is the same function for the same order. The
   * visit before, whichever screen has it, does nothing any more.
   *
   * `group` has a visible category, as every entry of the rail: with none there is nothing to read,
   * and the state stays `loading`.
   */
  open(kind: TitleKind, group: CategoryGroup, order: ItemOrder, more?: boolean): TitleCardsVisit;
  /** The cards of the entry that is open, or was last: what `CardMemory` knows the next film by. */
  held(): readonly TitleCard[];
  /**
   * Lets the cards kept for a Back go: the view left "All accounts", memory is short, the app stops.
   * An entry that is open goes too: its state says `loading`, and its visit does nothing any more.
   */
  forget(): void;
}

export interface TitleCardsDeps extends Pick<
  GroupedListsDeps,
  'account' | 'languages' | 'clock' | 'log' | 'rules'
> {
  /** Movies' and Series' lists: one category of one account, in the account's turn. */
  readonly titles: Readonly<Record<TitleKind, Pick<GroupedTitles, 'items' | 'onChanged'>>>;
  /** Whether copies are joined (`joinsCopies`): not while one account alone is left. Absent: they are. */
  readonly view?: Pick<AccountsView, 'together' | 'takingPart'>;
  readonly limits: CardLimits;
}

/** The numbers of a join (./limits.ts). */
export interface CardLimits {
  /** Names read in one task at most, and before the first films are drawn: enough for a screen. */
  readonly sliceItems: number;
  /** A task that reads names stops after this, with fewer: they take the longest just after a start. */
  readonly sliceMs: number;
  /** The cards of a list being read are published at most this often, after its first slice. */
  readonly publishEveryMs: number;
  /**
   * An account that has another list to come, and doesn't give it for this long: what it gave before
   * is shown.
   */
  readonly overtakeAfterMs: number;
  /**
   * The accounts are read one after another, in their order. One that takes longer than this lets the
   * next ones start, and joins when it comes (ADR-0020 §1.6).
   */
  readonly askNextAfterMs: number;
  /** From the first one that took so long: the lists asked for side by side, the late ones apart. */
  readonly askedAtOnce: number;
  /** Copies of the entry that is open or kept for a Back, all accounts together: all that is held. */
  readonly maxCopies: number;
}

/** What decides which copy a card opens (./best.ts). */
export interface CopyChoice {
  /** The accounts that take part, the one in use first (`AccountsView.takingPart`). */
  readonly accounts: readonly AccountId[];
  /**
   * The household's languages, the first wanted first (`TrackPreferences.audio`). The first one goes
   * before the account in use, the others after it.
   */
  readonly languages: readonly LangTag[];
  /**
   * The copy begun last, when one of the card's was (`CardLibrary.begun`): one chosen in Sources too,
   * and one that followed a copy of its own account that didn't start.
   */
  readonly begun?: AccountItem;
  /** Known to be busy or out just now (the other-sources policy); absent: nobody is. */
  readonly out?: (accountId: AccountId) => boolean;
  /**
   * This device can't play it, by the rules of its profile (`CapabilityProfile`): from the container,
   * which a list says, and from the codecs, once a page has read the item's details. Not from a
   * learned failure: that one is about a whole container, so a 4K copy's would rule out the next
   * copy too (DESIGN.md §7).
   */
  readonly cannotPlay?: (item: ItemSummary) => boolean;
}

/**
 * A card's copies as the page's Sources lists them (DESIGN.md §7): one list, the one the player shows.
 */
export interface CardCopies {
  /**
   * The copies known beside the one that is open, there as soon as the page is, without a request: a
   * row for each account that has one, its own account's first, then in the accounts' order; in a row,
   * the best first (`copiesInOrder`).
   */
  readonly known: readonly Extract<AccountSearch, { readonly state: 'found' }>[];
  /**
   * The list, opened: the same rows and, in their places, the accounts that have no copy on the card,
   * as the finder answers (ADR-0020 §2.4, §3.7), until `signal` aborts. One that joined the entry may
   * be among them: its copy is on another card then (a year on one side only, another language without
   * a year), and is listed as today, "Year unknown" or "Other language version". Its lists are in the
   * cache, so nothing is requested again.
   */
  list(signal: AbortSignal): FindRun;
}

/**
 * The cards met in this session, by any of their copies: what the player and the library know of the
 * film that plays, the next one in the grid included, and which copy follows one that doesn't start
 * (`nextCopies`). Memory only. Nothing is in it with one saved account, or one chosen: a copy chosen
 * in the player's Sources is then recorded for the first one, as today (DESIGN.md §7).
 */
export interface CardMemory {
  /**
   * A card was opened, from a grid, the search or Home, or made by the page, of the one copy it shows,
   * when one account alone takes part (DESIGN.md §11). The last 100 are kept.
   */
  note(card: TitleCard): void;
  /**
   * The card of a copy: one noted, else one of the entry that is open or was last. A copy is on one
   * card of an entry, never on two, also when two accounts of one server give it. An episode is on
   * none: ask by its series' key.
   */
  of(itemKey: ItemKey): TitleCard | undefined;
}

/** The episodes of a series, as its account lists them. */
export type SeriesList = Pick<SeriesDetail, 'episodes'>;

/** An episode in its account: which one, and of which series. */
export interface EpisodeRef extends Pick<AccountItem, 'accountId' | 'itemKey'> {
  readonly seriesId: string;
}

/**
 * A series in several accounts (DESIGN.md §9): its lists read, and what passes from one to another.
 * Nothing here rejects: null when a list wasn't read, too.
 */
export interface CardEpisodes {
  /** The episodes of a series, somebody waiting: 5 s at most. */
  list(series: Pick<EpisodeRef, 'accountId' | 'seriesId'>): Promise<SeriesList | null>;
  /**
   * The same episode in `series`, another copy on its card (`sameEpisode`): null when the two count
   * differently. `background`, when nobody waits: the other list is asked for once a day at most, and
   * only while this device plays nothing from that account; it may take until the stream has gone.
   */
  same(
    episode: EpisodeRef,
    series: AccountItem,
    lane: 'user' | 'background',
    signal?: AbortSignal,
  ): Promise<EpisodeCopy | null>;
  /**
   * What comes after `episode`, the last one of the series that plays, in another copy of its card, in
   * the order a card opens them: to be offered, never started by itself (OD-25 item 5). Null when its
   * own series has a next one, and without a card, which reads nothing.
   */
  next(
    episode: PlayOrigin,
    choice: (card: TitleCard) => CopyChoice,
    signal: AbortSignal,
  ): Promise<EpisodeCopy | null>;
}

/** The records of one title, the one its card shows first: never empty. */
export type TitleRecords<T extends LibrarySnapshot> = readonly [OnAccount<T>, ...OnAccount<T>[]];

/**
 * The household's libraries by title (DESIGN.md §8; OD-25 item 3), over `AccountsLibrary`, whose
 * records stay what they are. The rows are those of the accounts that take part. What is asked of one
 * card (`begun`, `opened`, `star`, `remove`) also reads, by the title and the year, the library of
 * every saved account (`recordsOfTitle`): a trial that ended, one that didn't answer.
 *
 * Three cases (DESIGN.md §11). `AccountsView.together` doesn't tell them apart: it is false in the first
 * two, but for the second while the account in use is one that ended. The view and the number of saved
 * accounts do, and `joinsCopies`:
 * - one saved account, or one chosen: every row, read and write is `AccountsLibrary`'s own, as today;
 * - All accounts, but one alone takes part and the others have ended: the rows are its own, each title
 *   with its one record. What is asked of one card still reads the ended ones' libraries, for the card
 *   of one copy that the page makes;
 * - All accounts, two or more take part: all of it.
 *
 * An adult title stays hidden wherever its record goes (ADR-0020 §10.3; DESIGN.md §8): what is written
 * has the mark when any copy on the card has it, or the record passed on; and in the last two cases a
 * row shows a record as if it had the mark that any record of its title has. From the first row read,
 * such a record gets the mark in its own library, with no new date: the account that said it may go.
 */
export interface CardLibrary {
  /**
   * Loaded once the rows are whole. They are empty before: an account that has ended may say that a
   * title is adult, so its library is read too, and an adult title isn't shown meanwhile.
   */
  readonly state: ReadableStore<{ readonly loaded: boolean }>;
  /** Films and episodes in progress, newest first, at most 20 titles. */
  readonly continueWatching: ReadableStore<readonly TitleRecords<Progress>[]>;
  /**
   * Up next's series, newest first: each once, with its last episode in every library that has one
   * (`joinLastEpisodes`). The first record is the newest: its account is the one the next episode is
   * looked for in, and plays from. Not here: a series whose newest record is a card of
   * `continueWatching`, whichever account's record that card shows.
   */
  readonly lastEpisodes: ReadableStore<readonly TitleRecords<Progress>[]>;
  /**
   * The copy of a card begun last, with its record: a film's own, or a series' newest episode; watched
   * ones count, and so do one chosen in Sources and one that followed a copy of its own account that
   * didn't start, whose records are their own (DESIGN.md §7). Null when none was begun. What
   * `CopyChoice.begun` takes, and the card's bar and tick.
   * No copy when the newest record is an ended account's: the card opens as if none had been begun,
   * at that record's minute.
   * It answers from the libraries read so far, and the first question starts the reading: ask again
   * once `opened` has resolved, and when `AccountsLibrary.badges` changes.
   */
  begun(card: TitleCard): { readonly copy: AccountItem | null; readonly record: Progress } | null;
  /**
   * The card was opened, or one of its copies plays: what is known of its title and isn't in a library
   * of its copies goes there (`copiesToWrite`): an ended account's star and minute, and the star that
   * another copy has. So an account added later finds them, whenever it came. At each call, and only
   * what is missing, an older minute included: nothing for a library that has it on another copy of
   * the title. A series' minute goes to the copy that its page shows, once the page has read its
   * episodes and calls again with them (`page`). Never rejects, never delays the page: a library that
   * couldn't be written is logged.
   */
  opened(
    card: TitleCard,
    page?: { readonly copy: AccountItem; readonly list: SeriesList },
  ): Promise<void>;
  /** Favourite films and series, in the order their first star was added. */
  readonly favourites: Readonly<
    Record<TitleKind, ReadableStore<readonly TitleRecords<Favourite>[]>>
  >;
  /**
   * The title has the star: a copy of the card, or one that isn't on it (another category's, a hidden
   * one), found as `begun` finds a minute. It answers from the libraries read so far: ask again when
   * `AccountsLibrary.badges` or the saved favourites change.
   */
  starred(card: TitleCard): boolean;
  /**
   * The star of a card. On: `copy` gets it, and one copy in each other library (`copiesToWrite`).
   * Off: every copy that has it loses it, in every saved account's library, or `opened` would bring
   * it back. `extras`: what the page of `copy` knows beyond its summary, kept with that copy's star; an
   * adult mark among them is the title's.
   * Rejects when a write failed, and every copy is as before.
   */
  star(card: TitleCard, copy: AccountItem, on: boolean, extras?: SnapshotExtras): Promise<void>;
  /**
   * The person left the film or the episode `itemKey`, the one that the position was saved for: its
   * record as it stands goes to the other libraries that have the title, then again to its own, so
   * that its own stays the newest. Going to another copy of the card isn't leaving: only the one that
   * played last is told here, or the copy it was left for would no longer be the one begun last. An
   * episode's says its season, its number and its series' year there too: the two are one entry. It
   * goes where `CardEpisodes.same` finds it, so a little later. `cardKey` is what the card knows it by
   * (`cardKeyOf`), an episode's series: a film's own when absent. Never rejects, never delays Back: a
   * library that couldn't be written is logged.
   */
  left(itemKey: ItemKey, cardKey?: ItemKey): Promise<void>;
  /**
   * "Remove from Continue watching": every record of the title, in every saved account's library.
   * Rejects when one couldn't be removed; the one that the row shows is then still there.
   */
  remove(records: TitleRecords<Progress>): Promise<void>;
  /**
   * Settings' "Clear watch progress" (US-53). Under "All accounts", the minutes of every saved
   * account's library go, those of one that has ended too: a library that kept its own would give them
   * back at the next opening. With one account chosen, or one saved, that one's alone, as
   * `LibraryService.clearProgress`. The player is stopped first (US-53).
   * Rejects when a library couldn't be cleared: that one is as it was, and the others are cleared.
   */
  clearProgress(): Promise<void>;
}
