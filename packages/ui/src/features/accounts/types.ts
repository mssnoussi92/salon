// What the Accounts manager (US-06; S07) and the account switcher (US-07; S06) take from the
// composition root (05 §4.4; OD-11). ui can't import core/data (03 §3.1 rule 3, depcruise
// `ui-uses-services-only`), so the root builds the saved accounts over CORE-11a's SessionService
// and AccountService (or over the page session when the browser keeps nothing, 03 §6.4) and hands
// them in. Nothing here assumes one account (OD-11 item 3): the list, the switch and the removal
// hold for any number.
import type { AccountsView, AccountView } from '@salon/core/app';
import type { AccountId, AppError } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { ReceiveEntry } from '../handoff/receive-types.ts';
import type { AccountKeeping } from '../onboarding/types.ts';

/**
 * One saved account as a row shows it (US-06 AC1): CORE-11a's view, no secret, the host partly
 * hidden (`http://pro•••:8080`, 05 P8), the nickname as every screen shows it (US-10: the account's
 * own host partly hidden and its own user name and password masked wherever the nickname holds
 * them, as an older default nickname held the whole host).
 */
export type ManagedAccount = Pick<
  AccountView,
  'id' | 'nickname' | 'maskedHost' | 'status' | 'countdown' | 'isActive' | 'checking' | 'checkError'
>;

/** A switch or a rename: done, or why not (op `switch-account`, `rename-account`). */
export type AccountChange =
  { readonly kind: 'done' } | { readonly kind: 'failed'; readonly error: AppError };

/** A deletion (US-06 AC3): what is left, or why not (op `remove-account`). */
export type AccountRemoval =
  | {
      readonly kind: 'removed';
      /** The accounts still saved on this device: none, and the app starts again at Welcome. */
      readonly left: number;
      /** The account deleted was in use, and the one meant to replace it didn't open. */
      readonly openFailed?: AppError;
    }
  | { readonly kind: 'failed'; readonly error: AppError };

/** The saved accounts as the manager uses them (the root's, over CORE-11a). */
export interface SavedAccounts {
  /** Every saved account, in the user's order (05 §4.4), republished as countdowns tick. */
  readonly list: ReadableStore<readonly ManagedAccount[]>;
  /** In this browser's storage, or for this page only (the browser keeps nothing, 03 §6.4). */
  readonly keeping: AccountKeeping;
  /**
   * The account in use before the one in use now, kept on this device across reloads; null when
   * none is known. The account switcher's focus starts on it (05 §4.4: "the most recently used
   * other account", US-07).
   */
  readonly previous: ReadableStore<AccountId | null>;
  /**
   * The account's status checked again, paced by CORE-11a at once per 30 s per account (US-06 AC4,
   * `refreshStatus(id, 'user')`); the row says "Checking…" meanwhile. Never rejects.
   */
  refresh(id: AccountId): Promise<void>;
  /**
   * The account's user name partly hidden, `US•••` (05 P8; US-50 AC2), for its Status (S08): the
   * root reads its stored login and masks it, so the whole name never reaches a screen. Null when
   * none is stored (or it can't be read). Never rejects.
   */
  maskedUser(id: AccountId): Promise<string | null>;
  /**
   * Use this account (US-07 AC2–AC3): playback stops and its connection is released first, then
   * the account's session opens; an expired or unreachable account still becomes the one in use.
   * When it can't open, the account in use before opens again where it can.
   */
  activate(id: AccountId): Promise<AccountChange>;
  rename(id: AccountId, nickname: string): Promise<AccountChange>;
  /**
   * Deletes the account, its secrets and its catalogue cache; its library stays (US-06 AC3). The
   * account in use: playback stops first, and the first account left opens in its place.
   */
  remove(id: AccountId): Promise<AccountRemoval>;
  /**
   * Remove all accounts from this device (US-10; 05 §4.12 Data and privacy, SET-04): playback
   * stops, every account's catalogue cache is cleared and its session closed, then every saved
   * login (the SecretStore) and record goes; the library stays, keyed by host (LIB-05). Done:
   * nothing is saved any more (op `remove-all-accounts` when it failed).
   */
  removeAll(): Promise<AccountChange>;
}

/**
 * The accounts' view (US-69; CORE-19e's `AccountsView`, ADR-0020 §9): All accounts together, or the
 * account in use alone, kept on the device; who takes part, the expiry facts across them, and what
 * the chooser's two choices do.
 */
export type ChooserView = Pick<
  AccountsView,
  'view' | 'takingPart' | 'together' | 'expiry' | 'chooseAccount' | 'chooseAll'
>;

/**
 * Send to TV (US-05b; 05 §4.3, §4.4): the manager's top action and each account's menu open it on
 * the phone, the tablet and the desktop, only while the companion offers the handoff.
 */
export interface SendToTvEntry {
  /** A companion that offers the handoff answered (ADR-0012 §11): nothing shows before, or without. */
  readonly shown: ReadableStore<boolean>;
  /** Its route; with an account, that account comes ticked. */
  path(id?: AccountId): string;
}

/** What `accountsFeature` and `accountSwitcher` take. */
export interface AccountsDeps {
  readonly accounts: SavedAccounts;
  /**
   * The view, which makes the switcher the chooser with two or more saved accounts (US-69). Absent
   * when the browser keeps nothing: one account, and no view to keep.
   */
  readonly view?: ChooserView;
  /** The account form (US-02, then US-04's check card): **Add account** opens it. */
  readonly add: string;
  /**
   * **Receive from my phone** (US-05a; 05 §4.4): before Add account in TV mode, while the
   * companion offers the handoff. Absent: never.
   */
  readonly receive?: ReceiveEntry;
  /** The same form in its replace mode for one account (US-08): **Replace details…** opens it. */
  readonly replace: (id: AccountId) => string;
  /** Home: where **Use this account** lands, the new account's catalogue on it (US-07 AC1). */
  readonly home: string;
  /**
   * Welcome: where the app starts again once the last account is deleted, or every account is
   * removed (05 §4.15.2).
   */
  readonly welcome: string;
  /** Send to TV (US-05b). Absent when the browser keeps nothing: no saved account to send. */
  readonly send?: SendToTvEntry;
}
