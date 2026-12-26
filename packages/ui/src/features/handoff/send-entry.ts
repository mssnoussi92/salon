// What a screen needs to offer Send to TV (S05, US-05b), apart from ./send-types.ts, whose own needs are the
// account form's: the check card and Accounts import it without a cycle.
import type { AccountId } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';

/**
 * Send to TV (US-05b; 05 §4.3, §4.4): the check card, the manager's top action and each account's
 * menu open it on the phone, the tablet and the desktop, only while the companion offers the handoff.
 */
export interface SendToTvEntry {
  /** A companion that offers the handoff answered (ADR-0012 §11): nothing shows before, or without. */
  readonly shown: ReadableStore<boolean>;
  /** Its route; with an account, that account comes ticked. */
  path(id?: AccountId): string;
}
