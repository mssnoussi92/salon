// What Send to TV (US-05b; S05, 05 §4.3.2; ADR-0012 §7, §11) takes from the composition root. ui
// can't import core/data or a platform adapter (03 §3.1 rule 3), so the root hands in the saved
// accounts as CORE-11a lists them (views: no secret, the host partly hidden), CORE-17's sender made
// in its own lazy chunk, and the login form's tools for a new account. Nothing here holds a
// credential: a new account's fields live in the screen's model, and its draft goes straight to
// the sender.
import type { AccountDraft, AccountView, HandoffService } from '@salon/core/app';
import type { FieldError, Result } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { CleanServer, LoginFields, PasteReader } from '../onboarding/types.ts';

/**
 * Whether this device can send to a TV (ADR-0012 §11): a companion that offers the handoff answered
 * (`yes`), none did or it doesn't offer it (`no`), or its `/capabilities` isn't in yet (`unknown`:
 * the root asks once, after the first paint, CORE-12).
 */
export type HandoffAvailability = 'unknown' | 'yes' | 'no';

/** The phone's side of CORE-17's HandoffService. */
export type HandoffSender = Pick<HandoffService, 'send' | 'sendNew'>;

/** A new account's form (05 §4.3.2 "the three fields with smart paste"), over the root's tools. */
export interface SendForm {
  /**
   * The fields as a draft (`AccountService.draft`: the credentials go to the logger's redactor), or
   * the refused fields (`baseUrl`, `username`, `password`). Sends nothing.
   */
  draft(fields: LoginFields): Result<AccountDraft, readonly FieldError[]>;
  /** Smart paste's reader (CORE-04a), as the account form's: a lazy chunk, asked for on opening. */
  pasteReader(): Promise<PasteReader>;
  /** The server field's clean-up, as the account form's. */
  cleanServer(text: string): CleanServer;
  /** US-04 AC1's nickname: the host partly hidden and today's date; never a user name. */
  nickname(server: string): string;
}

/** What `sendToTvFeature` takes. */
export interface SendToTvDeps {
  readonly available: ReadableStore<HandoffAvailability>;
  /** The saved accounts in Accounts' order (CORE-11a's `SessionService.accounts`). */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** The sender, made in its lazy chunk at the first send (Valibot comes with it). */
  readonly sender: () => Promise<HandoffSender>;
  readonly form: SendForm;
  /** The Accounts manager: OK without the companion opens it (05 §4.3). */
  readonly manage: string;
  /** Welcome: where Done and OK go with no saved account and nothing below the screen. */
  readonly welcome: string;
}
