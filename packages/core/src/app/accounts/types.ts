// The account services' shapes (CORE-11a; 03 §3.4.4). Not contracts: L3's own, after 03's sketch.
// View models hold no secret (03 §3.1 rule 6): a host is shown partly hidden, a user name never.
import type {
  Account,
  AccountId,
  AccountStatus,
  AppError,
  FieldError,
  LibraryKey,
  Result,
  SourceKey,
  SourceSecrets,
  SourceType,
} from '../../domain/index.ts';
import type { ReadableStore, SourceCapabilities } from '../../ports/index.ts';

/**
 * Where an expiry stands (US-09 AC1, AC2; UX §2.3), by the provider's clock:
 * - `never`: `exp_date` is null ("No expiry", no chip);
 * - `unknown`: the provider didn't say (no chip);
 * - `later`: more than 7 days left (no header chip; Accounts shows the countdown);
 * - `week`: within 7 days (the neutral chip);
 * - `warning`: under 6 h (amber; the US-09 AC4 banner);
 * - `danger`: under 1 h (red);
 * - `expired`: the time has passed.
 */
export type ExpiryBand = 'never' | 'unknown' | 'later' | 'week' | 'warning' | 'danger' | 'expired';

export interface Countdown {
  readonly band: ExpiryBand;
  /** Whole minutes left (rounded down); 0 once expired; null for `never` and `unknown`. */
  readonly minutesLeft: number | null;
}

/** One saved account as screens show it (US-06 AC1). No secret, no full host. */
export interface AccountView {
  readonly id: AccountId;
  readonly sourceType: SourceType;
  /**
   * As every screen shows it (US-10, nickname.ts): the stored nickname with the account's own host
   * partly hidden ("pro••• 2026-12-10") and its own credentials masked wherever it holds them.
   */
  readonly nickname: string;
  /** `http://pro•••:8080` (UX §1). */
  readonly maskedHost: string;
  /** The user's order (US-06 AC1). */
  readonly order: number;
  readonly isActive: boolean;
  /** The last answered check's status, stored with the account. */
  readonly status: AccountStatus;
  /** By the provider's clock (US-09 AC3); updated as minutes pass. */
  readonly countdown: Countdown;
  /**
   * The last check failed (refused, unreachable, not Xtream; op `check-account`): the status
   * banner (US-07 AC3). Null once a check answers, and for a check not made in this page.
   */
  readonly checkError: AppError | null;
  /** A check is running: the row keeps its values and says "Checking…" (UX §4.4). */
  readonly checking: boolean;
}

/** The active account: CORE-10's `ActiveAccount` (`id`), plus what screens need of it. */
export interface ActiveSession extends AccountView {
  /** For ItemKeys and every library record (LIB-05). */
  readonly libraryKey: LibraryKey;
  /** From `openSession`: features hide what the source can't do (`FeatureModule.requires.source`). */
  readonly capabilities: SourceCapabilities;
}

/**
 * Why a status refresh is asked for (03 §3.4.4): `start` (start-up, a switch), `timer` (at least
 * every 30 min; never while a stream plays, OD-08), `play-refused` (the stream-start classifier,
 * 03 §6.3: bypasses the 30 s pacing once), `user` (Accounts opened, "Check now").
 */
export type StatusReason = 'start' | 'timer' | 'play-refused' | 'user';

/**
 * A login form that passed its field checks: the record's credential-free config and the secrets,
 * apart (ONB-02). Held in memory by the form's model while the screen is open; never stored as is.
 */
export interface AccountDraft {
  readonly sourceType: SourceType;
  /** Credential-free: Xtream `{ baseUrl }`. */
  readonly config: unknown;
  readonly secrets: SourceSecrets;
}

/** Why a saved account can't be used now (`outReason`): the TV couldn't keep it (US-04 AC3). */
export type OutReason = 'expired' | 'disabled' | 'refused';

/** One account of `keepAll` (CORE-17; ADR-0012 §8). */
export interface AccountToKeep {
  readonly draft: AccountDraft;
  /** `validate`'s answer, or `UNCHECKED` for "keep it anyway" (US-04 AC4). */
  readonly status: AccountStatus;
  /** A new account's nickname; one that goes into a saved account leaves that one's. */
  readonly nickname: string;
  /** The saved account it updates, or whose place it takes: `replace`'s rules. Absent: a new one. */
  readonly into?: AccountId;
}

/** What `keepAll` did. */
export interface KeptAccounts {
  /** In the order given: the account's id, or why it wasn't written (the others are). */
  readonly kept: readonly Result<AccountId, AppError>[];
  /** The account the batch made the one in use; null: the one in use didn't change. */
  readonly opened: AccountId | null;
  /** That account's session didn't open: the one in use before, if any, is back. */
  readonly openError: AppError | null;
}

/** An account whose secrets and record are written already (US-41's import). */
export interface JoinedAccount {
  readonly account: Account;
  readonly secrets: SourceSecrets;
}

/** A replacement on another server (US-08 AC3): "favourites and progress from ‹from› won't match". */
export interface HostChange {
  /** The saved account's host, partly hidden. */
  readonly from: string;
  /** The draft's host, partly hidden. */
  readonly to: string;
}

/**
 * What the account services need of a source type on the main thread (the provider itself stays
 * in the data runtime): the pure half of its `SourceFactory` plus the form split.
 */
export interface AccountSource {
  readonly type: SourceType;
  /** The login form (Xtream `{ baseUrl, username, password }`) as config and secrets (US-02 AC4). */
  split(
    form: unknown,
  ): Result<{ readonly config: unknown; readonly secrets: SourceSecrets }, readonly FieldError[]>;
  /** The config as stored and its SourceKey; null when `config` isn't one of this type. */
  read(config: unknown): { readonly config: unknown; readonly sourceKey: SourceKey } | null;
}

/** The active account, its status and countdown (03 §3.4.4; ACC-02, ACC-04, NOTIF-01). */
export interface SessionService {
  /** Every saved account, in the user's order. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** `createCatalogueService({ active })` follows it (CORE-10). */
  readonly active: ReadableStore<ActiveSession | null>;
  /**
   * Start-up (03 §4.1): reads the saved accounts and opens the session of the active one (the first
   * in order when none is marked; when its secrets are gone, the first that has its own, for this
   * time), then checks its status in the background. Resolves with it, or null with no account.
   * Rejects with an AppFailure, op `start`, when the accounts can't be read or that session can't
   * open (STORAGE_LOST: no account has its secrets); `accounts` then holds what was read, and an
   * account without its secrets has the `checkError` STORAGE_LOST. Once only.
   */
  start(): Promise<ActiveSession | null>;
  /**
   * The quick switch (US-07; 03 §4.9): stops playback and waits for the release, closes the old
   * session (unless the pool still holds it for a lookup or a play, CORE-19a), opens the new one
   * with its stored secrets (unless open already), then checks its status in the background.
   * An expired or unreachable account still becomes active (US-07 AC3). Rejects with an
   * AppFailure, op `switch-account` (STORAGE_LOST when its secrets are gone).
   */
  activate(id: AccountId): Promise<void>;
  /**
   * The account check, paced: at most once per 30 s per account (US-06 AC4, US-55 AC4), a check
   * running is shared, and a paced call gets the last check's answer again (its status, or its
   * failure). `play-refused` sends one anyway, once per 30 s window. `timer` sends nothing while a
   * stream plays (OD-08): it runs once the stream stops. Never retried. Rejects with the check's
   * AppFailure (AUTH_REFUSED, PROVIDER_UNREACHABLE, …), op `check-account`.
   */
  refreshStatus(id: AccountId, why: StatusReason): Promise<AccountStatus>;
  /** Stops the timers and the checks running (the root's stop, tests). */
  dispose(): void;
}

/** Adding, checking, replacing and removing accounts (03 §3.4.4; ONB-06, ACC-01, ACC-03, ACC-15). */
export interface AccountService {
  /** The form split into a draft, or the refused fields in form order (US-02 AC4). Sends nothing. */
  draft(sourceType: SourceType, form: unknown): Result<AccountDraft, readonly FieldError[]>;
  /**
   * The account check before saving (ONB-06, US-04): 10 s, never retried, nothing stored. An
   * Expired, Banned or Disabled account resolves (the card says so); a refused or unreachable one
   * rejects with its AppFailure, op `check-account`.
   */
  validate(draft: AccountDraft, signal?: AbortSignal): Promise<AccountStatus>;
  /**
   * Saves the account and its secrets apart, then makes it active (03 §4.2). `status` is
   * `validate`'s answer, or an `unknown` one for "Save anyway" (US-04 AC4: checked again at its
   * first use). Rejects ACCOUNT_EXPIRED or ACCOUNT_DISABLED (US-04 AC3) or UNKNOWN (an empty
   * nickname), op `save-account`; a save whose switch failed rejects with op `switch-account`.
   */
  save(draft: AccountDraft, status: AccountStatus, nickname: string): Promise<AccountId>;
  /** The US-08 AC3 warning's hosts when the draft is on another server than the account; else null. */
  hostChange(id: AccountId, draft: AccountDraft): HostChange | null;
  /**
   * Replace in place (ACC-03, US-08): checks the draft (unless this draft object already passed
   * `validate`), then overwrites the secrets and the status, keeping the id, nickname, order and
   * active state. Same host: the library stays (AC2). Another host: `keepLibrary: false` moves the
   * library to the new host ("Replace anyway", AC3) and clears the account's catalogue cache;
   * `true` keeps it (03 A5, Later). A failed check changes nothing (AC4). Rejects, op
   * `replace-account`.
   */
  replace(id: AccountId, draft: AccountDraft, o: { readonly keepLibrary: boolean }): Promise<void>;
  /**
   * Several accounts in one go (ADR-0012 §8, US-05 AC11): each one written as `save` or `replace`
   * writes it, none made active on the way. Then the account in use stays, unless there is none or
   * it is still out (`outReason`) after the batch: the first one kept as Active is used instead.
   * One that can't be written (STORAGE_FULL) doesn't stop the others. Never rejects for an account.
   */
  keepAll(accounts: readonly AccountToKeep[]): Promise<KeptAccounts>;
  /**
   * Accounts that `write` stores itself, with more in the same transaction (an import, US-41). It
   * runs in the queue of account changes; the ones it `added` then join the list, and the first is
   * opened when none is in use. Rejects as `write` does, the list as it was.
   */
  join<R>(
    write: () => Promise<{ readonly added: readonly JoinedAccount[]; readonly result: R }>,
  ): Promise<{ readonly result: R } & Omit<KeptAccounts, 'kept'>>;
  /** Rejects UNKNOWN for an unknown account or an empty nickname, op `rename-account`. */
  rename(id: AccountId, nickname: string): Promise<void>;
  /**
   * Deletes the account, its secrets and its catalogue cache; its library stays (US-06 AC3). The
   * active account: playback stops first, and no account is active after. Op `remove-account`.
   */
  remove(id: AccountId): Promise<void>;
  /** "Remove all accounts from this device" (US-10 AC3): every account, secret and cache entry. */
  removeAll(): Promise<void>;
  /**
   * "Clear catalogue cache" (US-53, SET-04): every saved account's catalogue cache on this device
   * (categories, contents, details, the oversize marks), through the active account's session or,
   * with none open, a short one. The accounts, their secrets and the library stay (ADR-0007: the
   * cache never touches the library). No session could open (no account, no stored secrets):
   * nothing is cleared, the cache budget evicts it (US-55 AC5). Rejects with an AppFailure, op
   * `clear-cache`.
   */
  clearCache(): Promise<void>;
}
