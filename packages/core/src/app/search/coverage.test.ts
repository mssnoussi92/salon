// The status line for every mix of accounts (CORE-16; DESIGN.md §3; 05 §4.10).
import { describe, expect, it } from 'vitest';
import { parseIndexId, type AccountId, type IndexId } from '../../domain/index.ts';
import { coverageOf, scopeLineOf, type AccountCoverage, type Coverage } from './coverage.ts';
import { SEARCH_LIMITS as LIMITS } from './limits.ts';
import { A, B, C } from './search.test-support.ts';
import type { BuildPhase, ScopeLine } from './types.ts';

const NOW = 10_000_000;
const indexId = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const ref = { indexId, builtAt: 1 };
const running = (since: number): BuildPhase => ({
  at: 'running',
  indexId,
  step: 'movie',
  since,
  askAt: NOW,
});

describe('how far a search goes in one account', () => {
  const none = { available: true, ref: null, phase: undefined };
  it.each<[string, Parameters<typeof coverageOf>[0], Coverage]>([
    ['its index is there', { ...none, ref }, { at: 'full' }],
    [
      'its index is there, and is being built again',
      { ...none, ref, phase: running(0) },
      { at: 'full' },
    ],
    [
      'its index is there, and the new build was refused',
      { ...none, ref, phase: { at: 'gave-up', error: 'AUTH_REFUSED' } },
      { at: 'full' },
    ],
    ['no companion, whatever is kept', { ...none, available: false, ref }, { at: 'limited' }],
    ['its first build comes', { ...none, phase: { at: 'waiting', from: 0 } }, soon()],
    [
      'its first build runs',
      { ...none, phase: running(NOW - LIMITS.promiseMs) },
      { at: 'soon', late: false, step: 'movie' },
    ],
    [
      'it runs for more than two minutes',
      { ...none, phase: running(NOW - LIMITS.promiseMs - 1) },
      { at: 'soon', late: true, step: 'movie' },
    ],
    ['refused by its provider', { ...none, phase: { at: 'gave-up' } }, { at: 'limited' }],
    ['expired, and chosen by itself', { ...none, phase: { at: 'rest' } }, { at: 'limited' }],
  ])('%s', (_, facts, coverage) => {
    expect(coverageOf(facts, NOW, LIMITS)).toEqual(coverage);
  });
});

function soon(late = false): Coverage {
  return { at: 'soon', late };
}

describe('the one line for all of them', () => {
  const full: Coverage = { at: 'full' };
  const limited: Coverage = { at: 'limited' };
  const late: Coverage = { at: 'soon', late: true, step: 'series' };
  const searched = (...coverages: Coverage[]): AccountCoverage[] =>
    coverages.map((coverage, n) => ({ accountId: [A, B, C][n] as AccountId, coverage }));

  it.each<[string, Coverage[], ScopeLine | null]>([
    ['nobody to search', [], null],
    ['one account, searched whole', [full], null],
    ['all of them searched whole', [full, full, full], null],
    ['one account, its first build', [soon()], { say: 'soon', several: false }],
    ['two first builds', [soon(), soon()], { say: 'soon', several: true }],
    ['a build past its promise', [late, soon()], { say: 'late', step: 'series' }],
    ['one that comes, one refused', [limited, soon()], { say: 'soon', several: false }],
    ['no companion', [limited, limited], { say: 'limited' }],
    ['one still comes', [full, soon()], { say: 'soon-for', count: 1, accountId: B }],
    ['two still come', [full, soon(), late], { say: 'soon-for', count: 2 }],
    ['one was refused', [limited, full], { say: 'limited-for', count: 1, accountId: A }],
    ['two were refused', [limited, full, limited], { say: 'limited-for', count: 2 }],
    [
      'one was refused, one still comes: first what will change',
      [full, limited, soon()],
      { say: 'soon-for', count: 1, accountId: C },
    ],
  ])('%s', (_, coverages, line) => {
    expect(scopeLineOf(searched(...coverages))).toEqual(line);
  });
});
