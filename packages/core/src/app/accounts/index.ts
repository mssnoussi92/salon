// Saved accounts (CORE-11a; 03 §3.4.4): the SessionService (the active account, its status and
// countdown) and the AccountService (validate, save, replace in place, rename, remove), over
// CORE-07c's DataClient and CORE-08's `salon-library` and SecretStore. Main thread.
import type { Account, AccountId } from '../../domain/index.ts';
import type { ReadableStore } from '../../ports/index.ts';
import type { SourceSessionPool } from '../sources/types.ts';
import { createAccountService } from './account-service.ts';
import { indexRefKeeper } from './index-ref.ts';
import { createSessionCore, type AccountServicesDeps } from './session-service.ts';
import type { AccountService, SessionService } from './types.ts';

export { countdownOf, maskHost } from './countdown.ts';
export { maskNickname } from './nickname.ts';
export { UNCHECKED } from './records.ts';
export { outReason } from './rules.ts';
export { STATUS_REFRESH_MS, type AccountServicesDeps } from './session-service.ts';
export { xtreamAccountSource } from './sources.ts';
export { STATUS_MIN_INTERVAL_MS } from './status-pacer.ts';
export type {
  AccountDraft,
  AccountService,
  AccountSource,
  AccountToKeep,
  AccountView,
  ActiveSession,
  Countdown,
  ExpiryBand,
  HostChange,
  JoinedAccount,
  KeptAccounts,
  OutReason,
  SessionService,
  StatusReason,
} from './types.ts';

export interface AccountServices {
  readonly session: SessionService;
  readonly accounts: AccountService;
  /**
   * Loads what the changes of an account need, ahead of a press (docs/04 B7): the root calls it
   * once the first screen has the focus. Never rejects; a change loads it itself when it must.
   */
  readonly loadChanges: () => Promise<void>;
  /**
   * The saved accounts' data sessions (CORE-19a, ADR-0020 §1.1): the one pool, which both
   * services hold through. The finder, grouped Live TV and `PlayHolds` take holds from it.
   */
  readonly pool: SourceSessionPool;
  /** The account whose `active` hold is open, null during a switch: `PlayHoldsDeps.activeId`. */
  readonly activeId: ReadableStore<AccountId | null>;
  /**
   * The saved account records, as the pool reads them: the source finder's `account` dep (each
   * copy's `ItemKey` is under its own account's library, US-65). Never shown: screens read
   * `SessionService.accounts`.
   */
  readonly account: (id: AccountId) => Account | undefined;
  /**
   * Whether the account's host or user name was replaced since `at` (`Clock.monotonic`): what was
   * learnt of its lists before is another account's (US-72).
   */
  readonly replacedSince: (id: AccountId, at: number) => boolean;
  /**
   * Keeps what the companion said of the account's search index, or takes it away (null), in the
   * queue of account changes (CORE-16). `loginAt` (`Clock.monotonic`): when the login that index was
   * asked with was read. Nothing is written for an account that is gone, or whose host or user name
   * was replaced since: that index is another account's. Never rejects: a full disk is logged, and
   * the index is kept until the page closes.
   */
  readonly keepIndexRef: (
    id: AccountId,
    ref: NonNullable<Account['indexRef']> | null,
    loginAt: number,
  ) => Promise<void>;
}

/**
 * Both services over one shared state and one session pool. The root calls `session.start()`
 * once `salon-library` is open, and hands `session.active` to `createCatalogueService` (CORE-10).
 */
export function createAccountServices(deps: AccountServicesDeps): AccountServices {
  const core = createSessionCore(deps);
  const { accounts, loadChanges } = createAccountService(deps, core);
  return {
    session: core.session,
    accounts,
    loadChanges,
    pool: core.pool,
    activeId: core.activeId,
    account: (id) => core.state.get(id),
    replacedSince: (id, at) => core.state.replacedSince(id, at),
    keepIndexRef: indexRefKeeper(core, deps.log),
  };
}
