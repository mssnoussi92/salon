// The account check's answer as an AccountStatus (CORE-04b; ONB-06, US-04, US-09; 03 §6.1;
// research §2.3): `user_info` and `server_info` from `player_api.php` without an action. The
// status holds no secret: the user name and password the panel echoes back are never read.
import {
  fail,
  type AccountState,
  type AccountStatus,
  type AppFailure,
  type ErrorCode,
  type OperationId,
} from '../../domain/index.ts';
import { notXtream } from './answer.ts';
import {
  fieldsOf,
  holdsSecret,
  readCount,
  readEpochMs,
  readFlag,
  readText,
  type Fields,
} from './values.ts';

type MutableStatus = { -readonly [K in keyof AccountStatus]: AccountStatus[K] };

/**
 * How the provider words an account's state (research §2.3); any other word is `unknown`. A Map,
 * not an object literal: the word is the provider's, and `constructor` or `__proto__` must not
 * find an inherited member (it would not cross the worker boundary or go into IndexedDB).
 */
const STATES: ReadonlyMap<string, AccountState> = new Map<string, AccountState>([
  ['active', 'active'],
  ['expired', 'expired'],
  ['banned', 'banned'],
  ['disabled', 'disabled'],
]);

export function accountState(word: string | undefined): AccountState {
  return (word === undefined ? undefined : STATES.get(word.toLowerCase())) ?? 'unknown';
}

/** The 03 §6.1 row an account state is shown with, if any. */
export function accountStateCode(state: AccountState): ErrorCode | undefined {
  if (state === 'expired') return 'ACCOUNT_EXPIRED';
  return state === 'banned' || state === 'disabled' ? 'ACCOUNT_DISABLED' : undefined;
}

/** Longer provider notices are cut: the check card and Details show a line or two. */
const MAX_MESSAGE_LENGTH = 500;
const MAX_TIMEZONE_LENGTH = 64;
/** A status word longer than this is not one: `rawState` is shown in the status chip. */
const MAX_RAW_STATE_LENGTH = 64;

/**
 * `exp_date`: Unix seconds; `null` is "no expiry" (US-09 AC2). `0` and `"0"` are read as no expiry
 * too (UNVERIFIED: some panels write it for unlimited accounts). Missing, `""` or unreadable → not
 * known (undefined).
 */
function readExpiry(fields: Fields): number | null | undefined {
  if (!('exp_date' in fields)) return undefined;
  const value = fields['exp_date'];
  const zero = value === 0 || (typeof value === 'string' && value.trim() === '0');
  return value === null || zero ? null : readEpochMs(value);
}

/** `allowed_output_formats` in lower case, without repeats; none known → undefined. */
function readFormats(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const formats: string[] = [];
  for (const entry of value) {
    const format = readText(entry)?.toLowerCase();
    if (format !== undefined && !formats.includes(format)) formats.push(format);
  }
  return formats.length > 0 ? formats : undefined;
}

/**
 * The AccountStatus of an account check's JSON (`body`), checked at `now` (device time, epoch ms).
 * Throws AUTH_REFUSED for `auth: 0` and NOT_XTREAM when there is no `user_info`. `secrets` are the
 * account's credentials: a provider message or status word that quotes one is dropped.
 *
 * `state` is the provider's word (Active, Expired, Banned, Disabled; any other is `unknown`, with
 * `rawState`), except that an Active account whose `exp_date` is not after the server's time
 * (`server_info.timestamp_now`) is `expired` (03 §6.1). Without the server's time the status
 * stands: the device clock may be wrong (US-09 AC3). `rawState` is left out when the word is over
 * 64 characters or quotes a credential.
 */
export function readAccountStatus(
  body: unknown,
  op: OperationId,
  now: number,
  secrets: readonly string[],
): AccountStatus {
  const root = Array.isArray(body) ? undefined : fieldsOf(body);
  const user = fieldsOf(root?.['user_info']);
  if (root === undefined || user === undefined) throw notXtream(op, 'shape');
  const auth = readFlag(user['auth']);
  // US-04 AC2: `auth: 0` is how a panel refuses the user name or password, on any action.
  if (auth === false) throw fail('AUTH_REFUSED', op);
  const rawState = readText(user['status']);
  if (auth !== true && rawState === undefined) throw notXtream(op, 'shape');
  const server = fieldsOf(root['server_info']) ?? {};
  const serverNow = readEpochMs(server['timestamp_now']);
  const expiresAt = readExpiry(user);

  let state = accountState(rawState);
  if (state === 'active' && typeof expiresAt === 'number' && serverNow !== undefined) {
    if (expiresAt <= serverNow) state = 'expired';
  }
  const status: MutableStatus = { state, checkedAt: now };
  // Like the message: shown as is (UX §2.3), so kept only when short and free of a credential.
  if (
    rawState !== undefined &&
    rawState.length <= MAX_RAW_STATE_LENGTH &&
    !holdsSecret(rawState, secrets)
  ) {
    status.rawState = rawState;
  }
  if (expiresAt !== undefined) status.expiresAt = expiresAt;

  const isTrial = readFlag(user['is_trial']);
  if (isTrial !== undefined) status.isTrial = isTrial;
  const maxConnections = readCount(user['max_connections']);
  if (maxConnections !== undefined) status.maxConnections = maxConnections;
  const activeConnections = readCount(user['active_cons']);
  if (activeConnections !== undefined) status.activeConnections = activeConnections;
  const allowedFormats = readFormats(user['allowed_output_formats']);
  if (allowedFormats !== undefined) status.allowedFormats = allowedFormats;
  const createdAt = readEpochMs(user['created_at']);
  if (createdAt !== undefined) status.createdAt = createdAt;

  const timezone = readText(server['timezone']);
  if (timezone !== undefined && timezone.length <= MAX_TIMEZONE_LENGTH) {
    status.serverTimezone = timezone;
  }
  // US-09 AC3: server time minus device time, so the countdown survives a wrong device clock.
  if (serverNow !== undefined) status.clockOffsetMs = serverNow - now;
  const message = readText(user['message']);
  if (message !== undefined && !holdsSecret(message, secrets)) {
    status.message = message.slice(0, MAX_MESSAGE_LENGTH);
  }
  return status;
}

/**
 * A list call answered with the account block (`user_info`) instead of a list: refused
 * (`auth: 0`, how panels answer wrong credentials on any action), or an account the panel no
 * longer serves (Expired, also by date; Banned; Disabled). Any other account block is NOT_XTREAM.
 * A refused or shapeless block throws its AUTH_REFUSED or NOT_XTREAM from `readAccountStatus`
 * directly. UNVERIFIED which panels answer an expired account's list call this way.
 */
export function accountBlockFailure(body: unknown, op: OperationId): AppFailure {
  const code = accountStateCode(readAccountStatus(body, op, 0, []).state);
  return code === undefined ? notXtream(op, 'shape') : fail(code, op);
}
