// Saved accounts (CORE-11a; 03 §3.4.4): the SessionService (the active account, its status and
// countdown) and the AccountService (validate, save, replace in place, rename, remove), over
// CORE-07c's DataClient and CORE-08's `salon-library` and SecretStore. Main thread.
import { createAccountService } from './account-service.ts';
import { createSessionCore, type AccountServicesDeps } from './session-service.ts';
import type { AccountService, SessionService } from './types.ts';

export { countdownOf, maskHost } from './countdown.ts';
export { maskNickname } from './nickname.ts';
export { UNCHECKED } from './records.ts';
export { STATUS_REFRESH_MS, type AccountServicesDeps } from './session-service.ts';
export { xtreamAccountSource } from './sources.ts';
export { STATUS_MIN_INTERVAL_MS } from './status-pacer.ts';
export type {
  AccountDraft,
  AccountService,
  AccountSource,
  AccountView,
  ActiveSession,
  Countdown,
  ExpiryBand,
  HostChange,
  SessionService,
  StatusReason,
} from './types.ts';

export interface AccountServices {
  readonly session: SessionService;
  readonly accounts: AccountService;
}

/**
 * Both services over one shared state. The root calls `session.start()` once `salon-library` is
 * open, and hands `session.active` to `createCatalogueService` (CORE-10).
 */
export function createAccountServices(deps: AccountServicesDeps): AccountServices {
  const core = createSessionCore(deps);
  return { session: core.session, accounts: createAccountService(deps, core) };
}
