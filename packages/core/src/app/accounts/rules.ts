// Small rules the account services share (CORE-11a).
import { AppFailure, fail, toAppError } from '../../domain/index.ts';
import type { AccountStatus, OperationId, SourceSecrets } from '../../domain/index.ts';
import { outOf } from '../sources/taking-part.ts';
import type { AccountView, OutReason } from './types.ts';

/** Any failure as an AppFailure for `op`, keeping its code and details (no message is copied). */
export function failAs(caught: unknown, op: OperationId): AppFailure {
  return new AppFailure({ ...toAppError(caught, op), op });
}

/** US-04 AC3, US-08 AC4: an Expired, Banned or Disabled account is never saved over a working one. */
export function refuseUnusable(status: AccountStatus, op: OperationId): void {
  if (status.state === 'expired') throw fail('ACCOUNT_EXPIRED', op);
  if (status.state === 'banned' || status.state === 'disabled') throw fail('ACCOUNT_DISABLED', op);
}

/**
 * Why a saved account is out, or null (ADR-0012 §7, §8, §10): expired or disabled as for several
 * accounts together (ADR-0020 §1.5), or a login the provider refused at this page's last check.
 */
export function outReason(view: AccountView): OutReason | null {
  return outOf(view) ?? (view.checkError?.code === 'AUTH_REFUSED' ? 'refused' : null);
}

/** Longer nicknames are cut (a row shows one line). */
const MAX_NICKNAME_LENGTH = 60;
// Control characters, and the line and paragraph separators, as plain spaces.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** A nickname as stored: one line, trimmed, at most 60 characters; null when nothing is left. */
export function cleanNickname(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const clean = text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  // By code point, so a character outside the BMP is never cut in half.
  return clean === '' ? null : Array.from(clean).slice(0, MAX_NICKNAME_LENGTH).join('').trim();
}

/** Whether the secrets hold anything a session could open with. */
export function holdsSecrets(secrets: SourceSecrets | undefined): secrets is SourceSecrets {
  if (secrets === undefined) return false;
  return [secrets.username, secrets.password, secrets.mac, secrets.token].some(
    (value) => typeof value === 'string' && value !== '',
  );
}
