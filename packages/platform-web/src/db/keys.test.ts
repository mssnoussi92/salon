// DbKey and DbRange as IndexedDB's own (03 §3.4.7), in a real Chromium.
import { describe, expect, it } from 'vitest';
import { toIdbKey, toIdbRange } from './keys.ts';

const ends = (range: IDBKeyRange | undefined): unknown[] | undefined =>
  range === undefined ? undefined : [range.lower, range.upper, range.lowerOpen, range.upperOpen];

describe('toIdbRange', () => {
  it('no range, or one open at both ends, is the whole store', () => {
    expect(toIdbRange(undefined)).toBeUndefined();
    expect(toIdbRange({})).toBeUndefined();
    expect(toIdbRange({ lowerOpen: true, upperOpen: true })).toBeUndefined();
  });

  it('only one key, compound keys included', () => {
    expect(ends(toIdbRange({ only: 'a' }))).toEqual(['a', 'a', false, false]);
    expect(ends(toIdbRange({ only: ['acc', 'movie', ''] }))).toEqual([
      ['acc', 'movie', ''],
      ['acc', 'movie', ''],
      false,
      false,
    ]);
  });

  it('one end or both, closed unless said otherwise', () => {
    expect(ends(toIdbRange({ lower: 1 }))).toEqual([1, undefined, false, true]);
    expect(ends(toIdbRange({ lower: 1, lowerOpen: true }))).toEqual([1, undefined, true, true]);
    expect(ends(toIdbRange({ upper: 9 }))).toEqual([undefined, 9, true, false]);
    expect(ends(toIdbRange({ upper: 9, upperOpen: true }))).toEqual([undefined, 9, true, true]);
    expect(ends(toIdbRange({ lower: 1, upper: 9, upperOpen: true }))).toEqual([1, 9, false, true]);
  });

  it('keys go to IndexedDB unchanged', () => {
    const key = ['lib', 'movie', 12] as const;
    expect(toIdbKey(key)).toBe(key);
    expect(indexedDB.cmp(toIdbKey(['a', 1]), toIdbKey(['a', 2]))).toBe(-1);
  });
});
