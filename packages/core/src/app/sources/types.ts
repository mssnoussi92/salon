// Several accounts together (ADR-0020 §1, §2.4, §4, §9, §10.4, §12; OD-14 item 4, OD-11 item 2,
// OD-15): the session pool, the source finder, grouped Live TV, the account chooser's view and
// another account's catalogue. L3's own shapes (core/app, not contracts). DESIGN PR
// (ADR-0020-SOURCES): the interfaces, their dependencies and their specifications
// (sources.test.ts); the implementations are round 13's `CORE-19a` (pool), `CORE-19c` (finder),
// round 14's `CORE-19d` (grouped Live TV) and `CORE-19e` (the view, `AccountCatalogues`).
//
// Keys: sessions, lookups and connection facts by AccountId (two subscriptions on one host share a
// SourceKey); library records by each account's LibraryKey, as now (OD-11 item 3).
// Privacy (ADR-0020 §1.3): nothing here holds a secret, a stream URL, a host or a nickname; screens
// read nicknames from SessionService.accounts. Logs carry purposes, states and codes only.
import type {
  Account,
  AccountId,
  AppError,
  Category,
  ItemKey,
  ItemSummary,
  LangTag,
  LibraryKey,
  OperationId,
  Programme,
} from '../../domain/index.ts';
import type { MatchingRules, MatchLevel } from '../../domain/matching/types.ts';
import type { DataClient, LibraryRepository, LoadOpts } from '../../data/index.ts';
import type {
  Clock,
  Db,
  Logger,
  PlaybackState,
  ReadableStore,
  RequestPriority,
  SecretStore,
  SourceCapabilities,
  Unsubscribe,
} from '../../ports/index.ts';
import type { AccountView, Countdown, SessionService } from '../accounts/types.ts';
import type { CatalogueService } from '../catalogue.ts';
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
 * - `lookup`: the finder and grouped Live TV read it; closes 10 min after its last use;
 * - `maintenance`: a short job (AccountService's clear cache); closes at once after it.
 */
export const HOLD_PURPOSES = ['active', 'play', 'lookup', 'maintenance'] as const;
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
      /** Best level first, then the provider's order; never empty. */
      readonly candidates: readonly SourceCandidate[];
    }
  | { readonly state: 'not-found'; readonly accountId: AccountId }
  | {
      readonly state: 'skipped';
      readonly accountId: AccountId;
      readonly why: 'expired' | 'disabled' | 'no-secrets';
    }
  | { readonly state: 'too-large'; readonly accountId: AccountId }
  | { readonly state: 'failed'; readonly accountId: AccountId; readonly error: AppError };

export interface FindOpts {
  /**
   * `first` (automatic): accounts one after another, stopping at the first with an exact
   * candidate. `all` (Ask me, the manual list): every account, `parallelAccounts` at a time.
   */
  readonly mode: 'first' | 'all';
  /** A zap, Back or a newer play aborts the run; nothing is requested after. */
  readonly signal?: AbortSignal;
  /** Default `user`: the person is waiting. */
  readonly priority?: RequestPriority;
  /** Left out besides the origin's account: already tried, or busy (the policy decides). */
  readonly exclude?: readonly AccountId[];
}

/** One find, as it goes. */
export interface FindRun {
  /** Every taking-part account but the origin's, in saved order, each with its state. */
  readonly results: ReadableStore<readonly AccountSearch[]>;
  /** The final rows. Never rejects: an account's failure is its `failed` row. */
  readonly done: Promise<readonly AccountSearch[]>;
}

/**
 * The bounded lookup (ADR-0020 §2.4): per account, its category list of the kind, at most
 * `maxCategoriesPerAccount` categories whose key equals one of the origin's categories' keys, and
 * for an episode the series' detail. Never `listAllItems`, never another category.
 */
export interface SourceFinder {
  find(origin: FindOrigin, o: FindOpts): FindRun;
  /** Drops the remembered results of one account (removed, replaced) or of all. */
  forget(accountId?: AccountId): void;
}

/** ADR-0020 §2.4, §2.5. */
export interface FinderLimits {
  readonly maxCategoriesPerAccount: number;
  /** Accounts looked at side by side in `all` mode. */
  readonly parallelAccounts: number;
  /** Results remembered in memory (found, not found, too large). */
  readonly maxResults: number;
  /** How long a result is kept: the contents TTL, unless the account's categories change first. */
  readonly resultTtlMs: number;
}

export interface SourceFinderDeps {
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** SessionService.accounts: the order, the last status and the countdown of each account. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The saved account records (CORE-19c): each copy's `itemKey` is under its account's library. */
  readonly account: (id: AccountId) => Account | undefined;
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
   * The screens show the taking-part accounts together: the view `all` and two or more taking part
   * (§4.1, §9.7, §10.1). False: the account in use's screens, exactly as before ADR-0020; always
   * with one saved account.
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
// Grouped Live TV (ADR-0020 §4; CORE-19d)
// ---------------------------------------------------------------------------------------------

/** One account's category inside a rail entry. */
export interface LiveGroupMember {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly category: Category;
  /** Under its own library's rules (ADR-0019 §2): adult switch, override, tags and selection. */
  readonly visible: boolean;
}

/** One rail entry: the categories of every account that share a category key (ADR-0020 §2.1). */
export interface LiveGroup {
  /** The category key: the entry's ID, the focus memory's key. */
  readonly key: string;
  /** The first member's name, as its provider writes it. */
  readonly name: string;
  /** The account in use first, then saved order; within an account, provider order. */
  readonly members: readonly LiveGroupMember[];
}

/** A member left out of a list, said in a quiet line at its foot (ADR-0020 §4.5). */
export interface GroupNote {
  readonly accountId: AccountId;
  /** CATEGORY_TOO_LARGE ("too big for this device") or any other failure ("didn't answer"). */
  readonly error: AppError;
}

/** One account's copy of a channel in a row. */
export interface ChannelSource {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly item: ItemSummary;
  readonly itemKey: ItemKey;
  readonly langHint: readonly LangTag[];
  /** A favourite in its own library. */
  readonly favourite: boolean;
}

/** One row: one channel and its sources (ADR-0020 §4.6). */
export interface GroupedChannel {
  /** The channel's item key (ADR-0020 §2.2). */
  readonly key: string;
  /** The account in use first, then saved order; within an account, provider order. Never empty. */
  readonly sources: readonly ChannelSource[];
}

export interface GroupedRail {
  /** Visible entries in rail order (ADR-0020 §4.2): the account in use's order first. */
  readonly groups: readonly LiveGroup[];
  readonly notes: readonly GroupNote[];
}

export interface GroupedChannels {
  readonly rows: readonly GroupedChannel[];
  readonly notes: readonly GroupNote[];
}

/** What the Live TV screen model uses in grouped mode; the plain mode keeps CatalogueService. */
export interface GroupedLive {
  /** The setting `live.allAccounts` is on and at least two accounts take part (ADR-0020 §1.5). */
  readonly enabled: ReadableStore<boolean>;
  /** The setting itself (Settings → Accounts, shown with two or more saved accounts). */
  readonly setting: ReadableStore<boolean>;
  /** Applies at once, then stores it; a failed write puts the old value back and rejects. */
  setSetting(on: boolean): Promise<void>;
  /** The rail. Cached lists at once, revalidated behind (`onChanged`). */
  rail(o?: LoadOpts): Promise<GroupedRail>;
  /** One entry's rows: one category per account, accounts side by side, the `visible` lane. */
  channels(group: LiveGroup, o?: LoadOpts): Promise<GroupedChannels>;
  /** The live favourites of every taking-part account's library, merged into rows. No catalogue. */
  favourites(): Promise<readonly GroupedChannel[]>;
  /** On: the first source's favourite. Off: every source's (ADR-0020 §4.7). */
  setFavourite(row: GroupedChannel, on: boolean): Promise<void>;
  /** Hide: a `hide` override for every visible member, each in its own library (ADR-0020 §4.4). */
  hide(group: LiveGroup): Promise<void>;
  /**
   * Now/next of channels of one account (ADR-0020 §4.8), as `CatalogueRepository.nowNext` answers:
   * the account in use's through its open session, another's under a `lookup` hold. For the rows'
   * lines and the zap banner (the controller passes the banner's account to its lookup, PLY-28);
   * never the account in use's catalogue with another provider's channel ID. It answers whatever
   * `enabled` says: the root sends every now/next lookup for an account that isn't active here, so
   * a live copy's banner (ADR-0020 §3) reads it with grouped Live TV off too.
   */
  nowNext(
    accountId: AccountId,
    channels: readonly ItemSummary[],
    o?: { readonly signal?: AbortSignal },
  ): Promise<ReadonlyMap<string, readonly Programme[]>>;
  /** A list, the rail or the favourites changed (a revalidation, a setting, an account). */
  onChanged(listener: () => void): Unsubscribe;
  dispose(): void;
}

export interface GroupedLiveDeps {
  readonly pool: Pick<SourceSessionPool, 'hold'>;
  readonly data: Pick<DataClient, 'catalogue'>;
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The account in use (its id), or null. */
  readonly activeId: ReadableStore<AccountId | null>;
  /** Each account's library: favourites, category overrides, content languages, adult switch. */
  readonly library: Pick<
    LibraryRepository,
    'favourites' | 'setFavourite' | 'categoryPrefs' | 'setCategoryPref' | 'sourcePrefs'
  >;
  /** `salon-library`, for the `live.allAccounts` Setting record. */
  readonly db: Db;
  /** The saved account records: each account's LibraryKey. */
  readonly account: (id: AccountId) => Account | undefined;
  readonly clock: Clock;
  readonly log: Logger;
  readonly rules?: MatchingRules;
}
