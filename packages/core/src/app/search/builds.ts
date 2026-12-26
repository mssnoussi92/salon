// Whose index is asked for, when, and what each answer changes (CORE-16; DESIGN.md §4; ADR-0011 §1,
// §5; US-37 AC3), pure: the service (AccountIndexes) makes the calls, waits, and keeps what it learns.
//
// The companion runs one build at a time for the whole house, so a plan has one that runs at most.
// The order is the search's own: the account in use, then the saved order.
import type { AccountId, AppError, IndexId } from '../../domain/index.ts';
import type { IndexStatus, PlaybackState } from '../../ports/index.ts';
import type { BuildPhase, BuildPlan, IndexRef, PlannedBuild, SearchLimits } from './types.ts';

/** What a plan is made from, for one account. */
export interface IndexFacts {
  readonly accountId: AccountId;
  readonly ref: IndexRef | null;
  /**
   * It takes part (ADR-0020 §1.5), so its provider wouldn't refuse the build, and the companion can
   * index a source like it (`SourceCapabilities.serverIndexable`).
   */
  readonly mayBuild: boolean;
  /** When this device last stopped its build; undefined: it didn't. */
  readonly stoppedAt?: number;
}

/** Something plays or is about to: nothing is asked for, and what runs is stopped. */
export const isPlaying = ({ s }: PlaybackState): boolean => s !== 'idle' && s !== 'failed';

/**
 * US-37 AC3: no index, or one of more than 24 h. A date in the future counts as old: the companion's
 * clock or the device's is wrong, and asking costs nothing (`ready` within 6 h of the last build).
 */
const isOld = (ref: IndexRef | null, now: number, limits: SearchLimits): boolean =>
  ref === null || Math.abs(now - ref.builtAt) > limits.indexMaxAgeMs;

/**
 * Search opens on these accounts, in the search's order. `before`: the plan of the same visit, when
 * its accounts have changed. What it knows of an account stays, so a refusal isn't asked for twice.
 */
export function planOf(
  accounts: readonly IndexFacts[],
  now: number,
  limits: SearchLimits,
  before: BuildPlan = [],
): BuildPlan {
  return accounts.map(({ accountId, ref, mayBuild, stoppedAt }): PlannedBuild => {
    const known = before.find((one) => one.accountId === accountId);
    if (known !== undefined && known.phase.at !== 'rest') return known;
    const phase: BuildPhase =
      mayBuild && isOld(ref, now, limits) ? { at: 'waiting', from: now } : { at: 'rest' };
    return {
      ...{ accountId, phase, askedAgain: known?.askedAgain ?? false },
      ...(stoppedAt === undefined ? {} : { restsUntil: stoppedAt + limits.stoppedRestMs }),
    };
  });
}

/** The one call to make next, not before `at`; null: nothing is left to ask. */
export type NextCall =
  | { readonly call: 'ensure'; readonly accountId: AccountId; readonly at: number }
  | {
      readonly call: 'status';
      readonly accountId: AccountId;
      readonly indexId: IndexId;
      readonly at: number;
    };

export function nextCall(plan: BuildPlan, now: number): NextCall | null {
  let next: NextCall | null = null;
  for (const { accountId, phase } of plan) {
    if (phase.at === 'running') {
      return { call: 'status', accountId, indexId: phase.indexId, at: phase.askAt };
    }
    if (phase.at !== 'waiting') continue;
    // Whose time has come: the first in the order, not the one who has waited longest.
    const at = Math.max(phase.from, now);
    if (next === null || at < next.at) next = { call: 'ensure', accountId, at };
  }
  return next;
}

const withPhase = (
  plan: BuildPlan,
  accountId: AccountId,
  change: (one: PlannedBuild) => PlannedBuild,
): BuildPlan => plan.map((one) => (one.accountId === accountId ? change(one) : one));

/** What to keep of an answer: an index that can be searched, whatever its state (CORE-01e). */
export const refOfStatus = ({ indexId, builtAt }: IndexStatus): IndexRef | null =>
  builtAt === undefined ? null : { indexId, builtAt };

/** `ensure` or `status` answered. */
export function afterAnswer(
  plan: BuildPlan,
  accountId: AccountId,
  status: IndexStatus,
  now: number,
  limits: SearchLimits,
): BuildPlan {
  const phaseAfter = ({ phase: before, restsUntil = 0 }: PlannedBuild): BuildPhase => {
    const { state, indexId, step, error } = status;
    if (state === 'ready') return { at: 'rest' };
    // Our own stop: its turn comes once it has rested.
    if (state === 'failed' && error === undefined && restsUntil > now) {
      return { at: 'waiting', from: restsUntil };
    }
    // No second try: the provider would refuse again. Without an error another screen stopped it,
    // for a film that is still playing there.
    if (state === 'failed') return { at: 'gave-up', ...(error === undefined ? {} : { error }) };
    const since = before.at === 'running' && before.indexId === indexId ? before.since : now;
    // The companion ends each build by then: one that still says so isn't followed for ever.
    if (now - since > limits.longestBuildMs) return { at: 'gave-up', error: 'UNKNOWN' };
    return {
      at: 'running',
      indexId,
      ...(step === undefined ? {} : { step }),
      since,
      askAt: now + limits.pollMs,
    };
  };
  return withPhase(plan, accountId, (one) => ({ ...one, phase: phaseAfter(one) }));
}

/** The answer to `onceADay` when the provider's server had its build of the day (ADR-0011 §1). */
const DAY_USED = 409;
export const isDayUsed = ({ httpStatus }: AppError): boolean => httpStatus === DAY_USED;

/** Nothing that searches is there: no answer, or the server's own 502 in its place (ADR-0012 §11). */
const isAway = ({ code, httpStatus }: AppError): boolean =>
  code === 'DEVICE_OFFLINE' ||
  (code === 'COMPANION_UNAVAILABLE' && (httpStatus === undefined || httpStatus >= 500));

/**
 * `ensure` was refused, not answered, or not sent. With `retryAfterMs` it means "later" (CORE-01e):
 * another account's build runs, or too many calls, which is as true for the rest of the plan. When
 * the companion is away nobody else is asked either, until Search opens again. Anything else (this
 * account's login is lost, its address refused) is this account's alone, and so is a server that had its
 * build of the day, though that answer says until when.
 */
export function afterEnsureFailed(
  plan: BuildPlan,
  accountId: AccountId,
  error: AppError,
  now: number,
  limits: SearchLimits,
): BuildPlan {
  const { code, retryAfterMs } = error;
  return plan.map((one): PlannedBuild => {
    if (one.phase.at !== 'waiting') return one;
    if (isDayUsed(error)) {
      if (one.accountId !== accountId) return one;
      const dayLeftMs = retryAfterMs ?? limits.indexMaxAgeMs;
      return { ...one, phase: { at: 'gave-up', error: code, dayLeftMs } };
    }
    if (retryAfterMs !== undefined) {
      const from = Math.max(one.phase.from, now + retryAfterMs);
      return { ...one, phase: { at: 'waiting', from } };
    }
    if (one.accountId !== accountId && !isAway(error)) return one;
    // No answer at all. A 502 says that nobody is behind the server, DEVICE_OFFLINE that nothing left.
    const isLost =
      one.accountId === accountId &&
      code === 'COMPANION_UNAVAILABLE' &&
      error.httpStatus === undefined;
    return {
      ...one,
      phase: { at: 'gave-up', error: code, ...(isLost ? { mayHaveStarted: true as const } : {}) },
    };
  });
}

/**
 * `ensure` gave no answer, or one that the companion didn't give (a 502, a page): it may have started
 * the build all the same. A 4xx and a 503 are its own refusals: it started nothing.
 */
export const mayHaveStarted = ({ httpStatus }: AppError): boolean =>
  httpStatus === undefined || httpStatus < 400 || (httpStatus >= 500 && httpStatus !== 503);

/**
 * The index of this account is gone: the companion started again in the middle of the build, a build
 * failed while this device was asleep (its failure is told for 5 minutes, CORE-01e), or nobody
 * searched it for 30 days. It is asked for once more, not before its turn if it waits for one; not at
 * all when its build was given up already.
 */
export function afterGone(plan: BuildPlan, accountId: AccountId, now: number): BuildPlan {
  return withPhase(plan, accountId, (one) => {
    const { phase, askedAgain } = one;
    if (phase.at === 'gave-up') return one;
    if (askedAgain) return { ...one, phase: { at: 'gave-up' } };
    const from = phase.at === 'waiting' ? Math.max(now, phase.from) : now;
    return { ...one, askedAgain: true, phase: { at: 'waiting', from } };
  });
}

/**
 * This device stopped the build of this account, for something that plays. It is asked for as soon as
 * nothing plays any more: one that was over by then, or being saved, is there. Else it rests first.
 */
export function afterStopped(
  plan: BuildPlan,
  accountId: AccountId,
  now: number,
  limits: SearchLimits,
): BuildPlan {
  return withPhase(plan, accountId, (one) =>
    one.phase.at === 'waiting' || one.phase.at === 'running'
      ? { ...one, phase: { at: 'waiting', from: now }, restsUntil: now + limits.stoppedRestMs }
      : one,
  );
}

/** Its turn came, and it takes no part any more, or was removed: nothing is asked for it. */
export const afterLeft = (plan: BuildPlan, accountId: AccountId): BuildPlan =>
  withPhase(plan, accountId, (one) => ({ ...one, phase: { at: 'rest' } }));

/** `status` was refused, or not answered. A build goes on without us, so it is asked again. */
export function afterStatusFailed(
  plan: BuildPlan,
  accountId: AccountId,
  { code, httpStatus, retryAfterMs }: AppError,
  now: number,
  limits: SearchLimits,
): BuildPlan {
  if (httpStatus === 404) return afterGone(plan, accountId, now);
  return withPhase(plan, accountId, (one) => {
    if (one.phase.at !== 'running') return one;
    if (now - one.phase.since > limits.longestBuildMs) {
      return { ...one, phase: { at: 'gave-up', error: code } };
    }
    const askAt = now + Math.max(retryAfterMs ?? 0, limits.pollMs);
    return { ...one, phase: { ...one.phase, askAt } };
  });
}
