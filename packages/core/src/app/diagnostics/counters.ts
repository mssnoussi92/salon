// The M8 counters (CORE-14; PRD §1.4 M8; 03 §6.6 "Counters for M8: plays started, and failures
// per code, split into provider-side and app-side"; 03 §5.3 `counters`). Kept across sessions in
// `salon-diag`, since M8 is read "over 2 weeks of household use"; `since` says from when.
import { ERROR_CODES, isErrorCode, type ErrorCode } from '../../domain/index.ts';

/**
 * Whose failure a code is, for M8: `provider` and `device` failures are left out of it ("Excludes
 * provider-side failures (expired account, provider down, title removed) and formats the device
 * can't play"); `app` failures count against it.
 */
export const FAILURE_SIDES = ['provider', 'device', 'app'] as const;
export type FailureSide = (typeof FAILURE_SIDES)[number];

/**
 * The account, the provider's server and the title are the provider's. An offline device and a
 * format it can't play are the device's (`DEVICE_OFFLINE`: the household's network, not the app;
 * a PO question, brief §11). Everything else, `STREAM_FAILED` and `UNKNOWN` included, is the app's.
 */
const SIDES: Readonly<Partial<Record<ErrorCode, FailureSide>>> = {
  AUTH_REFUSED: 'provider',
  ACCOUNT_EXPIRED: 'provider',
  ACCOUNT_DISABLED: 'provider',
  ACCOUNT_BUSY: 'provider',
  PROVIDER_UNREACHABLE: 'provider',
  PROVIDER_DOWN: 'provider',
  NOT_XTREAM: 'provider',
  TITLE_REMOVED: 'provider',
  FORMAT_UNSUPPORTED: 'device',
  DEVICE_OFFLINE: 'device',
};

export function failureSide(code: ErrorCode): FailureSide {
  return SIDES[code] ?? 'app';
}

export type CodeCounts = Readonly<Partial<Record<ErrorCode, number>>>;

/** Where a failure came: before the first frame (a play that didn't start), or after it. */
export type FailurePhase = 'start' | 'playing';

export interface PlayCounters {
  /** Epoch ms of the first count kept (or of the first after `clear`). Absent: nothing counted. */
  readonly since?: number;
  /** Plays that showed their first frame (zaps included). */
  readonly started: number;
  /** Plays that never showed a first frame, by code. */
  readonly failed: CodeCounts;
  /** Plays that stopped after their first frame (recovery gave up), by code: not part of M8. */
  readonly dropped: CodeCounts;
}

export const NO_COUNTS: PlayCounters = { started: 0, failed: {}, dropped: {} };

/** M8 as the counters give it (PRD §1.4). */
export interface M8Summary {
  /** `started` plus the app-side start failures: the plays M8 is over. */
  readonly plays: number;
  readonly started: number;
  readonly appFailed: number;
  /** Start failures left out: the provider's and the device's. */
  readonly excluded: number;
  /**
   * started ÷ plays, 0–1; absent with no plays. A play retried by hand after an app-side failure
   * counts once failed and once started, so this reads a little above "without a manual retry".
   */
  readonly rate?: number;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const total = (counts: CodeCounts, side: (s: FailureSide) => boolean): number =>
  ERROR_CODES.reduce((sum, code) => sum + (side(failureSide(code)) ? (counts[code] ?? 0) : 0), 0);

export function m8Of(counters: PlayCounters): M8Summary {
  const appFailed = total(counters.failed, (side) => side === 'app');
  const excluded = total(counters.failed, (side) => side !== 'app');
  const plays = counters.started + appFailed;
  const summary = { plays, started: counters.started, appFailed, excluded };
  return plays === 0 ? summary : { ...summary, rate: counters.started / plays };
}

function addCodes(a: CodeCounts, b: CodeCounts): CodeCounts {
  const sum: Partial<Record<ErrorCode, number>> = { ...a };
  for (const code of ERROR_CODES) {
    const more = b[code];
    if (more !== undefined) sum[code] = (sum[code] ?? 0) + more;
  }
  return sum;
}

/** Two sets of counts as one: the earliest `since`. */
export function addCounts(a: PlayCounters, b: PlayCounters): PlayCounters {
  const since =
    a.since === undefined ? b.since : b.since === undefined ? a.since : Math.min(a.since, b.since);
  const sum = {
    started: a.started + b.started,
    failed: addCodes(a.failed, b.failed),
    dropped: addCodes(a.dropped, b.dropped),
  };
  return since === undefined ? sum : { since, ...sum };
}

/** Nothing counted (a `since` alone counts nothing). */
export function isEmpty(counters: PlayCounters): boolean {
  const any = (): boolean => true;
  return (
    counters.started === 0 &&
    total(counters.failed, any) === 0 &&
    total(counters.dropped, any) === 0
  );
}

function readCodes(value: unknown): CodeCounts {
  if (typeof value !== 'object' || value === null) return {};
  const counts: Partial<Record<ErrorCode, number>> = {};
  for (const key of Object.keys(value)) {
    const count: unknown = Reflect.get(value, key);
    if (isErrorCode(key) && isCount(count)) counts[key] = count;
  }
  return counts;
}

/** A stored counters record, its known fields only; damaged parts count as none. */
export function readCounters(value: unknown): PlayCounters {
  if (typeof value !== 'object' || value === null) return NO_COUNTS;
  const started: unknown = Reflect.get(value, 'started');
  const since: unknown = Reflect.get(value, 'since');
  const counters = {
    started: isCount(started) ? started : 0,
    failed: readCodes(Reflect.get(value, 'failed')),
    dropped: readCodes(Reflect.get(value, 'dropped')),
  };
  return isCount(since) ? { since, ...counters } : counters;
}
