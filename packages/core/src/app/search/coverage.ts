// How far a search goes in each account, and the one line that says it for all of them (CORE-16;
// DESIGN.md §3; 05 §4.10; US-37 AC3, AC5), pure.
import type { AccountId } from '../../domain/index.ts';
import type { IndexStatus } from '../../ports/index.ts';
import type { BuildPhase, IndexRef, ScopeLine, SearchLimits } from './types.ts';

/** How far a search goes in one account now. */
export type Coverage =
  /** Its index answers. An old one too: a refresh or a failure keeps the last good one. */
  | { readonly at: 'full' }
  /** The opened categories, until its first index is there. */
  | { readonly at: 'soon'; readonly wait: Wait; readonly step?: IndexStatus['step'] }
  /** The opened categories, and nothing says when that changes. */
  | { readonly at: 'limited' };

/**
 * What may be promised: about a minute; a few, for a build that a film stopped and that rests first;
 * nothing any more, for one that has passed its promise.
 */
type Wait = 'a-minute' | 'minutes' | 'late';

export interface AccountCoverage {
  readonly accountId: AccountId;
  readonly coverage: Coverage;
}

/** What is known of one account's index. */
export interface CoverageFacts {
  /** There is a companion that searches: what it said of itself (`/capabilities`). */
  readonly available: boolean;
  /**
   * It didn't answer the last search for this account, or refused it, or nobody asks it for now
   * (DESIGN.md §2, steps 7 and 8): the opened categories were searched, whatever index is kept. True
   * until it answers a search of the account again. `available` can't tell: it stays true meanwhile.
   */
  readonly unanswered: boolean;
  readonly ref: IndexRef | null;
  /** Undefined: Search asks for no build of it. */
  readonly phase: BuildPhase | undefined;
  /** This device stopped it, and the companion won't build it before then (`PlannedBuild`). */
  readonly restsUntil?: number | undefined;
}

export function coverageOf(
  { available, unanswered, ref, phase, restsUntil = 0 }: CoverageFacts,
  now: number,
  limits: SearchLimits,
): Coverage {
  if (!available || unanswered) return { at: 'limited' };
  if (ref !== null) return { at: 'full' };
  if (phase?.at === 'waiting') {
    const from = Math.max(phase.from, restsUntil);
    const isFar = from + limits.usualBuildMs > now + limits.promiseMs;
    return { at: 'soon', wait: isFar ? 'minutes' : 'a-minute' };
  }
  if (phase?.at === 'running') {
    const wait = now - phase.since > limits.promiseMs ? 'late' : 'a-minute';
    return { at: 'soon', wait, ...(phase.step === undefined ? {} : { step: phase.step }) };
  }
  return { at: 'limited' };
}

/**
 * One sentence for all the accounts searched, null when each is searched whole. What will change
 * comes before what won't: when the last index is there, the line turns to the accounts that stay
 * limited. It never says why: that is for the account's own page.
 */
export function scopeLineOf(searched: readonly AccountCoverage[]): ScopeLine | null {
  const soon = searched.flatMap(({ accountId, coverage }) =>
    coverage.at === 'soon' ? [{ accountId, ...coverage }] : [],
  );
  const limited = searched.filter(({ coverage }) => coverage.at === 'limited');
  if (soon.length + limited.length === searched.length) {
    if (searched.length === 0) return null;
    if (soon.length === 0) return { say: 'limited' };
    const late = soon.find(({ wait }) => wait === 'late');
    if (late !== undefined) return { say: 'late', step: late.step };
    const isLong = soon.length > 1 || soon.some(({ wait }) => wait === 'minutes');
    return { say: 'soon', wait: isLong ? 'minutes' : 'a-minute' };
  }
  const say = soon.length > 0 ? 'soon-for' : 'limited-for';
  const [first, ...others] = soon.length > 0 ? soon : limited;
  if (first === undefined) return null;
  if (others.length > 0) return { say, count: others.length + 1 };
  return { say, count: 1, accountId: first.accountId };
}
