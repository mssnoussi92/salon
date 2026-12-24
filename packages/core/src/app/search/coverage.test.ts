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
  const none = { available: true, unanswered: false, ref: null, phase: undefined };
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
    [
      'the companion doesn’t answer, whatever is kept',
      { ...none, unanswered: true, ref },
      { at: 'limited' },
    ],
    [
      'the companion doesn’t answer, and its first build was on its way',
      { ...none, unanswered: true, phase: running(NOW) },
      { at: 'limited' },
    ],
    ['its first build comes', { ...none, phase: { at: 'waiting', from: 0 } }, soon('a-minute')],
    [
      'the companion builds another account first: ask again in 15 s',
      { ...none, phase: { at: 'waiting', from: NOW + 15_000 } },
      soon('a-minute'),
    ],
    [
      'a film stopped it a minute ago: it rests four minutes more',
      { ...none, phase: { at: 'waiting', from: NOW + LIMITS.stoppedRestMs - 60_000 } },
      soon('minutes'),
    ],
    [
      'the same, and nobody has asked the companion yet: the line says it from the start',
      { ...none, phase: { at: 'waiting', from: NOW }, restsUntil: NOW + LIMITS.stoppedRestMs },
      soon('minutes'),
    ],
    [
      'a film stopped it, and it has rested',
      { ...none, phase: { at: 'waiting', from: NOW }, restsUntil: NOW - 1 },
      soon('a-minute'),
    ],
    [
      'its first build runs',
      { ...none, phase: running(NOW - LIMITS.promiseMs) },
      { at: 'soon', wait: 'a-minute', step: 'movie' },
    ],
    [
      'it runs for more than two minutes',
      { ...none, phase: running(NOW - LIMITS.promiseMs - 1) },
      { at: 'soon', wait: 'late', step: 'movie' },
    ],
    ['refused by its provider', { ...none, phase: { at: 'gave-up' } }, { at: 'limited' }],
    ['expired, and chosen by itself', { ...none, phase: { at: 'rest' } }, { at: 'limited' }],
  ])('%s', (_, facts, coverage) => {
    expect(coverageOf(facts, NOW, LIMITS)).toEqual(coverage);
  });
});

function soon(wait: 'a-minute' | 'minutes'): Coverage {
  return { at: 'soon', wait };
}

describe('the one line for all of them', () => {
  const full: Coverage = { at: 'full' };
  const limited: Coverage = { at: 'limited' };
  const comes = soon('a-minute');
  const late: Coverage = { at: 'soon', wait: 'late', step: 'series' };
  const searched = (...coverages: Coverage[]): AccountCoverage[] =>
    coverages.map((coverage, n) => ({ accountId: [A, B, C][n] as AccountId, coverage }));

  it.each<[string, Coverage[], ScopeLine | null]>([
    ['nobody to search', [], null],
    ['one account, searched whole', [full], null],
    ['all of them searched whole', [full, full, full], null],
    ['one account, its first build', [comes], { say: 'soon', wait: 'a-minute' }],
    ['one account, its build rests', [soon('minutes')], { say: 'soon', wait: 'minutes' }],
    ['two first builds', [comes, comes], { say: 'soon', wait: 'minutes' }],
    ['a build past its promise', [late, comes], { say: 'late', step: 'series' }],
    ['one that comes, one refused', [limited, comes], { say: 'soon', wait: 'a-minute' }],
    ['no companion', [limited, limited], { say: 'limited' }],
    ['one still comes', [full, comes], { say: 'soon-for', count: 1, accountId: B }],
    ['two still come', [full, comes, late], { say: 'soon-for', count: 2 }],
    ['one was refused', [limited, full], { say: 'limited-for', count: 1, accountId: A }],
    ['two were refused', [limited, full, limited], { say: 'limited-for', count: 2 }],
    [
      'one was refused, one still comes: first what will change',
      [full, limited, comes],
      { say: 'soon-for', count: 1, accountId: C },
    ],
  ])('%s', (_, coverages, line) => {
    expect(scopeLineOf(searched(...coverages))).toEqual(line);
  });
});

describe('the companion stops answering while Search is open (US-37 AC5)', () => {
  /** Three accounts with an index each, and what the companion did with the last search of each. */
  const lineAfter = (...unanswered: readonly boolean[]): ScopeLine | null =>
    scopeLineOf(
      unanswered.map((one, n) => ({
        accountId: [A, B, C][n] as AccountId,
        coverage: coverageOf(
          { available: true, unanswered: one, ref, phase: { at: 'rest' } },
          NOW,
          LIMITS,
        ),
      })),
    );

  it('says so, though each account keeps its index and `/capabilities` once said yes', () => {
    expect(lineAfter(true, true, true)).toEqual({ say: 'limited' });
    expect(lineAfter(true)).toEqual({ say: 'limited' });
  });

  it('names the one account it didn’t answer for, and goes when it has answered again', () => {
    expect(lineAfter(false, true, false)).toEqual({ say: 'limited-for', count: 1, accountId: B });
    expect(lineAfter(false, false, false)).toBeNull();
  });
});
