// The table of an index's states and of what a request for a build gets (CMP-03a; DESIGN.md §2, §3;
// US-37 AC3, AC4).
import { parseIndexId, type IndexId } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { RULES } from './rows.ts';
import { answerOf, lastCountsOf, onAsked, REST_MS, REUSE_MS, type IndexFacts } from './rules.ts';
import type { IndexFile } from './types.ts';

const idOf = (digit: string) => parseIndexId(digit.repeat(32)) as IndexId;
const ID = idOf('a');
const OTHER = idOf('b');
const NOW = 1_798_000_000_000;
const COUNTS = { live: 1, movie: 2, series: 3 };

const fileOf = (age: number) => ({ builtAt: NOW - age, counts: COUNTS });
/** With the rules that made it, today's unless the test says others: then a minute old. */
const madeBy = (rules: unknown, age = 60_000): IndexFile => ({
  ...fileOf(age),
  rules: rules as IndexFile['rules'],
});
const ofToday = (age: number): IndexFile => madeBy(RULES, age);
const running = (indexId: IndexId) => ({ indexId, step: 'movie' as const });

describe('answerOf', () => {
  it('knows nothing of an index with no file, no build and no failure', () => {
    expect(answerOf(ID, {}, NOW)).toBeUndefined();
    expect(answerOf(ID, { running: running(OTHER) }, NOW)).toBeUndefined();
  });

  it('is ready with a file, however old: the device decides when it wants a new one', () => {
    const file = fileOf(20 * REUSE_MS);
    expect(answerOf(ID, { file }, NOW)).toEqual({ indexId: ID, state: 'ready', ...file });
    expect(answerOf(ID, { file, running: running(OTHER) }, NOW)?.state).toBe('ready');
  });

  it('M21 is ready with a file that other rules made, and says nothing of them', () => {
    const ready = { indexId: ID, state: 'ready', ...fileOf(60_000) };
    for (const file of [fileOf(60_000), madeBy({ ...RULES, titles: 1 }), ofToday(60_000)]) {
      expect(answerOf(ID, { file }, NOW)).toEqual(ready);
      expect(answerOf(ID, { file, running: running(ID) }, NOW)).toMatchObject(fileOf(60_000));
    }
  });

  it('is building, with its step', () => {
    const building = { indexId: ID, state: 'building', step: 'movie' };
    expect(answerOf(ID, { running: running(ID) }, NOW)).toEqual(building);
  });

  it('keeps the last good file searchable while a refresh runs and after one failed', () => {
    const file = fileOf(2 * REUSE_MS);
    expect(answerOf(ID, { file, running: running(ID) }, NOW)).toMatchObject(file);
    const lastEnd = { at: NOW - 1, error: 'PROVIDER_UNREACHABLE' as const };
    expect(answerOf(ID, { file, lastEnd }, NOW)).toEqual({
      indexId: ID,
      state: 'failed',
      error: 'PROVIDER_UNREACHABLE',
      ...file,
    });
  });

  it('is failed for five minutes, then as if that build had never been', () => {
    const lastEnd = { at: NOW - REST_MS + 1, error: 'AUTH_REFUSED' as const };
    expect(answerOf(ID, { lastEnd }, NOW)?.state).toBe('failed');
    expect(answerOf(ID, { lastEnd }, NOW + 1)).toBeUndefined();
    expect(answerOf(ID, { lastEnd, file: fileOf(REUSE_MS) }, NOW + 1)?.state).toBe('ready');
  });

  it('says of a build a device stopped that it is failed, with no error', () => {
    expect(answerOf(ID, { lastEnd: { at: NOW } }, NOW)).toEqual({ indexId: ID, state: 'failed' });
  });
});

describe('onAsked', () => {
  const busy = { running: running(OTHER) };
  const refused = { at: NOW - 1, error: 'AUTH_REFUSED' as const };
  it.each<[string, IndexFacts, ReturnType<typeof onAsked>]>([
    ['an account never seen', {}, 'start'],
    ['an index of just under 6 h', { file: ofToday(REUSE_MS - 1) }, 'answer'],
    ['an index of 6 h', { file: ofToday(REUSE_MS) }, 'start'],
    ['an index from the future: the clock went back', { file: ofToday(-REUSE_MS) }, 'start'],
    ['M21 a new index made before files said their rules', { file: fileOf(60_000) }, 'start'],
    ['M21 one by older title rules', { file: madeBy({ ...RULES, titles: 1 }) }, 'start'],
    [
      'M21 one by newer ones: the release went back',
      { file: madeBy({ ...RULES, titles: 99 }) },
      'start',
    ],
    ['M21 one by other language rules', { file: madeBy({ ...RULES, languages: 0 }) }, 'start'],
    ['N7 one by other genre rules', { file: madeBy({ ...RULES, genres: 0 }) }, 'start'],
    [
      'N9 one by older rules of what a list’s name says',
      { file: madeBy({ ...RULES, themes: 0 }) },
      'start',
    ],
    ['N9 one by newer ones', { file: madeBy({ ...RULES, themes: RULES.themes + 1 }) }, 'start'],
    ['N9 one of before those rules', { file: madeBy({ ...RULES, themes: undefined }) }, 'start'],
    [
      'N7 one of format 1, whose rules say nothing of genres',
      { file: madeBy({ titles: RULES.titles, languages: RULES.languages }) },
      'start',
    ],
    ['M21 one whose rules are no numbers', { file: madeBy('3') }, 'start'],
    ['M21 one whose rules are nothing', { file: madeBy(null) }, 'start'],
    ['M21 one by other rules, after a failure', { file: madeBy({}), lastEnd: refused }, 'answer'],
    ['M21 one by other rules, during another build', { ...busy, file: madeBy({}) }, 'refuse'],
    ['an index being built: the second caller joins', { running: running(ID) }, 'answer'],
    ['a build that failed a moment ago', { lastEnd: refused }, 'answer'],
    ['one stopped a moment ago', { lastEnd: { at: NOW - 1 } }, 'answer'],
    ['one that failed 5 min ago', { lastEnd: { ...refused, at: NOW - REST_MS } }, 'start'],
    ['another account during a build', busy, 'refuse'],
    ['a fresh index during another build', { ...busy, file: ofToday(1) }, 'answer'],
    ['a failure during another build', { ...busy, lastEnd: refused }, 'answer'],
    ['an old index during another build', { ...busy, file: ofToday(REUSE_MS) }, 'refuse'],
  ])('%s', (_, facts, expected) => {
    expect(onAsked(ID, facts, NOW)).toBe(expected);
  });

  it('has an answer to give whenever it says so', () => {
    for (const facts of [
      { file: ofToday(1) },
      { running: running(ID) },
      { lastEnd: refused },
    ] satisfies IndexFacts[]) {
      expect(onAsked(ID, facts, NOW)).toBe('answer');
      expect(answerOf(ID, facts, NOW)).toBeDefined();
    }
  });
});

describe('lastCountsOf', () => {
  it('M19 gives the counts of a file younger than 7 days, and of no other', () => {
    const week = 7 * 24 * 60 * 60_000;
    expect(lastCountsOf(fileOf(week - 1), NOW)).toEqual({ last: COUNTS });
    expect(lastCountsOf(fileOf(week), NOW)).toEqual({});
    expect(lastCountsOf(undefined, NOW)).toEqual({});
  });
});
