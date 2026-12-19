// The closed error list (03 §6.1; DIAG-03, US-51; ADR-0004 §7 for CATEGORY_TOO_LARGE).
// Contract file (CORE-01), owned by the TL: a new code or operation is a contract PR, together with
// its words and actions in `ui/errors.ts` (07 §7.2 rule 7). The core never produces text for the
// user: it returns a code plus parameters, and the UI translates them (03 §3.1 rule 5).

/** Every code the app can show or log. Closed: anything else becomes `UNKNOWN`. */
export const ERROR_CODES = [
  'AUTH_REFUSED',
  'ACCOUNT_EXPIRED',
  'ACCOUNT_DISABLED',
  'ACCOUNT_BUSY',
  'PROVIDER_UNREACHABLE',
  'PROVIDER_DOWN',
  'DEVICE_OFFLINE',
  'NOT_XTREAM',
  'FORMAT_UNSUPPORTED',
  'TITLE_REMOVED',
  'STREAM_FAILED',
  'COMPANION_UNAVAILABLE',
  'HANDOFF_CODE_EXPIRED',
  'HANDOFF_RATE_LIMITED',
  'STORAGE_FULL',
  'STORAGE_LOST',
  'CATEGORY_TOO_LARGE',
  'DATA_PARTIAL',
  'UNKNOWN',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * What the app was doing when it failed (03 §6.1 `op`), so a message can name it ("Couldn't open
 * this category", M9). Closed like the codes: the UI maps `code + op` in one table.
 */
export const OPERATION_IDS = [
  'start',
  'check-account',
  'save-account',
  'replace-account',
  'switch-account',
  'rename-account',
  'remove-account',
  // US-10 AC3.
  'remove-all-accounts',
  'load-categories',
  'load-category',
  'load-detail',
  'load-epg',
  'play',
  'open-external',
  'load-library',
  'save-library',
  // US-40 AC4, US-53.
  'clear-progress',
  // Device settings: interface language, track preferences (US-44 AC8), UI mode.
  'save-settings',
  'clear-cache',
  // US-53.
  'reset-app',
  'probe-companion',
  // v0.2
  'search',
  'send-handoff',
  'receive-handoff',
  'export',
  'import',
] as const;
export type OperationId = (typeof OPERATION_IDS)[number];

/**
 * The one error shape that crosses a layer (04 §7.3). Plain data: it survives the worker boundary
 * and storage as is. Thrown and rejected as an {@link AppFailure}.
 */
export interface AppError {
  readonly code: ErrorCode;
  readonly op: OperationId;
  readonly httpStatus?: number;
  /** From `Retry-After` when the transport could read it (`HttpResponse.retryAfterMs`); honoured up to 8 s (03 §6.2). */
  readonly retryAfterMs?: number;
  /** CATEGORY_TOO_LARGE: the size at which the byte guard stopped reading (ADR-0004 §7). */
  readonly approxBytes?: number;
  /** DATA_PARTIAL: how many items the adapter skipped. */
  readonly skipped?: number;
  /** Already redacted; shown only under "Details". Never a raw exception message. */
  readonly details?: string;
}

/** The optional fields of an AppError. */
export type AppErrorExtra = Omit<AppError, 'code' | 'op'>;

/**
 * What code throws and promises reject with: an Error (so stacks work and the `only-throw-error`
 * lint passes) that carries an AppError. Its message holds only the code and the operation.
 */
export class AppFailure extends Error {
  readonly error: AppError;

  constructor(error: AppError) {
    super(`${error.code} during ${error.op}`);
    this.name = 'AppFailure';
    this.error = error;
  }
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

export function isOperationId(value: unknown): value is OperationId {
  return typeof value === 'string' && (OPERATION_IDS as readonly string[]).includes(value);
}

export function appError(code: ErrorCode, op: OperationId, extra: AppErrorExtra = {}): AppError {
  return { ...extra, code, op };
}

/** `throw fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes })`. */
export function fail(code: ErrorCode, op: OperationId, extra?: AppErrorExtra): AppFailure {
  return new AppFailure(appError(code, op, extra));
}

const isNumber = (v: unknown): boolean => v === undefined || typeof v === 'number';

/**
 * True when `value` has the shape of an AppError, for example one that crossed the worker boundary
 * (CORE-02). Structural only: the value may be an Error or carry other fields (a message, a URL).
 * Keep or forward it only through {@link toAppError}, which copies the known fields.
 */
export function isAppError(value: unknown): value is AppError {
  if (typeof value !== 'object' || value === null) return false;
  const get = (key: keyof AppError): unknown => Reflect.get(value, key);
  return (
    isErrorCode(get('code')) &&
    isOperationId(get('op')) &&
    isNumber(get('httpStatus')) &&
    isNumber(get('retryAfterMs')) &&
    isNumber(get('approxBytes')) &&
    isNumber(get('skipped')) &&
    (get('details') === undefined || typeof get('details') === 'string')
  );
}

/**
 * Any caught value as a fresh AppError: an AppFailure's error or a well-formed AppError, copied
 * field by field; anything else as `UNKNOWN` for `op`. Only the AppError fields are copied, never
 * a message, a stack or any other field: a foreign error may hold a URL with credentials, and
 * only the redactor may turn such text into `details` (AGENTS.md rule 12). The result is plain
 * data, safe to store, to send across the worker boundary (CORE-02) and to show under Details.
 */
export function toAppError(caught: unknown, op: OperationId): AppError {
  const candidate = caught instanceof AppFailure ? caught.error : caught;
  if (!isAppError(candidate)) return appError('UNKNOWN', op);
  const { code, op: failedOp, httpStatus, retryAfterMs, approxBytes, skipped, details } = candidate;
  const extra: { -readonly [K in keyof AppErrorExtra]: AppErrorExtra[K] } = {};
  if (httpStatus !== undefined) extra.httpStatus = httpStatus;
  if (retryAfterMs !== undefined) extra.retryAfterMs = retryAfterMs;
  if (approxBytes !== undefined) extra.approxBytes = approxBytes;
  if (skipped !== undefined) extra.skipped = skipped;
  if (details !== undefined) extra.details = details;
  return appError(code, failedOp, extra);
}
