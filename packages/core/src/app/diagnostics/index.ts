// The DiagnosticsService (03 §2.3, §5.3, §6.6). CORE-03: the redactor, the redacting logger with its
// in-memory ring, and the `salon-diag` ring buffers with the log persistence. CORE-14: the perf log
// (DIAG-10) with its P50/P90, the M8 counters and the key log on the same rings, the service that
// keeps them with the log, and its playback and catalogue feeds.
export { MASK, createRedactor } from './redactor.ts';
export { createRingBuffer, type RingBuffer } from './ring-buffer.ts';
export {
  LOG_MEMORY_CAPACITY,
  MAX_FIELDS,
  MAX_FIELD_LENGTH,
  MAX_MESSAGE_LENGTH,
  createLogger,
  type AppLogger,
  type LoggerOptions,
} from './logger.ts';
export {
  DIAG_COUNTERS_STORE,
  DIAG_RING_CAPACITY,
  SALON_DIAG_VERSION,
  createDiagRing,
  openDiagDb,
  upgradeSalonDiag,
  type DiagRing,
  type DiagRingStore,
} from './diag-db.ts';
export {
  LOG_FLUSH_DELAY_MS,
  createLogPersistence,
  type LogPersistence,
  type LogPersistenceOptions,
  type LogPersistenceStats,
} from './log-persistence.ts';
export {
  MAX_PERF_ID_LENGTH,
  PERF_EVENT_TYPES,
  percentiles,
  perfEventOf,
  readPerfEvent,
  summarize,
  type Percentiles,
  type PerfEvent,
  type PerfEventType,
  type PerfOutcome,
  type PerfSpan,
  type PerfSummary,
} from './perf-log.ts';
export {
  FAILURE_SIDES,
  NO_COUNTS,
  addCounts,
  failureSide,
  m8Of,
  readCounters,
  type CodeCounts,
  type FailurePhase,
  type FailureSide,
  type M8Summary,
  type PlayCounters,
} from './counters.ts';
export {
  MAX_KEY_NAME_LENGTH,
  keyEventOf,
  readKeyEvent,
  type KeyEvent,
  type KeyInput,
} from './key-events.ts';
export {
  COUNTERS_KEY,
  DIAG_ERRORS_KEPT,
  DIAG_FLUSH_DELAY_MS,
  createDiagnosticsService,
  type DiagStorageState,
  type DiagnosticsDeps,
  type DiagnosticsService,
  type DiagnosticsSnapshot,
  type ErrorRecord,
} from './diagnostics-service.ts';
export {
  createPlaybackDiagnostics,
  joinObservers,
  type PlaybackDiagnostics,
} from './playback-diagnostics.ts';
export {
  FIRST_POSTERS_WAIT_MS,
  createCatalogueTiming,
  type CatalogueTiming,
  type CatalogueTimingDeps,
} from './catalogue-timing.ts';
