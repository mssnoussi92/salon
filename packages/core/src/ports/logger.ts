// Logging and its redaction contract (03 §6.6; SEC-02; AGENTS.md rule 12; 04 §7.3).
// Contract file (CORE-01): a change needs an ADR. The type names `Logger` and `PlaybackSource` are
// what the lint rule `salon/no-raw-stream-url-log` matches (FND-05): keep them.
// The redactor and the ring buffers are CORE-03.

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Scalars only, so the redactor sees every string and a whole object (a PlaybackSource, an error) can't be logged by accident. */
export type LogValue = string | number | boolean | null | undefined;
export type LogFields = Readonly<Record<string, LogValue>>;

/**
 * The only way to log (no `console` in src/). Every message and every string field goes through
 * the {@link Redactor} before it is kept or shown: the caller never redacts, and never logs a
 * stream URL (`PlaybackSource.url`) or a whole PlaybackSource, redacted or not. Log the item kind
 * and ID, and an AppError as its `code` and `op`.
 */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

/** One redacted entry, as the ring buffers (500 in memory, 200 in `salon-diag`) and Diagnostics keep it. */
export interface LogEntry {
  /** Epoch ms. */
  readonly at: number;
  readonly level: LogLevel;
  /** `main` or `worker`: the worker forwards its entries to the main thread (03 §6.6). */
  readonly thread: 'main' | 'worker';
  readonly message: string;
  readonly fields?: LogFields;
}

/** Query parameters whose values are always masked (03 §6.6). */
export const REDACTED_QUERY_KEYS = ['username', 'password', 'token', 'lvtoken'] as const;
/** Stream path kinds whose `/<kind>/<user>/<pass>/` segments become `/<kind>/U•••/•••/` (03 §6.6). */
export const REDACTED_PATH_KINDS = ['live', 'movie', 'series', 'timeshift'] as const;

/**
 * What the Logger applies to every message and string field (03 §6.6), in this order:
 * 1. every exact string from `secretsForRedaction()` of every saved account;
 * 2. the path pattern `/(live|movie|series|timeshift)/<u>/<p>/` → `/$1/U•••/•••/`;
 * 3. the values of the {@link REDACTED_QUERY_KEYS} query parameters.
 */
export interface Redactor {
  /** Replaces the list of exact secrets (all saved accounts; refreshed on save, replace and remove). */
  setSecrets(values: readonly string[]): void;
  redact(text: string): string;
}
