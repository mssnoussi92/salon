// The DiagnosticsService (CORE-14; 03 §2.3, §5.3, §6.6; DIAG-10, US-52; PRD §1.4 M8), on the main
// thread: the perf log, the key log, the M8 counters and the last errors, kept in memory and in
// `salon-diag`, with CORE-03's log persistence. US-52a shows `snapshot()`.
//
// - Recording is synchronous and cheap (a ring push), so a key press or a first frame never waits.
//   What is new is written in batches, one transaction per store a second at most and none while
//   idle, at once on `flush()` (the root calls it when the page is hidden), like the log.
// - `salon-diag` opens on the first write or on `ready()`, after start-up, never before the first
//   paint. Opening it reads what earlier sessions kept (the last 50 perf and key events, the
//   counters) in front of this session's. If it doesn't open, or three writes fail in a row,
//   everything stays in memory for the session (`storage: 'memory-only'`).
// - No credentials, hosts or stream URLs (US-52 AC3; AGENTS.md rule 12): items are kind and the
//   provider's id, which goes through the logger's redactor when kept and again when read back;
//   an error's details too. Key events hold key names only (US-11b logs nothing typed in a field).
import {
  splitItemKey,
  toAppError,
  type AppError,
  type ErrorCode,
  type OperationId,
} from '../../domain/index.ts';
import type { Clock, Db, LogEntry, Unsubscribe } from '../../ports/index.ts';
import {
  NO_COUNTS,
  addCounts,
  isEmpty,
  m8Of,
  readCounters,
  type FailurePhase,
  type M8Summary,
  type PlayCounters,
} from './counters.ts';
import {
  DIAG_COUNTERS_STORE,
  DIAG_RING_CAPACITY,
  createDiagRing,
  type DiagRing,
  type DiagRingStore,
} from './diag-db.ts';
import { keyEventOf, readKeyEvent, type KeyEvent, type KeyInput } from './key-events.ts';
import { createLogPersistence } from './log-persistence.ts';
import type { AppLogger } from './logger.ts';
import {
  perfEventOf,
  readPerfEvent,
  summarize,
  type PerfEvent,
  type PerfSpan,
  type PerfSummary,
} from './perf-log.ts';
import { createRingBuffer, type RingBuffer } from './ring-buffer.ts';

/** How long new events wait to be written together. */
export const DIAG_FLUSH_DELAY_MS = 1000;
/** The last errors Diagnostics lists (in memory: the log keeps them across sessions). */
export const DIAG_ERRORS_KEPT = 20;
/** The one record of the `counters` store. */
export const COUNTERS_KEY = 'plays';
const MAX_FAILURES_IN_A_ROW = 3;
const MAX_DETAILS_LENGTH = 200;

/** An error the app showed or met, for Diagnostics' "last errors" (03 §6.6): code + redacted details. */
export interface ErrorRecord {
  /** Epoch ms. */
  readonly at: number;
  readonly code: ErrorCode;
  readonly op: OperationId;
  readonly httpStatus?: number;
  readonly details?: string;
}

/**
 * `closed`: not opened yet (it opens on the first write or `ready()`); `open`; `memory-only`: it
 * didn't open, or three writes in a row failed: this session's events stay in memory only.
 */
export type DiagStorageState = 'closed' | 'open' | 'memory-only';

/** What US-52a shows (05 §4.13) and its "Show report as text" prints. Oldest first everywhere. */
export interface DiagnosticsSnapshot {
  /** Epoch ms. */
  readonly takenAt: number;
  /** The last 50 events, earlier sessions' first once `salon-diag` is read. */
  readonly perf: readonly PerfEvent[];
  /** P50/P90 per type over `perf`. */
  readonly summary: readonly PerfSummary[];
  readonly counters: PlayCounters;
  readonly m8: M8Summary;
  /** The last 50 keys received. */
  readonly keys: readonly KeyEvent[];
  readonly errors: readonly ErrorRecord[];
  /** This session's log (the logger's memory ring); earlier sessions': `logHistory()`. */
  readonly logs: readonly LogEntry[];
  readonly storage: {
    readonly state: DiagStorageState;
    /** Events and log entries lost to failed writes this session. */
    readonly dropped: number;
  };
}

export interface DiagnosticsDeps {
  readonly clock: Pick<Clock, 'now' | 'after'>;
  /** The main thread's logger: its redactor cleans ids and details; its entries are persisted. */
  readonly logger: AppLogger;
  /** Opens `salon-diag` (`() => openDiagDb(storage)`), once. Absent: memory only. */
  readonly open?: () => Promise<Db>;
  /** Default {@link DIAG_FLUSH_DELAY_MS}. */
  readonly delayMs?: number;
}

export interface DiagnosticsService {
  /** A timed span (perf-log.ts). Marks out of order are dropped. An ItemKey given as the id is cut to its provider id. */
  recordSpan(span: PerfSpan): void;
  /** A key the input source received (US-11b's `KeyLogEntry`). */
  recordKey(key: KeyInput): void;
  /** A play showed its first frame (M8). */
  countStart(): void;
  /** A play failed before its first frame (`start`, M8) or after it (`playing`). */
  countFailure(code: ErrorCode, phase: FailurePhase): void;
  /** An error for the "last errors" list: its known fields, the details redacted again. */
  recordError(error: AppError): void;
  /** Everything known now, earlier sessions' included once `ready()` resolved. Synchronous. */
  snapshot(): DiagnosticsSnapshot;
  /** Opens `salon-diag` and reads what earlier sessions kept, if not done yet. Never rejects. */
  ready(): Promise<void>;
  /** The persisted log, earlier sessions' included, redacted again. Never rejects. */
  logHistory(): Promise<LogEntry[]>;
  /** Called after anything new is recorded or read (a Diagnostics screen showing it live). */
  onChange(listener: () => void): Unsubscribe;
  /** Writes what waits now, the log's included. Never rejects. */
  flush(): Promise<void>;
  /** Forgets the perf log, the key log, the counters and the errors, here and in `salon-diag`. */
  clear(): Promise<void>;
  /** Stops the timers and the log persistence and closes `salon-diag`: `flush()` first. */
  dispose(): void;
}

/** What waits to be written. */
interface Batch {
  readonly perf: PerfEvent[];
  readonly keys: KeyEvent[];
  counts: PlayCounters;
}

const emptyBatch = (): Batch => ({ perf: [], keys: [], counts: NO_COUNTS });

/** Earlier sessions' values in front of this session's, the newest `capacity` kept. */
function refill<T>(ring: RingBuffer<T>, older: readonly T[]): void {
  const session = ring.toArray();
  ring.clear();
  for (const value of [...older, ...session]) ring.push(value);
}

export function createDiagnosticsService(deps: DiagnosticsDeps): DiagnosticsService {
  const { clock, logger } = deps;
  const delayMs = deps.delayMs ?? DIAG_FLUSH_DELAY_MS;
  const perf = createRingBuffer<PerfEvent>(DIAG_RING_CAPACITY.perf);
  const keys = createRingBuffer<KeyEvent>(DIAG_RING_CAPACITY.keys);
  const errors = createRingBuffer<ErrorRecord>(DIAG_ERRORS_KEPT);
  let counters: PlayCounters = NO_COUNTS;
  let waiting = emptyBatch();
  let storage: DiagStorageState = deps.open === undefined ? 'memory-only' : 'closed';
  let dropped = 0;
  let failuresInARow = 0;
  let disposed = false;
  let cancelTimer: Unsubscribe | undefined;
  let writing: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  /** Through the logger's redactor, with the secrets it knows now. */
  const redact = (text: string): string =>
    logger.redactEntry({ at: 0, level: 'debug', thread: 'main', message: text })?.message ?? '';
  const cleanPerf = (event: PerfEvent): PerfEvent =>
    event.id === undefined ? event : { ...event, id: redact(event.id) };

  const changed = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A view's listener never breaks recording, and never logs from here.
      }
    }
  };

  /** Earlier sessions' events in front of this session's; their counters added to these. */
  async function load(db: Db): Promise<void> {
    try {
      const [oldPerf, oldKeys, oldCounts] = await Promise.all([
        createDiagRing(db, 'perf').readAll(),
        createDiagRing(db, 'keys').readAll(),
        db.get<unknown>(DIAG_COUNTERS_STORE, COUNTERS_KEY),
      ]);
      const readPerf = oldPerf.flatMap((value) => {
        const event = readPerfEvent(value);
        return event === undefined ? [] : [cleanPerf(event)];
      });
      const readKeys = oldKeys.flatMap((value) => {
        const event = readKeyEvent(value);
        return event === undefined ? [] : [event];
      });
      refill(perf, readPerf);
      refill(keys, readKeys);
      counters = addCounts(readCounters(oldCounts), counters);
    } catch {
      // Earlier sessions' events stay unread; this session's are kept and written.
    }
  }

  let opening: Promise<Db | undefined> | undefined;
  /** `salon-diag`, opened and read once; undefined when it can't be. */
  const database = (): Promise<Db | undefined> => {
    if (opening !== undefined) return opening;
    const { open } = deps;
    opening =
      open === undefined
        ? Promise.resolve(undefined)
        : Promise.resolve()
            .then(open)
            .then(
              async (db) => {
                await load(db);
                if (storage === 'closed') storage = 'open';
                changed();
                return db;
              },
              () => {
                storage = 'memory-only';
                changed();
                return undefined;
              },
            );
    return opening;
  };

  /** CORE-03's ring for the log, over the database once it is open. */
  const lazyRing = <T>(store: DiagRingStore): DiagRing<T> => {
    const ring = async (): Promise<DiagRing<T>> => {
      const db = await database();
      if (db === undefined) throw new Error('salon-diag is not open');
      return createDiagRing<T>(db, store);
    };
    return {
      capacity: DIAG_RING_CAPACITY[store],
      append: async (values) => (await ring()).append(values),
      readAll: async () => (await ring()).readAll(),
      clear: async () => (await ring()).clear(),
    };
  };
  const logs = createLogPersistence({ logger, ring: lazyRing<LogEntry>('logs'), clock, delayMs });

  const disarm = (): void => {
    cancelTimer?.();
    cancelTimer = undefined;
  };

  const write = async (): Promise<void> => {
    const batch = waiting;
    waiting = emptyBatch();
    const size = batch.perf.length + batch.keys.length + (isEmpty(batch.counts) ? 0 : 1);
    if (size === 0 || storage === 'memory-only') return;
    const db = await database();
    if (db === undefined) return;
    try {
      await createDiagRing<PerfEvent>(db, 'perf').append(batch.perf);
      await createDiagRing<KeyEvent>(db, 'keys').append(batch.keys);
      if (!isEmpty(batch.counts)) {
        await db.tx([DIAG_COUNTERS_STORE], 'readwrite', async (t) => {
          const stored = readCounters(await t.get<unknown>(DIAG_COUNTERS_STORE, COUNTERS_KEY));
          await t.put(DIAG_COUNTERS_STORE, {
            key: COUNTERS_KEY,
            ...addCounts(stored, batch.counts),
          });
        });
      }
      failuresInARow = 0;
    } catch {
      dropped += size;
      failuresInARow += 1;
      if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        storage = 'memory-only';
        waiting = emptyBatch();
        disarm();
        changed();
      }
    }
  };

  const flushOwn = (): Promise<void> => {
    disarm();
    writing = writing.then(write);
    return writing;
  };

  const arm = (): void => {
    if (cancelTimer !== undefined || disposed) return;
    cancelTimer = clock.after(delayMs, () => {
      cancelTimer = undefined;
      void flushOwn();
    });
  };

  /** Keeps a new value in memory, and for `salon-diag` unless it is out of use. */
  const keep = <T>(ring: RingBuffer<T>, queue: T[], value: T): void => {
    ring.push(value);
    if (storage !== 'memory-only' && !disposed) {
      queue.push(value);
      // Older ones would be overwritten in the ring by these anyway.
      if (queue.length > ring.capacity) queue.shift();
      arm();
    }
    changed();
  };

  const count = (delta: Omit<PlayCounters, 'since'>): void => {
    const stamped = { since: clock.now(), ...delta };
    counters = addCounts(counters, stamped);
    if (storage !== 'memory-only' && !disposed) {
      waiting.counts = addCounts(waiting.counts, stamped);
      arm();
    }
    changed();
  };

  return {
    recordSpan(span) {
      const id = span.id === undefined ? undefined : (splitItemKey(span.id)?.providerId ?? span.id);
      const event = perfEventOf(id === undefined ? span : { ...span, id }, clock.now());
      if (event !== undefined) keep(perf, waiting.perf, cleanPerf(event));
    },
    recordKey(key) {
      keep(keys, waiting.keys, keyEventOf(key, clock.now()));
    },
    countStart() {
      count({ started: 1, failed: {}, dropped: {} });
    },
    countFailure(code, phase) {
      const one = { [code]: 1 };
      count({
        started: 0,
        failed: phase === 'start' ? one : {},
        dropped: phase === 'playing' ? one : {},
      });
    },
    recordError(error) {
      const { code, op, httpStatus, details } = toAppError(error, error.op);
      const record: { -readonly [K in keyof ErrorRecord]: ErrorRecord[K] } = {
        at: clock.now(),
        code,
        op,
      };
      if (httpStatus !== undefined) record.httpStatus = httpStatus;
      if (details !== undefined) record.details = redact(details).slice(0, MAX_DETAILS_LENGTH);
      errors.push(record);
      changed();
    },
    snapshot() {
      const events = perf.toArray();
      return {
        takenAt: clock.now(),
        perf: events,
        summary: summarize(events),
        counters,
        m8: m8Of(counters),
        keys: keys.toArray(),
        errors: errors.toArray(),
        logs: logger.entries(),
        storage: { state: storage, dropped: dropped + logs.stats().dropped },
      };
    },
    async ready() {
      await database();
    },
    logHistory: () => logs.history(),
    onChange(listener) {
      const own = (): void => listener();
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
    async flush() {
      if (disposed) return;
      await Promise.all([flushOwn(), logs.flush()]);
    },
    async clear() {
      const db = await database();
      await writing;
      perf.clear();
      keys.clear();
      errors.clear();
      counters = NO_COUNTS;
      waiting = emptyBatch();
      disarm();
      changed();
      if (db === undefined) return;
      try {
        await createDiagRing(db, 'perf').clear();
        await createDiagRing(db, 'keys').clear();
        await db.delete(DIAG_COUNTERS_STORE, COUNTERS_KEY);
      } catch {
        // What is left goes at the next "Reset app" (its databases are deleted).
      }
    },
    dispose() {
      disposed = true;
      disarm();
      logs.stop();
      listeners.clear();
      void opening?.then((db) => db?.close());
    },
  };
}
