// The HandoffService's shapes (CORE-17; ADR-0012 §7–§10; 05 §4.3). L3's own, not contracts. What
// screens read holds no credential, no poll token and no whole host.
import type { Account, AccountId, AccountStatus, AppError } from '../../domain/index.ts';
import type { Clock, Lifecycle, Logger, ReadableStore, SecretStore } from '../../ports/index.ts';
import type {
  AccountDraft,
  AccountService,
  AccountSource,
  Countdown,
  OutReason,
  SessionService,
} from '../accounts/types.ts';
import type { HandoffCalls } from './calls.ts';

/**
 * A received account's check (`ONB-06`), as its row says it (05 §4.3.1). `unknown`: the provider
 * answered with a word Salon doesn't know (`status.rawState`, shown as such, 05 §2.3).
 */
export type ReceivedResult =
  | 'checking'
  | 'active'
  | 'unknown'
  | 'expired'
  | 'disabled'
  | 'refused'
  | 'not-xtream'
  | 'no-answer';

/** "Replace “Trial Monday” (expired) with this account" (ADR-0012 §10): never ticked by itself. */
export interface ReplaceOffer {
  readonly id: AccountId;
  /** The saved account's, as every screen shows it. */
  readonly nickname: string;
  /** `expiring`: under 6 h left (US-09 AC4). `lost`: its login is, so it may be this very account. */
  readonly why: OutReason | 'expiring' | 'lost';
  /** For "expires in ‹4 h›". */
  readonly countdown: Countdown;
  readonly ticked: boolean;
}

/** One row of the accounts received. */
export interface ReceivedAccount {
  readonly key: string;
  /** The phone's nickname, masked as a saved account's is (US-10). */
  readonly nickname: string;
  /** `http://pro•••:8080`. */
  readonly maskedHost: string;
  readonly result: ReceivedResult;
  /** The provider's answer; null without one. */
  readonly status: AccountStatus | null;
  readonly countdown: Countdown | null;
  /** Why the check failed, for Details; null otherwise. */
  readonly error: AppError | null;
  /** The saved account with the same server and user name, which keeping this row updates. */
  readonly updates: AccountId | null;
  /** The tick box can be ticked. */
  readonly canKeep: boolean;
  readonly ticked: boolean;
  readonly offer: ReplaceOffer | null;
  /** Saved by an earlier `keep` that couldn't save every row. */
  readonly kept: boolean;
  /** Why the last `keep` couldn't save this row (STORAGE_FULL); it can be kept again. */
  readonly saveError: AppError | null;
}

/** What the list's first row, title and buttons say. */
export interface ReceivedCounts {
  readonly total: number;
  /** Rows whose check is over: "Checking… ‹3› of ‹4›". */
  readonly answered: number;
  readonly ticked: number;
  /** Rows that can be ticked: "All" from two on, ticked when `ticked` equals it. */
  readonly canKeep: number;
  /** A ticked row is still being checked: the main button waits. */
  readonly waiting: boolean;
  /** Rows "Check again" asks for. */
  readonly noAnswer: number;
}

export type ReceiveState =
  /** Asking for a code. */
  | { readonly phase: 'opening' }
  /**
   * The code is shown and polled. `renewed`: the app came back to a code that was over, nothing had come
   * on it, and this one took its place by itself.
   */
  | { readonly phase: 'waiting'; readonly code: string; readonly renewed?: true }
  | { readonly phase: 'expired' }
  /** The companion gave no code, or stopped answering: `retry`. */
  | { readonly phase: 'unavailable'; readonly error: AppError }
  /** Something came that this build can't read; nothing is kept of it. */
  | { readonly phase: 'unreadable' }
  | {
      readonly phase: 'received';
      /** In the phone's order. */
      readonly accounts: readonly ReceivedAccount[];
      readonly counts: ReceivedCounts;
      readonly saving: boolean;
      /**
       * This TV has no account yet, every account so far answered Active and nobody changed a tick:
       * `keepByItself` keeps them once each has answered (ADR-0012 §8.1). Once false, it stays so.
       */
      readonly byItself: boolean;
    };

/** What `keep` did: the toast, the focus in Accounts, the language step. */
export interface KeepOutcome {
  readonly saved: number;
  /** Matches updated in place. */
  readonly updated: number;
  /** New accounts that took the place of one that was out. */
  readonly replaced: number;
  /** Rows that couldn't be saved: they stay, with `saveError`. */
  readonly failed: number;
  /** The first account kept, in the list's order. */
  readonly first: AccountId | null;
  /** The account that became the one in use; null: it didn't change. */
  readonly opened: AccountId | null;
  /** An account should have become the one in use and didn't open. */
  readonly openError: AppError | null;
}

/** The TV's screen (S04), from its first code to Keep. One per screen: `dispose` when it closes. */
export interface HandoffReceiver {
  readonly state: ReadableStore<ReceiveState>;
  /** Whole seconds the code still works; 0 without one. */
  readonly secondsLeft: ReadableStore<number>;
  /** Another code; the accounts received, if any, are dropped. */
  newCode(): void;
  /** From `unavailable`: the code shown before is asked for again while it lasts, else a new one. */
  retry(): void;
  tick(key: string, on: boolean): void;
  /** Every row that can be kept. */
  tickAll(on: boolean): void;
  /** Ticking an offer ticks its row; unticking the row unticks its offer. */
  tickOffer(key: string, on: boolean): void;
  /** Checks again the rows that got no answer, and only those. */
  checkAgain(): void;
  /**
   * Saves the ticked rows in one go. Null, and nothing done, while there is nothing to save, a
   * ticked row is being checked or a save is running.
   */
  keep(): Promise<KeepOutcome | null>;
  /**
   * `keep`, without a press (ADR-0012 §8.1): only while `byItself`, once every account has
   * answered. It looks again whether this TV still has no account; if one was saved meanwhile,
   * null, and the list waits for `keep`.
   */
  keepByItself(): Promise<KeepOutcome | null>;
  /** The person is deciding (Back's question): from now on the list waits for `keep`. */
  waitForKeep(): void;
  /** Stops the polling and the checks and forgets what was received. */
  dispose(): void;
}

/**
 * Why nothing was sent, or may not have been (05 §4.3.2):
 * - `code`: this code doesn't work; `limited`: too many wrong codes, wait a minute;
 * - `refused`: the companion turned it down, or there is none: nothing was sent;
 * - `unsure`: no answer: the TV may have the accounts, so never "nothing was sent";
 * - `check`: the provider's check of a new account; `status` when it answered;
 * - `accounts`: the saved accounts of `ids` can't be read; nothing was sent;
 * - `too-many`: more than HANDOFF_MAX_ACCOUNTS; nothing was sent.
 */
export type SendProblem =
  'code' | 'limited' | 'refused' | 'unsure' | 'check' | 'accounts' | 'too-many';

export type SendOutcome =
  | { readonly kind: 'sent'; readonly count: number }
  | {
      readonly kind: 'failed';
      readonly why: SendProblem;
      readonly error: AppError;
      readonly status?: AccountStatus;
      readonly ids?: readonly AccountId[];
    };

export interface NewAccountToSend {
  /**
   * `AccountService.draft`'s. The same object given again after a failed send isn't checked, nor
   * saved, a second time.
   */
  readonly draft: AccountDraft;
  readonly nickname: string;
  /** "Save it on this phone too": saved once checked, whatever becomes of the send. */
  readonly save: boolean;
}

export interface NewAccountSent {
  readonly send: SendOutcome;
  /** It was to be saved here too, and wasn't. */
  readonly saveError: AppError | null;
}

/** Phone-to-TV login (ONB-05, SRV-19; ADR-0012). Only while `features.handoff` is `true`. */
export interface HandoffService {
  /** The TV: asks for a code at once. */
  receive(): HandoffReceiver;
  /**
   * The phone: these saved accounts, in Accounts' order, the same server and user name once. The
   * providers aren't asked: the TV checks each account (ADR-0012 §7). Never rejects.
   */
  send(code: string, ids: readonly AccountId[]): Promise<SendOutcome>;
  /** The phone: an account typed there, checked first (ONB-06), then sent. Never rejects. */
  sendNew(code: string, account: NewAccountToSend, signal?: AbortSignal): Promise<NewAccountSent>;
}

export interface HandoffServiceDeps {
  readonly calls: HandoffCalls;
  readonly accounts: Pick<AccountService, 'draft' | 'validate' | 'keepAll'>;
  readonly session: Pick<SessionService, 'accounts'>;
  /**
   * This device keeps no account, and nothing is left of old ones that keeping would remove
   * (ADR-0012 §8.1). Absent: the accounts received always wait for `keep`.
   */
  readonly noAccounts?: () => boolean;
  /** `AccountServices.account`: the saved records (server, nickname as typed). */
  readonly account: (id: AccountId) => Account | undefined;
  /** Read for the match and for the accounts sent; nothing of it is kept or shown. */
  readonly secrets: Pick<SecretStore, 'get'>;
  readonly clock: Clock;
  /**
   * The Android app (AND-03e), which is hidden while the code is typed in the same phone's browser: back
   * in front, the receiver asks at once, and makes again the checks that were cut. Absent: it goes by its
   * timers alone.
   */
  readonly lifecycle?: Pick<Lifecycle, 'on'>;
  readonly log: Logger;
  /** The source types accounts can have. Default: Xtream. */
  readonly sources?: readonly AccountSource[];
}
