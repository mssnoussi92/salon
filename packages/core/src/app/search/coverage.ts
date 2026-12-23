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
  | { readonly at: 'soon'; readonly late: boolean; readonly step?: IndexStatus['step'] }
  /** The opened categories, and waiting won't change it. */
  | { readonly at: 'limited' };

export interface AccountCoverage {
  readonly accountId: AccountId;
  readonly coverage: Coverage;
}

/** What is known of one account's index. */
export interface CoverageFacts {
  /** There is a companion that searches. */
  readonly available: boolean;
  readonly ref: IndexRef | null;
  /** Undefined: Search asks for no build of it. */
  readonly phase: BuildPhase | undefined;
}

export function coverageOf(
  { available, ref, phase }: CoverageFacts,
  now: number,
  limits: SearchLimits,
): Coverage {
  if (!available) return { at: 'limited' };
  if (ref !== null) return { at: 'full' };
  if (phase?.at === 'waiting') return { at: 'soon', late: false };
  if (phase?.at === 'running') {
    const late = now - phase.since > limits.promiseMs;
    return { at: 'soon', late, ...(phase.step === undefined ? {} : { step: phase.step }) };
  }
  return { at: 'limited' };
}

/**
 * One sentence for all the accounts searched, null when each is searched whole. What will change
 * comes before what won't: when the last index is there, the line turns to the accounts that stay
 * limited. It never says why: that is for the account's own page.
 */
export function scopeLineOf(searched: readonly AccountCoverage[]): ScopeLine | null {
  const soon = searched.filter(({ coverage }) => coverage.at === 'soon');
  const limited = searched.filter(({ coverage }) => coverage.at === 'limited');
  if (soon.length + limited.length === searched.length) {
    if (searched.length === 0) return null;
    if (soon.length === 0) return { say: 'limited' };
    for (const { coverage } of soon) {
      if (coverage.at === 'soon' && coverage.late) return { say: 'late', step: coverage.step };
    }
    return { say: 'soon', several: soon.length > 1 };
  }
  const say = soon.length > 0 ? 'soon-for' : 'limited-for';
  const [first, ...others] = soon.length > 0 ? soon : limited;
  if (first === undefined) return null;
  if (others.length > 0) return { say, count: others.length + 1 };
  return { say, count: 1, accountId: first.accountId };
}
