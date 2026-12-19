// The failure classifier (PLY-01b; 03 §6.3; ADR-0005 §5; DESIGN.md §6.5): 03 §6.3's flow, with
// its thresholds as data (`FailureRules`, one set per provider once G0-5 and GA-7 have run). It runs
// only once the lease is free ("never diagnose while a stream is open") and never sends a request
// to a stream URL: the one request it may make is the account check, through the session, which
// bypasses the 30 s pacing once (`refreshStatus(id, 'play-refused')`, 03 §2.3). After recovery's
// three tries (US-24) an Active account reads as busy only on a refusal's status (US-24 AC2).
import type { AccountId, AccountState, AppError, ErrorCode } from '../../domain/index.ts';
import { appError, toAppError } from '../../domain/index.ts';
import type { EngineError, ReadableStore } from '../../ports/index.ts';
import type { FailureClassifier, StartFailure } from './types.ts';

/** 03 §6.3's thresholds and outcomes, as data. */
export interface FailureRules {
  /** HTTP statuses that mean the title is gone (hls.js sees them; html5 never does). */
  readonly removed: readonly number[];
  /** Inclusive status ranges that mean the provider is down: 5xx, Cloudflare's 52x among them. */
  readonly down: readonly (readonly [number, number])[];
  /** The account check's answers that decide on their own; a state not listed is "Active". */
  readonly accountStates: Readonly<Partial<Record<AccountState, ErrorCode>>>;
  /** The account check's own failures, kept as they are; any other failure is STREAM_FAILED. */
  readonly checkFailures: readonly ErrorCode[];
  /**
   * The last two branches, in order, once the account is Active: an engine error of one of
   * `formatKinds` is FORMAT_UNSUPPORTED (the next route was already tried once, US-43 AC3);
   * anything else, the 15 s timeout included, is `refused` ("ACCOUNT_BUSY (likely)").
   */
  readonly formatKinds: readonly EngineError['kind'][];
  readonly refused: ErrorCode;
  /**
   * After recovery's three tries (`phase: 'playing'`, US-24, US-46) the account was streaming a
   * moment before, so "refused (likely)" is no longer the likely cause: the last branch is
   * `refused` only when the last try's HTTP status is one of these (the provider said no, as a
   * panel answers a stream past the account's connections). Anything else is STREAM_FAILED, whose
   * words say the channel or the video stopped, with Try again, Next channel and Back (PRD US-24
   * AC2; 05 §4.14.2 "Live channel failed after 3 tries"). Only hls.js sees a status (03 §6.3), so
   * on html5 it is always STREAM_FAILED: Try again is a start, which the busy branch reads again.
   */
  readonly refusedAfterPlay: readonly number[];
}

/** The PRD's defaults (03 §6.1, §6.3); UNVERIFIED against a real panel (G0-5, GA-7 not run, OD-08). */
export const FAILURE_RULES: FailureRules = {
  removed: [404],
  down: [[500, 599]],
  // `unknown`: the provider's own word, which the app can't read: nothing to blame on the account.
  accountStates: {
    expired: 'ACCOUNT_EXPIRED',
    banned: 'ACCOUNT_DISABLED',
    disabled: 'ACCOUNT_DISABLED',
    unknown: 'STREAM_FAILED',
  },
  checkFailures: [
    'AUTH_REFUSED',
    'ACCOUNT_EXPIRED',
    'ACCOUNT_DISABLED',
    'PROVIDER_UNREACHABLE',
    'PROVIDER_DOWN',
    'DEVICE_OFFLINE',
  ],
  formatKinds: ['format', 'decode'],
  refused: 'ACCOUNT_BUSY',
  // The mock's refusal (QA-02 `secondStream: 'refuse-403'`); what a real panel answers is GA-7's.
  refusedAfterPlay: [403],
};

/** The account check of `deps.check`: an AccountStatus, or a rejection with an AppFailure. */
export type AccountCheck = (
  accountId: AccountId,
  signal: AbortSignal,
) => Promise<{ readonly state: AccountState }>;

export interface FailureClassifierDeps {
  /** `Lifecycle.online`. */
  readonly online: ReadableStore<boolean>;
  /**
   * The session's paced check (`SessionService.refreshStatus(id, 'play-refused')`), else the data
   * runtime's. Without it, nothing is blamed on the account: the flow stops at STREAM_FAILED, or
   * FORMAT_UNSUPPORTED for a format kind (PLY-01a's minimal classifier).
   */
  readonly check?: AccountCheck;
  readonly rules?: FailureRules;
}

const inRanges = (status: number, ranges: FailureRules['down']): boolean =>
  ranges.some(([from, to]) => status >= from && status <= to);

/** The error with only the HTTP status the engine saw (when it saw one), for `op: 'play'`. */
function coded(code: ErrorCode, failure: StartFailure): AppError {
  const status = failure.engine?.httpStatus;
  return appError(code, 'play', status === undefined ? {} : { httpStatus: status });
}

/**
 * 03 §6.3 before the account check: an AppError, or null when the check decides. An error the
 * attempt already decided (a resolve failure, no in-app route, a series) keeps its code: none of
 * them touched the network, so being offline doesn't explain them.
 */
function beforeCheck(failure: StartFailure, online: boolean, rules: FailureRules): AppError | null {
  if (failure.error !== undefined) return { ...failure.error, op: 'play' };
  if (!online) return appError('DEVICE_OFFLINE', 'play');
  const status = failure.engine?.httpStatus;
  if (status !== undefined && rules.removed.includes(status))
    return coded('TITLE_REMOVED', failure);
  if (status !== undefined && inRanges(status, rules.down)) return coded('PROVIDER_DOWN', failure);
  return null;
}

/**
 * Whether an Active account's failure reads as `refused`: any start's (03 §6.3), but after
 * recovery's tries only one the provider refused by its status (`refusedAfterPlay`).
 */
function refusedNow(failure: StartFailure, rules: FailureRules): boolean {
  if (failure.phase !== 'playing') return true;
  const status = failure.engine?.httpStatus;
  return status !== undefined && rules.refusedAfterPlay.includes(status);
}

/** The last two branches, once the account is Active (or unchecked: then no `refused`). */
function lastBranches(failure: StartFailure, rules: FailureRules, checked: boolean): AppError {
  const kind = failure.engine?.kind;
  if (kind !== undefined && rules.formatKinds.includes(kind)) {
    return coded('FORMAT_UNSUPPORTED', failure);
  }
  return coded(checked && refusedNow(failure, rules) ? rules.refused : 'STREAM_FAILED', failure);
}

/** 03 §6.3 without the account check (no `check`): never blames the account. */
export function classifyFailure(
  failure: StartFailure,
  online: boolean,
  rules: FailureRules = FAILURE_RULES,
): AppError {
  return beforeCheck(failure, online, rules) ?? lastBranches(failure, rules, false);
}

export function createFailureClassifier(deps: FailureClassifierDeps): FailureClassifier {
  const rules = deps.rules ?? FAILURE_RULES;
  return async (failure, ctx, signal) => {
    const early = beforeCheck(failure, deps.online.get(), rules);
    if (early !== null) return early;
    const check = deps.check;
    if (check === undefined) return lastBranches(failure, rules, false);
    let state: AccountState;
    try {
      state = (await check(ctx.accountId, signal)).state;
    } catch (caught) {
      const { code } = toAppError(caught, 'check-account');
      return coded(rules.checkFailures.includes(code) ? code : 'STREAM_FAILED', failure);
    }
    const decided = rules.accountStates[state];
    return decided === undefined ? lastBranches(failure, rules, true) : coded(decided, failure);
  };
}
