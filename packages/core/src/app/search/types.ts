// The device's search in one account and in all of them (CORE-16; PRD US-37, US-69; ADR-0011 §2, §5;
// 03 §3.4.4, §4.4). L3's own shapes (core/app, not contracts): the interfaces and their
// dependencies. Beside this file: the pure rules (coverage.ts, builds.ts, exclusions.ts, found.ts,
// cards.ts), the accounts' indexes (account-indexes.ts), the search (search-service.ts) and the
// specifications (search.spec.test.ts). DESIGN.md has the reasons, and what is left to build (§12).
//
// Privacy: nothing here holds a secret, a host or a nickname. Screens read nicknames from
// SessionService.accounts. Logs carry counts, codes and times: never a query, a title or an index ID.
import type {
  Account,
  AccountId,
  AppError,
  CatalogueKind,
  ErrorCode,
  IndexId,
} from '../../domain/index.ts';
import type { DataClient } from '../../data/index.ts';
import type {
  Clock,
  CompanionClient,
  IndexStatus,
  Logger,
  PlaybackState,
  ReadableStore,
  SecretStore,
} from '../../ports/index.ts';
import type { AccountView, SessionService } from '../accounts/types.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type {
  AccountCatalogues,
  AccountsView,
  GroupedLiveSetting,
  LibraryLanguages,
  SourceSessionPool,
  Turns,
} from '../sources/types.ts';

export interface SearchLimits {
  /** Typing has stopped after this long (US-37 AC1, AC2). */
  readonly pauseMs: number;
  /** The accounts that answer within it are shown together; a later one adds its own (§5). */
  readonly togetherMs: number;
  /** Cards of a kind, after grouping, and what each account is asked for (US-37 AC1). */
  readonly perKind: number;
  /** A longer text is cut before it is asked. */
  readonly maxQueryLength: number;
  /** Requests to the companion at once. */
  readonly accountsAtOnce: number;
  /**
   * After a search it didn't answer: the opened categories are searched, and it is not asked. The
   * same between two questions whether there is one (`AccountIndexesDeps.askCapabilities`).
   */
  readonly companionAwayMs: number;
  /** An older index is built again (US-37 AC3). */
  readonly indexMaxAgeMs: number;
  /** Between two questions about a build that runs. */
  readonly pollMs: number;
  /**
   * After this device stopped a build: the companion won't start it again before that. Its own five
   * minutes, and some seconds more.
   */
  readonly stoppedRestMs: number;
  /** What "about a minute" counts for a build that hasn't begun. */
  readonly usualBuildMs: number;
  /** "About a minute" is no longer true after this (US-37 AC3's 120 s). */
  readonly promiseMs: number;
  /** The companion ends a build by then: nothing is left to follow, or to stop. */
  readonly longestBuildMs: number;
}

// ---------------------------------------------------------------------------------------------
// What a screen shows
// ---------------------------------------------------------------------------------------------

/**
 * One title or one channel with its copies: a card of Movies and Series, or a row of grouped Live TV
 * (`GroupedChannel`), so the zap order of a list of channels is `zapEntriesOfRows`.
 *
 * Two things are the search's own. The first copy, which is shown, opened and played, is the best
 * match, and between equals the account in use's, then the saved order. The key is that copy's: the
 * same as long as the first copy is, so a held card keeps it (`placed`).
 */
export type SearchCard = TitleCard;

export type SearchCards = Readonly<Record<CatalogueKind, readonly SearchCard[]>>;

export interface SearchView {
  /**
   * The text these cards answer; '' while there is none. An older one than the field's stays, with
   * its cards, until the new one is answered.
   */
  readonly query: string;
  /** Best first (US-38 AC4), at most 50 of a kind. */
  readonly cards: SearchCards;
  /** An account hasn't answered yet: the thin bar after 500 ms, and no "No matches" (05 §4.10). */
  readonly busy: boolean;
  /** No account could answer: the first one's failure. The cards before it stay. */
  readonly error?: AppError;
}

/**
 * The status line under the field (05 §4.10), one sentence whatever the accounts; null when each of
 * them is searched whole. With `accountId` the sentence names that account, without it it counts.
 */
export type ScopeLine =
  /**
   * No account is searched whole, and an index is on its way: "in about a minute", or "in a few
   * minutes" for several of them, or for one that rests first because a film stopped it.
   */
  | { readonly say: 'soon'; readonly wait: 'a-minute' | 'minutes' }
  /** The same after `promiseMs`: what the build is doing, in place of a promise. */
  | { readonly say: 'late'; readonly step: IndexStatus['step'] }
  /** No account is searched whole, and nothing says when: refused, or the companion is away. */
  | { readonly say: 'limited' }
  /** The others are searched whole; these wait for their index, or have nothing to wait for. */
  | {
      readonly say: 'soon-for' | 'limited-for';
      readonly count: number;
      readonly accountId?: AccountId;
    };

// ---------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------

/** Search while its screen is open. */
export interface SearchVisit {
  readonly view: ReadableStore<SearchView>;
  readonly line: ReadableStore<ScopeLine | null>;
  /**
   * The field's text, at each change. It is asked `pauseMs` after the last change, and the search
   * before it is cancelled. A text without a word (spaces, a dash) asks nothing and empties the list
   * at once.
   */
  type(text: string): void;
  /** The keyboard's Search key, or OK: asks now what the pause would ask, or the same text again. */
  submit(): void;
  /**
   * The first `count` cards of a kind keep their places from now on, whatever arrives: those up to
   * the last one on screen once the person is among the results, 0 while the focus is in the field.
   * A new text starts at 0 again.
   */
  hold(kind: CatalogueKind, count: number): void;
  /** The screen goes. The running search is cancelled, no other build is asked for (§4). */
  close(): void;
}

export interface SearchService {
  /**
   * The Search screen opens: the accounts' category lists are read, and indexes are asked for. One
   * visit at a time: another `open` closes the one before. `again` is the view of the visit that
   * Back returns to: it is there at once, and its text is asked again. The focus comes back on one of
   * its cards, so all of them are held from the first moment, until `hold` says how many or another
   * text is typed. What is no longer searched, or shown by its library, isn't among them.
   */
  open(again?: SearchView): SearchVisit;
  /** The root's stop, tests. */
  dispose(): void;
}

/** What the service is made of. */
export interface SearchServiceDeps {
  /** SessionService.accounts: the account in use, the saved order. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The saved records: each account's SourceKey, LibraryKey. */
  readonly account: (id: AccountId) => Account | undefined;
  /** All the accounts that take part, or the one in use (US-69). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  /** Whether channels are those of every account too (US-66 AC2). */
  readonly live: Pick<GroupedLiveSetting, 'enabled'>;
  /** Each library's visibility rule (ADR-0019 §2). */
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  /** Each account's category lists, which the exclusions are made from. */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  readonly indexes: AccountIndexes;
  readonly index: Pick<CompanionClient['index'], 'search'>;
  /** The fallback, in the data worker (`CatalogueRepository.searchCached`), under a `lookup` hold. */
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** The turns grouped Live TV and the film and series rails share: one pool, one limit. */
  readonly turns: Turns;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits?: Partial<SearchLimits>;
}

// ---------------------------------------------------------------------------------------------
// The accounts' indexes
// ---------------------------------------------------------------------------------------------

/** What is kept of an index, in its account's record (`Account.indexRef`), and goes with it. */
export type IndexRef = NonNullable<Account['indexRef']>;

/** Where an account's build stands, while Search is open. */
export type BuildPhase =
  /** Nothing to ask: its index is fresh, or its provider would refuse the build. */
  | { readonly at: 'rest' }
  /** Its turn comes, not before `from`. */
  | { readonly at: 'waiting'; readonly from: number }
  | {
      readonly at: 'running';
      readonly indexId: IndexId;
      readonly step?: IndexStatus['step'];
      /** When this device first heard of it. */
      readonly since: number;
      /** When to ask how it goes. */
      readonly askAt: number;
    }
  /** Not asked for again while Search is open. Without `error`: another screen stopped it. */
  | {
      readonly at: 'gave-up';
      readonly error?: ErrorCode;
      /** `ensure` was sent and got no answer: the companion may have started the build all the same. */
      readonly mayHaveStarted?: true;
      /** Not started: the provider's server had its build of the day, for this long still (`onceADay`). */
      readonly dayLeftMs?: number;
    };

/** One account of a plan. */
export interface PlannedBuild {
  readonly accountId: AccountId;
  readonly phase: BuildPhase;
  /** Its index was gone once, and was asked for again. Not a second time. */
  readonly askedAgain: boolean;
  /**
   * This device stopped its build, which the companion won't start again before then. It is asked for
   * all the same, once: the build may have been over, or nearly.
   */
  readonly restsUntil?: number;
}

/** Whose index is asked for, in this order, one at a time: the account in use first. */
export type BuildPlan = readonly PlannedBuild[];

/**
 * The screens that ask for builds: Search (OD-23 item 2), a smart category (OD-27), and Movies or Series
 * with Salon's own categories (OD-30; ../salon/section-builds.ts says which accounts, once a day).
 */
export type IndexScreen = 'search' | 'smart' | 'section';

interface FollowOptions {
  /** Default: Search. */
  readonly by?: IndexScreen;
  /**
   * Those whose index can't answer what this screen asks, a filter for example (a file of format 1):
   * a build is asked for as if there were none. Nothing is forgotten: the search goes on with it.
   */
  readonly without?: ReadonlySet<AccountId>;
}

/**
 * The saved accounts' indexes: which there are, and the one place that asks the companion to build,
 * follow and stop one. Made once, at the first visit, and kept for the app's life: a build asked for
 * by a visit that is over still has to be stopped when a film starts.
 *
 * Two screens ask, by the same rules: Search as soon as it opens, and a smart category whose list has
 * stayed on screen (US-64). Below, "Search is open" is said of either.
 */
export interface AccountIndexes {
  /**
   * False: no companion, or none that searches (`features.searchIndex`). It can turn true while
   * Search is open (`askCapabilities`), and the builds are asked for from then on. It never turns
   * false again: that the companion is away is seen by the search (`CoverageFacts.unanswered`).
   */
  readonly available: ReadableStore<boolean>;
  /** The builds of the visit that is open; empty without one. */
  readonly plan: ReadableStore<BuildPlan>;
  /** The index to search, fresh or not; null: the account has none. */
  refOf(id: AccountId): IndexRef | null;
  /**
   * An account without an index may still have one: it takes part, its source can be indexed, and the last
   * build that was asked for in this session wasn't refused. So "still sorting" is true of it (US-75).
   */
  canBeMade(id: AccountId): boolean;
  /**
   * Search opens: asks for what is missing or old among these accounts, one after another. Never
   * while something plays here. Again before `leave`: the accounts searched have changed. What is
   * known of those that stay is kept, so a build that was refused isn't asked for a second time.
   * One screen at a time: when the other one follows, that is a new opening.
   */
  follow(ids: readonly AccountId[], options?: FollowOptions): void;
  /**
   * Search closes: asks for nothing more. The build that runs goes on. Nothing happens when the
   * other screen has followed since: a screen may open before the one it replaces has closed.
   */
  leave(by?: IndexScreen): void;
  /**
   * Asks how the known indexes of these accounts are, one after another, and starts nothing: another
   * device may have built one since (`refOf`). Gives the accounts whose build runs now. Rejects when the
   * companion doesn't answer.
   */
  look(ids: readonly AccountId[]): Promise<ReadonlySet<AccountId>>;
  /** A search answered 404: that index is gone. Forgets it, and asks for a build if one is followed. */
  gone(id: AccountId, indexId: IndexId): void;
  dispose(): void;
}

export interface AccountIndexesDeps {
  readonly index: Pick<CompanionClient['index'], 'ensure' | 'status' | 'cancel'>;
  readonly capabilities: CompanionClient['capabilities'];
  /**
   * Asks `/capabilities` again (`CompanionClientLite.start`): the answer is in `capabilities`, and
   * it never rejects. Called while that is null: when Search opens, then `companionAwayMs` after
   * each answer until Search closes (DESIGN.md §4).
   */
  readonly askCapabilities: () => Promise<void>;
  /** SessionService.accounts: no build for an account that takes no part (ADR-0020 §1.5). */
  readonly accounts: SessionService['accounts'];
  readonly account: (id: AccountId) => Account | undefined;
  /**
   * Writes an account's `indexRef`, or takes it away: `AccountServices.keepIndexRef`. `loginAt`
   * (`Clock.monotonic`): when the login that index was asked with was read.
   */
  readonly keep: (id: AccountId, ref: IndexRef | null, loginAt: number) => Promise<void>;
  /** Read for `ensure`, and let go when it is sent. */
  readonly secrets: Pick<SecretStore, 'get'>;
  /** PlaybackController.state: no build beside a stream (AGENTS.md rule 4). */
  readonly playback: ReadableStore<PlaybackState>;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits?: Partial<SearchLimits>;
}
