// Several accounts together (ADR-0020 §1, §2.4, §4, §9, §10.4, §12; OD-14 item 4, OD-11 item 2,
// OD-15): the session pool, the source finder, grouped Live TV, the account chooser's view and
// another account's catalogue. L3's own shapes (core/app, not contracts). DESIGN PR
// (ADR-0020-SOURCES): the interfaces, their dependencies and their specifications
// (sources.test.ts); the implementations are round 13's `CORE-19a` (pool), `CORE-19c` (finder),
// round 14's `CORE-19d` (grouped Live TV, in two parts: `CORE-19d1` the groups, the rows and hide;
// `CORE-19d2` the setting on its own, favourites across libraries, now/next by account and every
// server's content languages), `CORE-19e` (the view, `AccountCatalogues`) and `CORE-19f` (the
// grouped film and series rails, on what grouped Live TV shares).
//
// Keys: sessions, lookups and connection facts by AccountId (two subscriptions on one host share a
// SourceKey); library records by each account's LibraryKey, as now (OD-11 item 3).
// Privacy (ADR-0020 §1.3): nothing here holds a secret, a stream URL, a host or a nickname; screens
// read nicknames from SessionService.accounts, and so does the source switch's list
// (`GroupedTitles.sources`) at each call. Logs carry purposes, states and codes only.
import type {
  Account,
  AccountId,
  AppError,
  CatalogueKind,
  Category,
  ItemKey,
  ItemSummary,
  LangTag,
  LibraryKey,
  OperationId,
  Programme,
} from '../../domain/index.ts';
import type { MatchingRules, MatchLevel } from '../../domain/matching/types.ts';
import type { DataClient, LoadOpts } from '../../data/index.ts';
import type {
  Clock,
  Db,
  Logger,
  PlaybackState,
  ReadableStore,
  RequestPriority,
  SearchRequest,
  SearchResults,
  SecretStore,
  SourceCapabilities,
  Unsubscribe,
} from '../../ports/index.ts';
import type { AccountView, Countdown, SessionService } from '../accounts/types.ts';
import type { CatalogueService } from '../catalogue.ts';
import type { ContentLanguageService, LanguageRecords } from '../languages/types.ts';
import type { LibraryStore } from '../library/library-repository.ts';
import type { LibraryService } from '../library/service-types.ts';
import type { ActiveAccount } from '../catalogue-service.ts';

// ---------------------------------------------------------------------------------------------
// The session pool (ADR-0020 §1; CORE-19a)
// ---------------------------------------------------------------------------------------------

/**
 * Why a session is held (ADR-0020 §1.1):
 * - `active`: the account in use (SessionService); released at a switch, and then it closes at
 *   once unless another hold remains;
 * - `play`: another account than the active one plays (a copy, a grouped Live TV row, a zap across
 *   accounts); taken by `PlayHolds` alone, before each resolve; never closed for a limit;
 * - `lookup`: the finder reads it, or a screen follows its lists; closes 10 min after its last use;
 * - `read`: one call of the lists of several accounts, or of a page of another account: as `lookup`,
 *   but while it runs the session is neither closed for the limit nor counted in it, or accounts that
 *   are slow would have their calls cut off and sent again (§1.6). The callers bound them (`Turns`);
 * - `maintenance`: a short job (AccountService's clear cache); closes at once after it.
 */
export const HOLD_PURPOSES = ['active', 'play', 'lookup', 'read', 'maintenance'] as const;
export type HoldPurpose = (typeof HOLD_PURPOSES)[number];

/** One hold on an account's data session. */
export interface SessionHold {
  readonly accountId: AccountId;
  readonly purpose: HoldPurpose;
  /** The open's answer, shared by every hold of the account. */
  readonly capabilities: SourceCapabilities;
  /**
   * Aborted when the session closes under the hold: the account was removed or replaced, Remove
   * all accounts, Reset. A holder stops its work and holds again if it still needs the account.
   */
  readonly ended: AbortSignal;
  /** Lets this hold go; later calls do nothing. The idle delay counts from the last release. */
  release(): void;
}

/**
 * The one owner of the saved accounts' data sessions (ADR-0020 §1.1): the only caller of
 * `DataClient.openSession` and `closeSession` for them (the page session, with no saved account,
 * keeps its own). SessionService, AccountService, the finder, grouped Live TV and `PlayHolds` take
 * holds instead.
 */
export interface SourceSessionPool {
  /**
   * A hold on the account's session, opened first when needed with the secrets read from the
   * SecretStore (never kept here after the open). Concurrent holds of one account share one open.
   * Rejects with an AppFailure, op `op`: UNKNOWN (no such account, or one being removed),
   * STORAGE_LOST (its secrets are gone), or the open's own failure.
   */
  hold(accountId: AccountId, purpose: HoldPurpose, op: OperationId): Promise<SessionHold>;
  /** The accounts whose session is open now, in no order (Diagnostics, tests). */
  readonly open: ReadableStore<readonly AccountId[]>;
  /** Closes the account's session at once and ends its holds: the account was removed or replaced. */
  drop(accountId: AccountId): Promise<void>;
  /** Closes every session: Remove all accounts, Reset. */
  dropAll(): Promise<void>;
  /**
   * Refuses every hold of these accounts (UNKNOWN) until the returned function is called: a
   * removal calls it before it drops them and lets go once their secrets and records are gone (or
   * the removal failed), so no hold opens a removed account's session again (ADR-0020 §1.4). It
   * closes nothing by itself. For AccountService alone, whose changes run one at a time.
   */
  refuse(accountIds: readonly AccountId[]): () => void;
  /** Stops the idle timers (the root's stop, tests). Open sessions stay as they are. */
  dispose(): void;
}

/** ADR-0020 §1.4. */
export interface PoolLimits {
  /** Sessions held only by `lookup` besides the active one; past it, the least recently used closes. */
  readonly maxLookupSessions: number;
  /** A `lookup` or `play` session closes this long after its last hold went. */
  readonly idleCloseMs: number;
}

export interface SourceSessionPoolDeps {
  readonly data: Pick<DataClient, 'openSession' | 'closeSession'>;
  readonly secrets: Pick<SecretStore, 'get'>;
  /** The saved account records (`AccountState` in core/app/accounts): config, keys, source type. */
  readonly account: (id: AccountId) => Account | undefined;
  readonly clock: Clock;
  readonly log: Logger;
  /** Tests pass smaller ones; default `POOL_LIMITS`. */
  readonly limits?: Partial<PoolLimits>;
}

/**
 * The one owner of `play` holds (ADR-0020 §1.1; CORE-19a): the composition root passes `resolver`
 * to the PlaybackController as its `resolver` dep (L7's `PlaybackResolver`, the same Pick). Before
 * every `resolvePlayback` for an account that isn't the active one, whatever started it (a copy, a
 * grouped Live TV row, a zap or previous channel across accounts, US-24's tries, a reopen, the busy
 * retry, Try again, an external player), it takes a `play` hold on that account, so a session the
 * idle delay or the limit closed opens again first: the worker answers a call for a closed session
 * with UNKNOWN. One hold at a time, for the account playing; the other-sources policy and grouped
 * Live TV take no `play` hold of their own.
 */
export interface PlayHolds {
  /**
   * Holds, then resolves. A hold that fails (STORAGE_LOST, UNKNOWN for a removed account, the
   * open's failure) rejects the resolve with that AppFailure, op `play`: the controller's resolve
   * failure path.
   */
  readonly resolver: Pick<DataClient, 'resolvePlayback'>;
  /**
   * Lets the hold go when playback leaves its account: the state `idle`, or a context of another
   * account; `failed` on that account keeps it (Try again). The root calls it once, with the
   * controller's state (the controller is made after this).
   */
  follow(state: ReadableStore<PlaybackState>): Unsubscribe;
  /** Releases the hold and stops following (the root's stop, tests). */
  dispose(): void;
}

export interface PlayHoldsDeps {
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'resolvePlayback'>;
  /**
   * The account in use, whose `active` hold keeps its session already: its id only once that hold
   * has opened, null while a switch runs. A resolve for any other account, or while it is null,
   * takes a `play` hold (on an open session that opens nothing). A switch stops playback first
   * (03 §4.9), so no resolve should run during one.
   */
  readonly activeId: ReadableStore<AccountId | null>;
  readonly log: Logger;
}

// ---------------------------------------------------------------------------------------------
// The source finder (ADR-0020 §2.4, §2.5; CORE-19c)
// ---------------------------------------------------------------------------------------------

/** What the person chose: the item to find in the household's other accounts. */
export interface FindOrigin {
  readonly accountId: AccountId;
  /** A channel, a film, or an episode (then `episode` says where it sits). */
  readonly item: ItemSummary;
  /** An episode's series and place; the series' summary is read from the origin's cached detail. */
  readonly episode?: {
    readonly seriesId: string;
    readonly season: number;
    readonly number: number;
  };
}

/** Another account's copy of the origin: what a PlayContext needs, in that account. */
export interface SourceCandidate {
  readonly accountId: AccountId;
  readonly item: ItemSummary;
  /** Under the copy's own account library. */
  readonly itemKey: ItemKey;
  readonly level: MatchLevel;
  /** The tags of the category it was found in: the PlayContext's `langHint`. */
  readonly langHint: readonly LangTag[];
  /** An episode's series, in the copy's account. */
  readonly seriesId?: string;
}

/**
 * One account's answer, as the manual list shows it (ADR-0020 §3.7). Why an account is left out:
 * its last status (`expired`, `disabled`: banned or disabled), or its secrets are gone.
 */
export type AccountSearch =
  | { readonly state: 'waiting'; readonly accountId: AccountId }
  | { readonly state: 'looking'; readonly accountId: AccountId }
  | {
      readonly state: 'found';
      readonly accountId: AccountId;
      /** Best level first, then the order its category or its index gives; never empty. */
      readonly candidates: readonly SourceCandidate[];
    }
  | {
      readonly state: 'not-found';
      readonly accountId: AccountId;
      /**
       * Only a part of the account was looked at, so it may have a copy all the same (CORE-21; a channel
       * too since CORE-21c): it has no index; its index is old, didn't answer, gave as many titles as an
       * answer holds, or has the title in a category that isn't on the account's list; or it has several
       * series of this title, and only the best was looked in for the episode.
       */
      readonly partly?: true;
    }
  | {
      readonly state: 'skipped';
      readonly accountId: AccountId;
      readonly why: 'expired' | 'disabled' | 'no-secrets';
    }
  | { readonly state: 'too-large'; readonly accountId: AccountId }
  | { readonly state: 'failed'; readonly accountId: AccountId; readonly error: AppError };

export interface FindOpts {
  /**
   * `first` (automatic): it ends `betterMs` after the first exact candidate, in time for a better one,
   * and at once when that one was known already. `all` (Ask me, the manual list): every account.
   */
  readonly mode: 'first' | 'all';
  /** A zap, Back or a newer play aborts the run; nothing is requested after. */
  readonly signal?: AbortSignal;
  /** Default `visible`: what a person opens meanwhile goes first. */
  readonly priority?: RequestPriority;
  /**
   * What this lookup is for, the same object in each one of the same failure: an account that didn't
   * answer one of them, in a whole turn, isn't asked by the next ones (CORE-21b).
   */
  readonly failure?: object;
  /** Left out besides the origin's account: already tried, or busy (the policy decides). */
  readonly exclude?: readonly AccountId[];
  /**
   * Accounts whose server has just refused the item: the others on the same servers are looked in
   * last, because they would play the same stream (CORE-21). The rows keep the saved order.
   */
  readonly refused?: readonly AccountId[];
  /**
   * Nobody opened this lookup: an account that didn't answer, or refused, in the last `silentMs` isn't
   * asked again, and its row is that failure (CORE-21); and a copy counts only when its account has
   * answered within `freshMs`, because an index knows the films of an account that is dead too
   * (CORE-21b). A list that a person opens asks everyone, and shows what is known at once.
   */
  readonly skipSilent?: true;
}

/** One find, as it goes. */
export interface FindRun {
  /** Every taking-part account but the origin's, in saved order, each with its state. */
  readonly results: ReadableStore<readonly AccountSearch[]>;
  /** The final rows. Never rejects: an account's failure is its `failed` row. */
  readonly done: Promise<readonly AccountSearch[]>;
}

/**
 * The bounded lookup (ADR-0020 §2.4): one question to each account's index on the home server (CORE-21;
 * for a channel too since CORE-21c); then per account that may have it, server by server (CORE-21b),
 * its category list of the kind; without an answer from an index, at most `maxCategoriesPerAccount`
 * categories whose key equals one of the origin's categories' keys; and for an episode the series'
 * detail. Never `listAllItems`, never another category.
 */
export interface SourceFinder {
  find(origin: FindOrigin, o: FindOpts): FindRun;
  /** Drops the remembered results of one account (removed, replaced) or of all. */
  forget(accountId?: AccountId): void;
}

/** ADR-0020 §2.4, §2.5. */
export interface FinderLimits {
  readonly maxCategoriesPerAccount: number;
  /**
   * A channel's copies in one account, the surest first: a whole account may have dozens of its name. More
   * only from a list of the same name.
   */
  readonly maxChannelCopies: number;
  /** Servers asked side by side by all its lookups, one account at a time on each; fewer beside a picture. */
  readonly servers: number;
  readonly serversBesidePicture: number;
  /** How long the providers wait for what the indexes say. */
  readonly indexMs: number;
  /**
   * `LoadOpts.answerWithinMs` while others wait for a turn: one that hasn't begun to answer by then lets
   * them go first, and is asked again last.
   */
  readonly lateMs: number;
  /** `LoadOpts.answerWithinMs` otherwise: one that hasn't begun to answer by then doesn't answer. */
  readonly answerMs: number;
  /** `first`: the time that a sure copy leaves for a better one. */
  readonly betterMs: number;
  /** An account that has answered within this is alive (`FindOpts.skipSilent`). */
  readonly freshMs: number;
  /** Results remembered in memory (found, not found, too large). */
  readonly maxResults: number;
  /** How long a result is kept: the contents TTL, unless the account's categories change first. */
  readonly resultTtlMs: number;
  /** How long an account that didn't answer is left alone (`FindOpts.skipSilent`). */
  readonly silentMs: number;
}

/**
 * The accounts' indexes on the home server, as the finder asks them (CORE-21; ADR-0011 §2):
 * `createTitleIndex` of core/app/search. It never asks for a build (OD-23, OD-27).
 */
export interface TitleIndex {
  /** The index it would ask for the account; null: none is known, or no companion searches. */
  refOf(id: AccountId): Account['indexRef'] | null;
  /**
   * `no-index` and `unanswered`: the account's categories have to answer. Never rejects; what it says
   * once `signal` has aborted means nothing.
   */
  search(
    id: AccountId,
    request: SearchRequest,
    signal: AbortSignal,
  ): Promise<SearchResults | 'no-index' | 'unanswered'>;
}

export interface SourceFinderDeps {
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** SessionService.accounts: the order, the last status and the countdown of each account. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The saved account records (CORE-19c): each copy's `itemKey` is under its account's library. */
  readonly account: (id: AccountId) => Account | undefined;
  /**
   * What a library shows (`LibraryLanguages.of`): a copy of a category it hides is no source (US-63;
   * CORE-20). Absent, or null while the libraries' choices aren't loaded: nothing is left out of the
   * categories, and no index is asked, because nobody could say what to leave out of its answer.
   */
  readonly choices?: (libraryKey: LibraryKey) => Pick<LibraryChoices, 'ready' | 'state'> | null;
  /** Absent: the categories alone, as without a companion. */
  readonly index?: TitleIndex;
  /** What plays or starts on this screen (CORE-21b). Absent: nothing does. */
  readonly playback?: ReadableStore<Pick<PlaybackState, 's'>>;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits?: Partial<FinderLimits>;
  readonly rules?: MatchingRules;
}

// ---------------------------------------------------------------------------------------------
// The account chooser's view (ADR-0020 §1.5, §9, §10.4; OD-15; CORE-19e)
// ---------------------------------------------------------------------------------------------

/**
 * What the screens show with two or more saved accounts (ADR-0020 §9.1): `all`, every taking-part
 * account together (the default, OD-15 item 1), or `one`, the account in use alone, as the app
 * did before ADR-0020. `one` names no account: it is the account in use (the account whose
 * `active` hold is open), so the stored setting holds no AccountId.
 */
export const ACCOUNTS_VIEWS = ['all', 'one'] as const;
export type AccountsViewMode = (typeof ACCOUNTS_VIEWS)[number];

/** The header's expiry chip under "All accounts" (ADR-0020 §9.6; 05 §4.4). */
export interface ExpiryChipFact {
  readonly accountId: AccountId;
  /** Within 7 days and not run out, by that provider's clock (US-09 AC3). */
  readonly countdown: Countdown & { readonly band: 'week' | 'warning' | 'danger' };
}

/**
 * One of Home's banners under "All accounts" (ADR-0020 §9.6; 05 §4.5): `expired`, the account in
 * use has expired (US-07 AC3: its countdown ran out, or its provider says so); `expiring`, the
 * taking-part account that expires soonest, under 6 h (US-09 AC4).
 */
export type ExpiryBannerFact =
  | { readonly kind: 'expired'; readonly accountId: AccountId }
  | {
      readonly kind: 'expiring';
      readonly accountId: AccountId;
      readonly countdown: Countdown & { readonly band: 'warning' | 'danger' };
    };

/** The expiry facts across the taking-part accounts (ADR-0020 §9.6), for "All accounts". */
export interface AccountsExpiry {
  /** The taking-part account that expires soonest within 7 days; null when none does. */
  readonly chip: ExpiryChipFact | null;
  /**
   * At most two, most urgent first: the account in use's when it has expired, then the soonest
   * taking-part account under 6 h. Each names its account; the screen offers Replace for it.
   */
  readonly banners: readonly ExpiryBannerFact[];
}

/**
 * The account chooser's model (ADR-0020 §9; 03 §3.5 `accounts.view`, `accounts.takingPart`): the
 * view, who takes part, what each choice in the chooser does, the account a library record plays
 * from (§10.4) and the expiry facts across accounts (§9.6). Holds no secret, host or nickname:
 * screens read nicknames from SessionService.accounts.
 */
export interface AccountsView {
  /**
   * The device `Setting` `accounts.view` (03 §5.2), `all` until one is stored. Kept on the device
   * across reloads, never in a route or the library. With one saved account it stays stored and
   * acts again when a second account is added (§9.7): screens read `together`.
   */
  readonly view: ReadableStore<AccountsViewMode>;
  /**
   * The accounts that take part (§1.5): every saved account but one whose last status is expired,
   * banned or disabled, or whose countdown has run out (`unknown` takes part, OD-10). The account
   * in use first, then the saved order (US-06).
   */
  readonly takingPart: ReadableStore<readonly AccountId[]>;
  /**
   * The screens show the accounts that take part: the view `all`, and two or more of them, or one alone
   * while the account in use has ended (§4.1, §9.7, §10.1; ./taking-part.ts `areTogether`). False: the
   * account in use's screens, exactly as before ADR-0020; always with one saved account. Whether copies
   * are joined on one card is `joinsCopies`'.
   */
  readonly together: ReadableStore<boolean>;
  /** §9.6: the header chip and Home's banners under "All accounts". */
  readonly expiry: ReadableStore<AccountsExpiry>;
  /**
   * Applies at once, then stores; a failed write puts the stored view back (a newer `setView`
   * stays) and rejects, op `save-settings`.
   */
  setView(view: AccountsViewMode): Promise<void>;
  /**
   * Choosing an account in the chooser (§9.3): shows it alone and makes it the account in use.
   * When it isn't the account in use already, US-07's switch first (`SessionService.activate`:
   * playback stops first), then the view `one`; a switch that fails rejects (op `switch-account`)
   * and keeps the view. When it is, nothing switches and playback goes on: only the view changes.
   *
   * The last choice wins: switches run one after another, and one that ends after a newer
   * `chooseAccount`, `chooseAll` or `setView` changes no view (it still resolves). When the new
   * account's session doesn't open, `SessionService.activate` leaves no account in use: the
   * composition root passes an `activate` that brings the account before back, then rejects
   * (US-69a, as `SavedAccounts.activate` does in apps/web/src/session.ts).
   */
  chooseAccount(id: AccountId): Promise<void>;
  /** Choosing "All accounts" (§9.3): the view `all`. Nothing switches, no session closes, playback goes on. */
  chooseAll(): Promise<void>;
  /**
   * The Accounts manager's "Use this account" (§9.3): makes the account the account in use (US-07's
   * switch) and keeps the view; under "All accounts" its channels and films then come first.
   */
  use(id: AccountId): Promise<void>;
  /**
   * The account a library record opens or plays from (§10.4), by the record's library. Together:
   * the account in use when it takes part and its library is the record's, else the first
   * taking-part account in saved order on that library, else null (every account of that library is
   * out: no card). Not together: the account in use when its library is the record's, whatever its status (as before
   * ADR-0020), else null.
   */
  playsFrom(libraryKey: LibraryKey): AccountId | null;
}

/** What the composition root holds. */
export interface AccountsViewHandle extends AccountsView {
  /**
   * Reads the stored view (salon-library open); a `setView` made meanwhile wins. A stored value
   * that isn't a view is ignored (`all`). Never rejects: a failed read logs its code.
   */
  load(): Promise<void>;
}

export interface AccountsViewDeps {
  /**
   * The saved accounts in saved order, the account in use (`isActive`), and US-07's switch: queued,
   * and it stops nothing when the account is already in use (SessionService's own).
   */
  readonly session: Pick<SessionService, 'accounts' | 'activate'>;
  /** The saved account records: each account's LibraryKey (`AccountView` carries none). */
  readonly account: (id: AccountId) => Account | undefined;
  /** `salon-library`, for the `accounts.view` Setting record. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
}

// ---------------------------------------------------------------------------------------------
// Another account's catalogue on a screen (ADR-0020 §12.1; CORE-19e)
// ---------------------------------------------------------------------------------------------

/**
 * Any saved account's catalogue reader, of CatalogueService's shape (ADR-0020 §12.1): Home's cards
 * across accounts, the detail and series pages and the next episode of another account's item.
 * CatalogueService (frozen) still follows only the account in use.
 */
export interface AccountCatalogues {
  /**
   * The reader of `accountId`, the same object at each call. It stays that account's across a
   * switch, decided at each call: while the account is the account in use, each call is
   * CatalogueService's (so its rule holds: a call still waiting when the account in use changes
   * rejects with UNKNOWN); for another account, `DataClient.catalogue(accountId)` under a `lookup`
   * hold, released when the call settles (the pool's idle delay keeps the session between calls).
   * `onRevalidated` gives that account's events only, under a `lookup` hold while the account
   * isn't the account in use. Rejections are AppFailures with the method's op: STORAGE_LOST,
   * UNKNOWN (no such account, or an aborted call), or the call's own.
   */
  of(accountId: AccountId): CatalogueService;
  /** Lets every subscription's hold go and stops following the stores (the root's stop, tests). */
  dispose(): void;
}

export interface AccountCataloguesDeps {
  /** The account in use's catalogue (CORE-10), which follows `active`. */
  readonly catalogue: CatalogueService;
  /** SessionService.active: the account CatalogueService follows. */
  readonly active: ReadableStore<ActiveAccount | null>;
  /** The account whose `active` hold is open, null during a switch (`AccountServices.activeId`). */
  readonly activeId: ReadableStore<AccountId | null>;
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** SessionService.accounts: a subscription holds only a saved account. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly log: Logger;
}

// ---------------------------------------------------------------------------------------------
// Each library's content-language choices (ADR-0020 §4.3, §4.4; CORE-19d)
// ---------------------------------------------------------------------------------------------

/**
 * One library's choices, whole: the rule, the switches, the overrides, the review list and Reset to
 * automatic, each on that library alone. Who ends it is `LibraryLanguages`.
 */
export type LibraryChoices = Omit<ContentLanguageService, 'dispose'>;

/** One server among the saved accounts: an entry of Settings → Content languages' chooser (US-68). */
export interface SavedLibrary {
  readonly libraryKey: LibraryKey;
  /**
   * Every saved account on it, one that takes no part included, in saved order (US-06). Their
   * nicknames name the entry ("Trial Monday · Backup", 05 §4.17), never the server's address.
   */
  readonly accountIds: readonly [AccountId, ...AccountId[]];
  /**
   * The account whose category lists its review list shows (`AccountCatalogues.of`): the account in
   * use when it is on this library, else the first that takes part, else the first.
   */
  readonly readFrom: AccountId;
}

/**
 * The household's choices of any library (ADR-0019 §3: they belong to a host, so accounts on one
 * server share them): the one place that reads and writes another library's, so grouped Live TV and
 * Settings never disagree.
 */
export interface LibraryLanguages {
  /**
   * The servers among the saved accounts, in the saved order of each one's first account (ADR-0020
   * §4.4). The chooser shows with two or more (US-68 AC1) and starts on the one whose `accountIds`
   * hold the account in use. A new value only when an entry changed, not at each status check.
   */
  readonly libraries: ReadableStore<readonly SavedLibrary[]>;
  /**
   * The choices of `libraryKey`: the app's own ContentLanguageService while the account in use is on
   * that library, else one kept here. Ask again at each use: a switch moves a library from one to
   * the other. Its `review` reads the category lists of the library's `readFrom`.
   */
  of(libraryKey: LibraryKey): LibraryChoices;
  /** The choices of one of the libraries changed, once they were read. */
  onChanged(listener: () => void): Unsubscribe;
  /** Stops following the app's service and the accounts' own (the root's stop, tests). */
  dispose(): void;
}

export interface LibraryLanguagesDeps {
  /** The app's: the choices of the library of the account in use (CORE-18b). */
  readonly languages: ContentLanguageService;
  readonly library: LanguageRecords;
  /** SessionService.accounts: the saved accounts in saved order, and the one in use. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The saved account records: each account's LibraryKey. */
  readonly account: (id: AccountId) => Account | undefined;
  /** The category lists of a review list (`LibraryChoices.review`), of any saved account. */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  readonly clock: Clock;
  readonly log: Logger;
}

// ---------------------------------------------------------------------------------------------
// "Live TV from every account" (ADR-0020 §4.1; CORE-19d)
// ---------------------------------------------------------------------------------------------

/**
 * The setting `live.allAccounts` and what it makes Live TV show, apart from `GroupedLive`: Settings
 * → Accounts (US-66 AC2) and the choice between the two Live TVs need it before, and without, the
 * lists themselves, which a lazy chunk brings.
 */
export interface GroupedLiveSetting {
  /** The setting itself (Settings → Accounts, shown with two or more saved accounts): on by default. */
  readonly setting: ReadableStore<boolean>;
  /**
   * Live TV is grouped (ADR-0020 §4.1): AccountsView's `together` and the setting on. The setting says
   * nothing while one account alone takes part: there, another one than the account in use, which has
   * ended, has its channels here. Otherwise Live TV is CatalogueService's.
   */
  readonly enabled: ReadableStore<boolean>;
  /**
   * Whose lists Live TV shows, so whose its focus memory is (ADR-0020 §9.8; 05 §5.5): `all` while
   * it is grouped, else the account in use; null with none. What was remembered under another value
   * is dropped: an entry's key is no category's ID, and another account's IDs are other categories.
   * The account in use may change under `all`: the entries and their keys stay.
   */
  readonly shows: ReadableStore<AccountId | 'all' | null>;
  /**
   * Applies at once, then stores it; a failed write puts the stored value back (a newer choice
   * stays) and rejects, op `save-settings`.
   */
  setSetting(on: boolean): Promise<void>;
  /**
   * Reads the stored setting (salon-library open); a `setSetting` made meanwhile wins. A stored
   * value that isn't a boolean is ignored (on). Never rejects: a failed read logs its code.
   */
  load(): Promise<void>;
}

export interface GroupedLiveSettingDeps {
  /** AccountsView (CORE-19e). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  /** SessionService.accounts: the account in use. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** `salon-library`, for the `live.allAccounts` Setting record. */
  readonly db: Pick<Db, 'get' | 'put'>;
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

// ---------------------------------------------------------------------------------------------
// The lists of a kind over several accounts (ADR-0020 §4.2 to §4.5, §11.1; CORE-19d, CORE-19f):
// what grouped Live TV and the grouped film and series rails share
// ---------------------------------------------------------------------------------------------

/** One account's category inside a rail entry. */
export interface CategoryGroupMember {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly category: Category;
  /** Under its own library's rules (ADR-0019 §2): adult switch, override, tags and selection. */
  readonly visible: boolean;
}

/** One rail entry: the categories of every account that share a category key (ADR-0020 §2.1). */
export interface CategoryGroup {
  /**
   * The entry's ID and the focus memory's key: the category key, or for a category without one
   * (never grouped) a key of its own.
   */
  readonly key: string;
  /**
   * The first visible member's name, as its provider writes it: the account in use's when it shows.
   * That member names a Live TV entry's route too (ADR-0020 §12.2); Movies' and Series' name the
   * member the grid shows (`GroupedTitles.shown`).
   */
  readonly name: string;
  /**
   * The account in use first, then saved order; within an account, provider order. At least one is
   * visible; the hidden ones keep the entry's place, and give no channels, films or series.
   */
  readonly members: readonly CategoryGroupMember[];
}

/** Grouped Live TV's names of the two. */
export type LiveGroupMember = CategoryGroupMember;
export type LiveGroup = CategoryGroup;

/** An account left out of a list, said in a quiet line at its foot (ADR-0020 §4.5): one each. */
export interface GroupNote {
  readonly accountId: AccountId;
  /** CATEGORY_TOO_LARGE ("too big for this device") or any other failure ("didn't answer"). */
  readonly error: AppError;
}

export interface GroupedRail {
  /** Visible entries in rail order (ADR-0020 §4.2): the account in use's order first. */
  readonly groups: readonly CategoryGroup[];
  readonly notes: readonly GroupNote[];
}

export interface GroupedLoadOpts<T> extends LoadOpts {
  /**
   * What is in so far, each time an account answers while others are still awaited: in the order
   * of the final answer, so an earlier account's entries or rows may still come above. A provider
   * that is down takes 47 s to fail (03 §6.2: 4 tries of a category list): nobody waits for it.
   */
  readonly onPartial?: (soFar: T) => void;
}

/** An item of one account: what a screen needs to show it, open it and play it there. */
export interface AccountItem {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  /** Marked adult when its category is (US-49 AC1), as every list marks it. */
  readonly item: ItemSummary;
  readonly itemKey: ItemKey;
  /**
   * The tags of the category it was read from, or a favourite's saved ones: the PlayContext's
   * `langHint`.
   */
  readonly langHint: readonly LangTag[];
}

/** What changed behind a screen of one kind (`GroupedTitles.onChanged`). */
export type GroupedListChange =
  /**
   * A category list, a library's choices, or the accounts that take part: read the rail again, then
   * the entry shown, Favourites included (its members, or an adult switch, may have changed).
   */
  | { readonly what: 'rail' }
  /** One category's items: a screen that shows them reads them again. */
  | { readonly what: 'items'; readonly accountId: AccountId; readonly categoryId: string }
  /** What `favourites()` answers: a star on another screen, or a library's choices. */
  | { readonly what: 'favourites' };

/** What these lists use of the app's LibraryService. */
export type AppFavourites = Pick<
  LibraryService,
  'state' | 'ready' | 'favourites' | 'badges' | 'isFavourite' | 'setFavourite'
>;

/** The numbers of the turns (./limits.ts). */
export interface TurnLimits {
  /** After it an account being read gives its turn to the next, and goes on. */
  readonly lateMs: number;
  /** The most accounts being read, those that gave their turn up included. */
  readonly openAtMost: number;
}

/** Whose turn it is to be read, among the accounts of the grouped lists (./turns.ts). */
export interface Turns {
  /** Runs `work` in the account's turn. Resolves without running it when `signal` aborts first. */
  run(id: AccountId, signal: AbortSignal | undefined, work: () => Promise<void>): Promise<void>;
}

export interface GroupedListsDeps {
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** SessionService.accounts: when who takes part, or an account's server, may have changed. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** AccountsView (CORE-19e): who takes part, the account in use first. */
  readonly view: Pick<AccountsView, 'takingPart'>;
  /** Each account's library: overrides, content languages, adult switch. */
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  /** The app's: the favourites of the library of the account in use (CORE-11b). */
  readonly library: AppFavourites;
  /** The favourites of the other libraries (CORE-08), and what is stored there, by whichever service. */
  readonly records: Pick<LibraryStore, 'favourites' | 'setFavourite' | 'onStored'>;
  /**
   * The accounts' turns to be read (`createAccountTurns`): the same ones for grouped Live TV, Movies
   * and Series, or their reads close each other's sessions, the pool's limit being shared.
   */
  readonly turns: Turns;
  /** The saved account records: each account's LibraryKey. */
  readonly account: (id: AccountId) => Account | undefined;
  readonly clock: Clock;
  readonly log: Logger;
  readonly rules?: MatchingRules;
}

// ---------------------------------------------------------------------------------------------
// Grouped Live TV (ADR-0020 §4; CORE-19d)
// ---------------------------------------------------------------------------------------------

/** One account's copy of a channel in a row. Whether it is a favourite: `GroupedLive.starred`. */
export type ChannelSource = AccountItem;

/** One row: one channel and its sources (ADR-0020 §4.6). */
export interface GroupedChannel {
  /**
   * Unique in its list: the channel's item key (ADR-0020 §2.2) and its first source's language
   * facts. Another first source (an account that answered later) may change it: `rowHolding` finds
   * a remembered channel again.
   */
  readonly key: string;
  /**
   * The first plays first: the account in use's, then saved order; within an account, provider
   * order. Each is an `exact` match (ADR-0020 §2.3) of every other.
   */
  readonly sources: readonly [ChannelSource, ...ChannelSource[]];
}

export interface GroupedChannels {
  readonly rows: readonly GroupedChannel[];
  readonly notes: readonly GroupNote[];
}

/** What changed behind the screen (`GroupedLive.onChanged`). */
export type GroupedChange =
  /**
   * A category list, a library's choices, or the accounts that take part: read the rail again, then
   * the entry shown, Favourites included (its members, or an adult switch, may have changed).
   */
  | { readonly what: 'rail' }
  /** One category's channels: an entry that has it as a member reads its channels again. */
  | { readonly what: 'channels'; readonly accountId: AccountId; readonly categoryId: string }
  /** What `favourites()` answers: a star here or on another screen, or a library's choices. */
  | { readonly what: 'favourites' };

/**
 * What the Live TV screen model uses in grouped mode; the plain mode keeps CatalogueService. Every
 * call answers whatever `GroupedLiveSetting.enabled` says: the screens decide what they show.
 */
export interface GroupedLive {
  /**
   * The rail: each taking-part account's live category list, side by side, at most
   * `PoolLimits.maxLookupSessions` accounts at once (`GroupedListsDeps.turns`). Cached lists at once,
   * revalidated behind (`onChanged`). Rejects when aborted, and with the first account's failure
   * when none answered; an account that failed is a note otherwise.
   */
  rail(o?: GroupedLoadOpts<GroupedRail>): Promise<GroupedRail>;
  /**
   * One entry's rows: its visible members' channels, one category per account at a time, the
   * accounts side by side, in the `visible` lane unless `o` names another. Rejects as `rail` does:
   * with the first member's failure when none gave its channels.
   */
  channels(group: LiveGroup, o?: GroupedLoadOpts<GroupedChannels>): Promise<GroupedChannels>;
  /**
   * The Favourites entry's rows, and Home's favourite channels under "All accounts" (ADR-0020 §4.7,
   * §10.2): the live favourites of every taking-part account's library, each shown or not by its
   * own library's choices, merged as `channels` merges. Library by library, the account in use's
   * first; within one, in the order they were added (US-25 AC2). A library is read once, whatever
   * its number of accounts, and its records play from the account in use when it is on that library,
   * else from the first that takes part (§10.4). No catalogue request. Never rejects: a library
   * that couldn't be read is logged and gives nothing.
   */
  favourites(): Promise<readonly GroupedChannel[]>;
  /**
   * Whether a row is a favourite: one of its sources is (ADR-0020 §4.7). A new function each time a
   * star changed, so a list draws its stars again without reading its channels again. It knows
   * every library whose rows `channels` or `favourites` gave.
   */
  readonly starred: ReadableStore<(row: GroupedChannel) => boolean>;
  /**
   * The star (ADR-0020 §4.7). On: the first source's favourite, in its own library. Off: every
   * source's, each in its own. `starred` says so at once; once it is stored, one `onChanged` if
   * `favourites()` changed. Rejects with the first write that failed (op `save-library`): that
   * source's star is back as it was, the others stay changed.
   */
  setFavourite(row: GroupedChannel, on: boolean): Promise<void>;
  /**
   * Hide: a `hide` override for every visible member, each in its own library (ADR-0020 §4.4), then
   * one `onChanged`. Rejects at the first write that fails (op `save-library`); the members hidden
   * before it stay hidden, the entry shows with the others.
   */
  hide(group: LiveGroup): Promise<void>;
  /**
   * Now/next of channels of one account (ADR-0020 §4.8), as `CatalogueRepository.nowNext` answers,
   * by the channel's ID in that account: for a row, its first source's. Through `AccountCatalogues`:
   * the account in use's open session, another's under a `lookup` hold; never the account in use's
   * catalogue with another provider's channel ID. It waits its turn like `rail` and `channels`, so a
   * row's lines never close a list's session. The banner over the video asks `AccountCatalogues`
   * itself (the composition root), so a live copy's shows now/next with grouped Live TV off too.
   */
  nowNext(
    accountId: AccountId,
    channels: readonly ItemSummary[],
    o?: { readonly signal?: AbortSignal },
  ): Promise<ReadonlyMap<string, readonly Programme[]>>;
  /** What the screen shows has changed. The accounts' lists are followed only while someone listens. */
  onChanged(listener: (change: GroupedChange) => void): Unsubscribe;
  dispose(): void;
}

export interface GroupedLiveDeps extends GroupedListsDeps {
  /** Now/next of any saved account (CORE-19e). */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
}

// ---------------------------------------------------------------------------------------------
// The grouped film and series rails (ADR-0020 §11.1 to §11.3; CORE-19f)
// ---------------------------------------------------------------------------------------------

/** The kinds whose sections show one account's category at a time under "All accounts". */
export type TitleKind = Exclude<CatalogueKind, 'live'>;

/** One row of the source switch, "Show this category from" (ADR-0020 §11.2; 05 §4.7). */
export interface CategorySource {
  readonly member: CategoryGroupMember;
  /** The account's nickname, as the Accounts manager shows it (US-10). */
  readonly nickname: string;
  /**
   * Its category's name, as its provider writes it, when the account has two or more in the entry:
   * the row reads "‹nickname› · ‹category›".
   */
  readonly category?: string;
  /** The one the grid shows: checked, and focused when the list opens. */
  readonly shown: boolean;
}

/**
 * Movies' or Series' lists over every taking-part account (ADR-0020 §11.1 to §11.3), one of these
 * per kind: one rail across the accounts, one account's grid at a time. The rail is grouped Live
 * TV's, from the same code. The screens are grouped while `AccountsView.together` says so (the view
 * `all`, two or more accounts taking part) and have no setting of their own; otherwise they keep
 * CatalogueService, as with one saved account. Every call answers whatever it says.
 */
export interface GroupedTitles {
  readonly kind: TitleKind;
  /**
   * The rail: each taking-part account's category list of the kind, as `GroupedLive.rail` reads
   * Live TV's. Categories only: no film or series list is read for it.
   */
  rail(o?: GroupedLoadOpts<GroupedRail>): Promise<GroupedRail>;
  /**
   * The member the grid shows, and the entry's route names (ADR-0020 §11.2, §12.2): the one chosen
   * in this entry, while it is one of its visible members; else the account in use's, else the
   * first visible one. While accounts are still answering (`onPartial`) a later answer may bring
   * the account in use's: a screen that shows a member already may `choose` it to keep it.
   */
  shown(group: CategoryGroup): CategoryGroupMember;
  /**
   * The source switch, or a route's `catId` and `?acc=` once `entryHolding` found its entry: that
   * member is shown, and remembered for the entry until the view leaves "All accounts" (05 §5.5,
   * ADR-0020 §9.8), whichever account is in use meanwhile. One that isn't a visible member changes
   * nothing. Reads nothing; answers the member `shown` now gives.
   */
  choose(group: CategoryGroup, accountId: AccountId, categoryId: string): CategoryGroupMember;
  /**
   * What the source switch offers: the entry's visible members in its order. With one, the toolbar
   * names its account when it isn't the account in use; with two or more, the switch opens this.
   */
  sources(group: CategoryGroup): readonly CategorySource[];
  /**
   * Every category of a taking-part account as the rail last read it, the hidden ones too: a film's
   * language chips come from all of its categories' tags (US-29 AC2). Reads nothing.
   */
  categories(accountId: AccountId): readonly Category[];
  /**
   * One member's films or series, as its library's lists show them: one category of one account
   * (AGENTS.md rule 5), through the byte guard, in the `visible` lane unless `o` names another, and
   * within the accounts read at once (`GroupedListsDeps.turns`). The screen
   * drops the list it shows, and aborts a call it no longer waits for, before the next. Rejects with
   * the call's failure (CATEGORY_TOO_LARGE among them), op `load-category`; with UNKNOWN when aborted.
   */
  items(member: CategoryGroupMember, o?: LoadOpts): Promise<readonly ItemSummary[]>;
  /**
   * Favourites, the rail's first entry when there are some (ADR-0020 §11.1, §10.2): every
   * taking-part account's library's, each shown or not by its own library's choices, by the date
   * they were added across the libraries, not merged (two servers' records of one film are two
   * cards). Each names the account its card opens (§10.4). A library is read once, whatever its
   * number of accounts. No catalogue request. Never rejects: a library that couldn't be read is
   * logged and gives nothing.
   */
  favourites(): Promise<readonly AccountItem[]>;
  /** "Hide this category" on every account that has it, as `GroupedLive.hide`. */
  hide(group: CategoryGroup): Promise<void>;
  /** What the screen shows has changed. The accounts' lists are followed only while someone listens. */
  onChanged(listener: (change: GroupedListChange) => void): Unsubscribe;
  dispose(): void;
}

export interface GroupedTitlesDeps extends GroupedListsDeps {
  /** AccountsView (CORE-19e): who takes part, and when the view leaves "All accounts". */
  readonly view: Pick<AccountsView, 'takingPart' | 'together'>;
}
