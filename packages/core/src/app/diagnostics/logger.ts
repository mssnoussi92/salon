// The redacting logger (CORE-03; 03 §6.6, §3.1 rule 6, §3.4; SEC-02, US-52 AC3; AGENTS.md rule 12).
// One per thread. Every entry is redacted before anything keeps or sees it: the message, each
// field key and each field value (strings, and numbers whose digits hold a secret). A field whose
// key names a secret (`password`, `userPassword`, `token`, ...) is masked whatever its value.
// Text is capped only after redaction, so a cut never leaves part of a secret the redactor saw.
//
// - Main thread: `createLogger({ thread: 'main', ... })`; its `onEntry` feeds the `salon-diag`
//   persistence (log-persistence.ts); the worker's entries arrive through `ingest`, which redacts
//   them again with the main thread's secrets (03 §3.4).
// - Worker: `createLogger({ thread: 'worker', ... })`, whose `onEntry` forwards each entry on
//   CORE-02's event channel (CORE-07c wires it).
import { LOG_LEVELS, REDACTED_QUERY_KEYS } from '../../ports/index.ts';
import type {
  Clock,
  LogEntry,
  LogFields,
  LogLevel,
  LogValue,
  Logger,
  Redactor,
  Unsubscribe,
} from '../../ports/index.ts';
import { MASK, createRedactor } from './redactor.ts';
import { createRingBuffer } from './ring-buffer.ts';

/** The in-memory ring (03 §6.6). */
export const LOG_MEMORY_CAPACITY = 500;
/** Caps, applied after redaction: an entry stays small in memory, in `salon-diag` and in a report. */
export const MAX_MESSAGE_LENGTH = 500;
export const MAX_FIELD_LENGTH = 200;
export const MAX_FIELDS = 16;
const MAX_KEY_LENGTH = 40;
const ELLIPSIS = '…';

export interface LoggerOptions {
  readonly thread: LogEntry['thread'];
  /** `now()` stamps each entry. */
  readonly clock: Pick<Clock, 'now'>;
  /** Default: a new one with no secrets. */
  readonly redactor?: Redactor;
  /** Entries below it are dropped. Default `info`; the composition root picks per build. */
  readonly level?: LogLevel;
  /** Default {@link LOG_MEMORY_CAPACITY}. */
  readonly capacity?: number;
}

/** The `Logger` port plus what the thread's composition root and Diagnostics need. */
export interface AppLogger extends Logger {
  /**
   * Keeps an entry logged on another thread (the worker's, forwarded by CORE-02), after checking
   * its shape and redacting it again with this logger's secrets. A malformed entry is dropped.
   */
  ingest(entry: LogEntry): void;
  /**
   * Replaces the exact secrets (every saved account's; refreshed on save, replace and remove)
   * and redacts the entries still in memory again with them.
   */
  setSecrets(values: readonly string[]): void;
  /**
   * An entry from elsewhere (`salon-diag`, another thread) checked and redacted with the current
   * secrets, or `undefined` when it isn't an entry. Ignores the level.
   */
  redactEntry(entry: unknown): LogEntry | undefined;
  /** The in-memory ring, oldest first (a copy). */
  entries(): LogEntry[];
  /** Called with each kept entry, already redacted. A listener that throws is ignored. */
  onEntry(listener: (entry: LogEntry) => void): Unsubscribe;
  /** Empties the in-memory ring ("Reset app"). */
  clear(): void;
}

const rank = (level: LogLevel): number => LOG_LEVELS.indexOf(level);
const isLevel = (value: unknown): value is LogLevel =>
  typeof value === 'string' && (LOG_LEVELS as readonly string[]).includes(value);
const isThread = (value: unknown): value is LogEntry['thread'] =>
  value === 'main' || value === 'worker';

/** Shortens text to `max` characters, the ellipsis included, without splitting a surrogate pair. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end) + ELLIPSIS;
}

/** `password`, `userPassword`, `lvtoken`, `accessToken`: any key ending in a redacted key. */
function namesSecret(key: string): boolean {
  const lower = key.toLowerCase();
  return REDACTED_QUERY_KEYS.some((secretKey) => lower.endsWith(secretKey));
}

/** A field's value as kept, or `undefined` to drop the field (`undefined`, or not a scalar). */
function fieldValue(key: string, value: unknown, redactor: Redactor): LogValue {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (namesSecret(key)) return MASK;
    const digits = String(value);
    const redacted = redactor.redact(digits);
    return redacted === digits ? value : clip(redacted, MAX_FIELD_LENGTH);
  }
  if (typeof value === 'string') {
    return namesSecret(key) ? MASK : clip(redactor.redact(value), MAX_FIELD_LENGTH);
  }
  return undefined;
}

/** Scalars only (03 §6.6): anything else that reaches here at run time is dropped, never stringified. */
function redactFields(fields: unknown, redactor: Redactor): LogFields | undefined {
  if (typeof fields !== 'object' || fields === null) return undefined;
  const kept: [string, LogValue][] = [];
  for (const key of Object.keys(fields)) {
    if (kept.length === MAX_FIELDS) break;
    const value = fieldValue(key, Reflect.get(fields, key), redactor);
    if (value !== undefined) kept.push([clip(redactor.redact(key), MAX_KEY_LENGTH), value]);
  }
  // fromEntries defines own properties, so a `__proto__` key stays a plain field.
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

function makeEntry(
  redactor: Redactor,
  at: number,
  level: LogLevel,
  thread: LogEntry['thread'],
  message: string,
  fields: unknown,
): LogEntry {
  const text = clip(redactor.redact(message), MAX_MESSAGE_LENGTH);
  const kept = redactFields(fields, redactor);
  return kept === undefined
    ? { at, level, thread, message: text }
    : { at, level, thread, message: text, fields: kept };
}

export function createLogger(options: LoggerOptions): AppLogger {
  const { thread, clock } = options;
  const redactor = options.redactor ?? createRedactor();
  const minRank = rank(options.level ?? 'info');
  const ring = createRingBuffer<LogEntry>(options.capacity ?? LOG_MEMORY_CAPACITY);
  const listeners = new Set<(entry: LogEntry) => void>();

  const redactEntry = (entry: unknown): LogEntry | undefined => {
    if (typeof entry !== 'object' || entry === null) return undefined;
    const get = (key: keyof LogEntry): unknown => Reflect.get(entry, key);
    const level = get('level');
    const from = get('thread');
    const message = get('message');
    const at = get('at');
    if (!isLevel(level) || !isThread(from) || typeof message !== 'string') return undefined;
    const when = typeof at === 'number' && Number.isFinite(at) ? at : clock.now();
    return makeEntry(redactor, when, level, from, message, get('fields'));
  };

  const keep = (entry: LogEntry): void => {
    ring.push(entry);
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener(entry);
      } catch {
        // A listener (persistence, forwarding) never breaks logging, and never logs from here.
      }
    }
  };

  const write = (level: LogLevel, message: string, fields: LogFields | undefined): void => {
    if (rank(level) < minRank) return;
    keep(makeEntry(redactor, clock.now(), level, thread, message, fields));
  };

  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    ingest(entry) {
      const clean = redactEntry(entry);
      if (clean !== undefined && rank(clean.level) >= minRank) keep(clean);
    },
    setSecrets(values) {
      redactor.setSecrets(values);
      ring.update((entry) => redactEntry(entry) ?? entry);
    },
    redactEntry,
    entries: () => ring.toArray(),
    onEntry(listener) {
      const own = (entry: LogEntry): void => listener(entry);
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
    clear: () => ring.clear(),
  };
}
