// The last 200 log entries in `salon-diag` (CORE-03; 03 §5.3, §6.6), on the main thread.
// Entries are written in batches: one transaction a second at most, an `error` at once (so a crash
// right after it keeps it). The composition root also calls `flush()` when the page is hidden
// (`Lifecycle` `hidden`). Each entry is redacted again when written and when read back, with the
// secrets known then: an entry logged while a new account was being validated, before
// `setSecrets` knew it, is cleaned once the account is saved.
//
// Persistence is best effort: a failed write drops its batch and counts it; after three failures
// in a row persistence stops for the session and the entries stay in memory only, so a broken
// database can't keep a timer and a transaction going every second. It never logs, so it can't
// feed itself.
import type { Clock, LogEntry, Unsubscribe } from '../../ports/index.ts';
import type { DiagRing } from './diag-db.ts';
import type { AppLogger } from './logger.ts';

/** How long entries wait to be written together. */
export const LOG_FLUSH_DELAY_MS = 1000;
const MAX_FAILURES_IN_A_ROW = 3;

export interface LogPersistenceOptions {
  /** The main thread's logger: its entries, the worker's included. */
  readonly logger: AppLogger;
  /** `createDiagRing(db, 'logs')`. */
  readonly ring: DiagRing<LogEntry>;
  readonly clock: Pick<Clock, 'after'>;
  /** Default {@link LOG_FLUSH_DELAY_MS}. */
  readonly delayMs?: number;
}

export interface LogPersistenceStats {
  /** Entries lost to failed writes this session. */
  readonly dropped: number;
  /** True once persistence stopped (three failed writes in a row, or `stop()`). */
  readonly stopped: boolean;
}

export interface LogPersistence {
  /** Writes what is waiting now. Never rejects. */
  flush(): Promise<void>;
  /**
   * The persisted entries, this session's and earlier ones, oldest first, redacted again with the
   * current secrets. Empty when `salon-diag` can't be read: Diagnostics still has the memory ring.
   */
  history(): Promise<LogEntry[]>;
  /** Forgets the waiting entries and empties the store ("Reset app"). Rejects with the Db's AppFailure. */
  clear(): Promise<void>;
  stats(): LogPersistenceStats;
  /** Stops listening and drops the timer; what is waiting stays unwritten (`flush()` first). */
  stop(): void;
}

const isEntry = (entry: LogEntry | undefined): entry is LogEntry => entry !== undefined;

export function createLogPersistence(options: LogPersistenceOptions): LogPersistence {
  const { logger, ring, clock } = options;
  const delayMs = options.delayMs ?? LOG_FLUSH_DELAY_MS;
  let waiting: LogEntry[] = [];
  let cancelTimer: Unsubscribe | undefined;
  let timerIsImmediate = false;
  let writing: Promise<void> = Promise.resolve();
  let dropped = 0;
  let failuresInARow = 0;
  let stopped = false;

  const disarm = (): void => {
    cancelTimer?.();
    cancelTimer = undefined;
  };

  const write = async (): Promise<void> => {
    const batch = waiting;
    waiting = [];
    if (batch.length === 0 || stopped) return;
    try {
      await ring.append(batch.map((entry) => logger.redactEntry(entry)).filter(isEntry));
      failuresInARow = 0;
    } catch {
      dropped += batch.length;
      failuresInARow += 1;
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) stop();
    }
  };

  const flush = (): Promise<void> => {
    disarm();
    writing = writing.then(write);
    return writing;
  };

  const arm = (immediate: boolean): void => {
    if (cancelTimer !== undefined && (timerIsImmediate || !immediate)) return;
    disarm();
    timerIsImmediate = immediate;
    cancelTimer = clock.after(immediate ? 0 : delayMs, () => {
      cancelTimer = undefined;
      void flush();
    });
  };

  const unsubscribe = logger.onEntry((entry) => {
    waiting.push(entry);
    // Older ones would be overwritten by these anyway.
    if (waiting.length > ring.capacity) waiting.shift();
    arm(entry.level === 'error');
  });

  function stop(): void {
    stopped = true;
    unsubscribe();
    disarm();
    waiting = [];
  }

  return {
    flush,
    async history() {
      await flush();
      try {
        const values = await ring.readAll();
        return values.map((value) => logger.redactEntry(value)).filter(isEntry);
      } catch {
        return [];
      }
    },
    async clear() {
      waiting = [];
      disarm();
      await writing;
      await ring.clear();
    },
    stats: () => ({ dropped, stopped }),
    stop,
  };
}
