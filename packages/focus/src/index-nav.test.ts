// Index moves in rows, lists and grids (ADR-0006 §2; 05 §5.3 rules 2 and 3; US-11a).
import { describe, expect, it } from 'vitest';
import { lineLength, stepIndex, type IndexShape } from './index-nav.ts';
import type { LogicalDir } from './types.ts';

const rail: IndexShape = { type: 'row', count: 5 };
const list: IndexShape = { type: 'column', count: 5 };
// 10 posters in lines of 4: 0-3, 4-7, 8-9.
const grid: IndexShape = { type: 'grid', count: 10, columns: 4 };

describe('lineLength', () => {
  it('is the count for a row, 1 for a column and the columns for a grid', () => {
    expect(lineLength(rail)).toBe(5);
    expect(lineLength(list)).toBe(1);
    expect(lineLength(grid)).toBe(4);
  });

  it('is never below 1, so an empty row or a bad column count never divides by zero', () => {
    expect(lineLength({ type: 'row', count: 0 })).toBe(1);
    expect(lineLength({ type: 'grid', count: 3, columns: 0 })).toBe(1);
  });
});

describe('stepIndex', () => {
  const cases: readonly (readonly [string, IndexShape, number, LogicalDir, number | null])[] = [
    ['rail: next', rail, 2, 'next', 3],
    ['rail: prev', rail, 2, 'prev', 1],
    ['rail: no wrap at the end', rail, 4, 'next', null],
    ['rail: no wrap at the start', rail, 0, 'prev', null],
    ['rail: Up leaves the row', rail, 2, 'up', null],
    ['rail: Down leaves the row', rail, 2, 'down', null],
    ['list: down', list, 2, 'down', 3],
    ['list: up', list, 2, 'up', 1],
    ['list: no wrap at the end', list, 4, 'down', null],
    ['list: no wrap at the start', list, 0, 'up', null],
    ['list: prev leaves the column', list, 2, 'prev', null],
    ['list: next leaves the column', list, 2, 'next', null],
    ['grid: next on the line', grid, 1, 'next', 2],
    ['grid: next stops at the line end, no wrap to the next line', grid, 3, 'next', null],
    ['grid: prev stops at column 1', grid, 4, 'prev', null],
    ['grid: next stops at the last item', grid, 9, 'next', null],
    ['grid: Down keeps the column', grid, 1, 'down', 5],
    ['grid: Up keeps the column', grid, 5, 'up', 1],
    ['grid: Up from line 1 leaves the grid', grid, 2, 'up', null],
    ['grid: Down onto the shorter last line lands on its last item', grid, 6, 'down', 9],
    ['grid: Down onto the shorter last line keeps a column it has', grid, 4, 'down', 8],
    ['grid: Down from the last line leaves the grid', grid, 8, 'down', null],
  ];

  it.each(cases)('%s', (_name, shape, index, dir, expected) => {
    expect(stepIndex(shape, index, dir)).toBe(expected);
  });

  it('works by arithmetic alone, whatever the size (a 5,000-item category)', () => {
    const big: IndexShape = { type: 'grid', count: 5_000, columns: 6 };
    expect(stepIndex(big, 4_990, 'down')).toBe(4_996);
    expect(stepIndex(big, 4_995, 'down')).toBe(4_999);
    expect(stepIndex(big, 4_998, 'down')).toBeNull();
  });

  it('has no neighbour for an empty node or a position outside it', () => {
    expect(stepIndex({ type: 'row', count: 0 }, 0, 'next')).toBeNull();
    expect(stepIndex(rail, -1, 'next')).toBeNull();
    expect(stepIndex(rail, 5, 'prev')).toBeNull();
    expect(stepIndex(rail, 1.5, 'next')).toBeNull();
  });
});
