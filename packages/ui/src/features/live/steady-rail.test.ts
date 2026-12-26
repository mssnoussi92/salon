// The rail's place when rows come or go in it (US-72 PR 3c). Pure.
import { describe, expect, it } from 'vitest';
import { rowsMoved } from './steady-rail.ts';

describe('rowsMoved', () => {
  const before = ['ar', 'fr', 'en', 'other'];

  it('the open entry in view keeps its place, whatever comes before it', () => {
    const now = { ids: ['ar', 'ar sport', 'ar news', 'fr', 'en', 'other'], open: 'fr' };
    expect(rowsMoved(before, now, before)).toBe(2);
    expect(rowsMoved(now.ids, { ids: before, open: 'fr' }, now.ids)).toBe(-2);
    // After it: nothing moves.
    expect(rowsMoved(before, { ...now, open: 'ar' }, before)).toBe(0);
  });

  it('out of view, the first row in view that is still there does', () => {
    const now = { ids: ['ar', 'ar sport', 'en', 'other'], open: 'ar' };
    expect(rowsMoved(before, now, ['fr', 'en'])).toBe(0);
    expect(rowsMoved(before, { ...now, ids: ['x', ...now.ids] }, ['fr', 'en'])).toBe(1);
  });

  it('none of the view is left: nothing moves', () => {
    expect(rowsMoved(before, { ids: ['a', 'b'], open: undefined }, before)).toBe(0);
  });
});
