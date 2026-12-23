// Anchored scrolling and the render window as arithmetic (UI-04 design; DESIGN.md §5, §6, §11;
// 05 §5.3 rules 4 and 7; US-56 AC1; US-11 AC6). The TV grid is S11's: 369 px rows, 1,004 px high.
import { describe, expect, it } from 'vitest';
import { lineOf, lineStart, resolveGeometry, type Geometry } from './geometry.ts';
import { CATEGORY_LIST, CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import {
  anchoredOffset,
  clampOffset,
  EMPTY_RANGE,
  keepInPlace,
  linesAround,
  maxOffset,
  poolCapacity,
  settleOffset,
  visibleLines,
  WHEEL_NOTCH_PX,
  wheelLines,
  windowIndexes,
  windowLines,
  type IndexRange,
} from './window.ts';

const grid = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: 1004, rootPx: 16 });
const list = resolveGeometry(CHANNEL_LIST.tv, { inline: 800, block: 1004, rootPx: 16 });
const rail: Geometry = {
  ...grid,
  axis: 'inline',
  columns: 1,
  pitch: 200,
  tileSize: 176,
  viewport: 1728,
  anchor: { linesBefore: 0, peek: 0, stillLines: 0 },
};

/** Where the line of `index` shows on screen at `offset`. */
const onScreen = (index: number, offset: number, g: Geometry): number =>
  lineStart(lineOf(index, g), g) - offset;

describe('anchoredOffset: grids (05 §5.3 rule 4)', () => {
  it('keeps rows 1–2 still', () => {
    for (const index of [0, 5, 6, 11]) expect(anchoredOffset(index, 2000, grid)).toBe(0);
  });

  it('puts row 3 and every later row first, with the previous row’s bottom 20 % above', () => {
    const lane = grid.padStart + 0.2 * 345 + 24;
    expect(anchoredOffset(12, 2000, grid)).toBe(645);
    for (const index of [12, 18, 100, 1000, 1500]) {
      expect(onScreen(index, anchoredOffset(index, 2000, grid), grid)).toBeCloseTo(lane, 0);
    }
  });

  it('stops at the content’s end: the last row is reached without sliding past it', () => {
    const last = anchoredOffset(1999, 2000, grid);
    expect(last).toBe(maxOffset(2000, grid));
    expect(onScreen(1999, last, grid) + grid.tileSize).toBeLessThanOrEqual(grid.viewport);
  });
});

describe('anchoredOffset: lists and rails', () => {
  it('keeps a list’s focus in the third slot, and its first rows still', () => {
    for (const index of [0, 1, 2]) expect(anchoredOffset(index, 2000, list)).toBe(0);
    for (const index of [3, 10, 500]) {
      expect(onScreen(index, anchoredOffset(index, 2000, list), list)).toBe(list.padStart + 2 * 88);
    }
  });

  it('keeps a rail’s focused card in the first visible slot', () => {
    expect(onScreen(5, anchoredOffset(5, 40, rail), rail)).toBe(rail.padStart);
  });

  it('never scrolls a list shorter than its viewport', () => {
    for (let index = 0; index < 10; index += 1) expect(anchoredOffset(index, 10, list)).toBe(0);
  });
});

describe('settleOffset: the focused line fully on screen (US-11 AC6, 05 §5.3 rule 7)', () => {
  it('scrolls a still row when a short viewport cuts it', () => {
    const short = { ...grid, viewport: 500 };
    const offset = anchoredOffset(6, 2000, short);
    expect(offset).toBe(16 + 369 + 345 - 500);
    expect(onScreen(6, offset, short) + short.tileSize).toBeLessThanOrEqual(short.viewport);
  });

  it('shows the start of a line taller than the viewport', () => {
    const tiny = { ...grid, viewport: 300 };
    expect(onScreen(12, anchoredOffset(12, 2000, tiny), tiny)).toBe(0);
  });

  it('brings a focused line back from either side and clamps to the content', () => {
    expect(onScreen(60, settleOffset(0, 60, 2000, grid), grid)).toBeGreaterThanOrEqual(0);
    expect(settleOffset(5_000_000, 60, 2000, grid)).toBe(lineStart(10, grid));
    expect(settleOffset(123, 0, 0, grid)).toBe(0);
    expect(settleOffset(800, 3, 2000, grid)).toBe(0);
  });

  it('clamps to whole pixels between 0 and maxOffset', () => {
    expect(clampOffset(-3, 2000, grid)).toBe(0);
    expect(clampOffset(10.6, 2000, grid)).toBe(11);
    expect(clampOffset(1e9, 2000, grid)).toBe(maxOffset(2000, grid));
    expect(maxOffset(10, grid)).toBe(0);
  });
});

describe('keepInPlace: revalidation and resize without jumps (03 §3.5)', () => {
  it('shows an item that moved down the list where it was on screen', () => {
    const before = { index: 30, offset: anchoredOffset(30, 2000, grid), geometry: grid };
    const offset = keepInPlace(before, 90, grid);
    expect(onScreen(90, offset, grid)).toBe(onScreen(30, before.offset, grid));
  });

  it('keeps the item in place when a resize changes the columns', () => {
    const narrow: Geometry = { ...grid, columns: 5 };
    const before = { index: 600, offset: anchoredOffset(600, 2000, grid), geometry: grid };
    const offset = keepInPlace(before, 600, narrow);
    expect(onScreen(600, offset, narrow)).toBe(onScreen(600, before.offset, grid));
  });

  it('is settled by the caller: a still row of the new list goes back to offset 0', () => {
    const before = { index: 600, offset: anchoredOffset(600, 2000, grid), geometry: grid };
    expect(settleOffset(keepInPlace(before, 3, grid), 3, 2000, grid)).toBe(0);
  });
});

describe('visibleLines', () => {
  it('counts every line that shows, even in part', () => {
    expect(visibleLines(0, 2000, grid)).toEqual({ start: 0, end: 3 });
    expect(visibleLines(645, 2000, grid)).toEqual({ start: 1, end: 5 });
    expect(visibleLines(0, 10, grid)).toEqual({ start: 0, end: 2 });
    expect(visibleLines(0, 0, grid)).toBe(EMPTY_RANGE);
    expect(visibleLines(0, 10, { ...grid, pitch: 0 })).toBe(EMPTY_RANGE);
  });
});

describe('linesAround', () => {
  it('the visible lines and as many more either side, within the list', () => {
    expect(linesAround(645, 2000, grid, 0)).toEqual(visibleLines(645, 2000, grid));
    expect(linesAround(645, 2000, grid, 2)).toEqual({ start: 0, end: 7 });
    expect(linesAround(0, 20, grid, 9)).toEqual({ start: 0, end: 4 });
  });
});

describe('windowLines: one screen either side, kept while it covers half a screen (US-56 AC1)', () => {
  it('renders the visible lines and one screen of lines either side', () => {
    expect(windowLines(null, 0, 2000, grid)).toEqual({ start: 0, end: 6 });
    expect(windowLines(null, 645, 2000, grid)).toEqual({ start: 0, end: 8 });
  });

  it('keeps the same window object while it still covers the margin', () => {
    const first = windowLines(null, 645, 2000, grid);
    expect(windowLines(first, anchoredOffset(18, 2000, grid), 2000, grid)).toBe(first);
    expect(windowLines(first, anchoredOffset(24, 2000, grid), 2000, grid)).not.toBe(first);
  });

  it('holds its invariants on a walk down 2,000 posters and back, rendering less often than it moves', () => {
    const over = Math.ceil(grid.viewport / grid.pitch);
    const keep = Math.ceil((0.5 * grid.viewport) / grid.pitch);
    let current: IndexRange | null = null;
    let renders = 0;
    let moves = 0;
    const down = Array.from({ length: 334 }, (_, line) => line * 6);
    const up = [...down].reverse();
    for (const index of [...down, ...up]) {
      const offset = anchoredOffset(index, 2000, grid);
      const next = windowLines(current, offset, 2000, grid);
      const visible = visibleLines(offset, 2000, grid);
      if (next !== current) renders += 1;
      moves += 1;
      current = next;
      expect(next.start).toBeLessThanOrEqual(
        Math.max(0, visible.start - Math.min(keep, visible.start)),
      );
      expect(next.end).toBeGreaterThanOrEqual(Math.min(334, visible.end + keep));
      expect(next.end - next.start).toBeLessThanOrEqual(visible.end - visible.start + 2 * over + 1);
      expect(lineOf(index, grid)).toBeGreaterThanOrEqual(next.start);
      expect(lineOf(index, grid)).toBeLessThan(next.end);
    }
    expect(renders).toBeLessThan(moves / 1.5);
  });

  it('recomputes when the list shrank under the window or no window is given', () => {
    const wide = { start: 0, end: 10 };
    expect(windowLines(wide, 0, 30, grid)).toEqual({ start: 0, end: 5 });
    expect(windowLines(null, 0, 0, grid)).toBe(EMPTY_RANGE);
  });

  it('accepts other overscan and margin values', () => {
    expect(windowLines(null, 645, 2000, grid, { overscan: 0, margin: 0 })).toEqual({
      start: 0,
      end: 6,
    });
  });
});

describe('windowIndexes: the window’s items and the pinned focus', () => {
  it('lists the items on the window’s lines, the last line partial', () => {
    expect(windowIndexes({ start: 2, end: 4 }, 2000, grid)).toEqual(
      Array.from({ length: 12 }, (_, i) => 12 + i),
    );
    expect(windowIndexes({ start: 3, end: 4 }, 20, grid)).toEqual([18, 19]);
  });

  it('pins the focused index when the window is elsewhere, in ascending order, once', () => {
    expect(windowIndexes({ start: 2, end: 3 }, 2000, grid, 5)).toEqual([5, 12, 13, 14, 15, 16, 17]);
    expect(windowIndexes({ start: 2, end: 3 }, 2000, grid, 100)).toEqual([
      12, 13, 14, 15, 16, 17, 100,
    ]);
    expect(windowIndexes({ start: 2, end: 3 }, 2000, grid, 13)).toHaveLength(6);
    for (const bad of [-1, 2000, 1.5, Number.NaN]) {
      expect(windowIndexes({ start: 2, end: 3 }, 2000, grid, bad)).toHaveLength(6);
    }
  });
});

describe('poolCapacity: the most tiles a window holds', () => {
  it('is 61 tiles for the TV poster grid, 38 rows for the channel list, 50 for the category rail', () => {
    expect(poolCapacity(grid)).toBe((4 + 2 * 3) * 6 + 1);
    expect(poolCapacity(list)).toBe(13 + 2 * 12 + 1);
    const categories = resolveGeometry(CATEGORY_LIST.tv, { inline: 320, block: 1004, rootPx: 16 });
    expect(poolCapacity(categories)).toBe(17 + 2 * 16 + 1);
    expect(poolCapacity({ ...grid, pitch: 0 })).toBe(0);
  });

  it('bounds every window on a walk, with the pinned focus', () => {
    let current: IndexRange | null = null;
    for (let index = 0; index < 2000; index += 7) {
      current = windowLines(current, anchoredOffset(index, 2000, grid), 2000, grid);
      expect(windowIndexes(current, 2000, grid, 0).length).toBeLessThanOrEqual(poolCapacity(grid));
    }
  });
});

describe('wheelLines: one line per notch (05 §5.6)', () => {
  it('turns pixel deltas into whole lines and carries the rest', () => {
    expect(wheelLines(WHEEL_NOTCH_PX, 0, 0)).toEqual({ lines: 1, carry: 0 });
    expect(wheelLines(40, 0, 0)).toEqual({ lines: 0, carry: 40 });
    expect(wheelLines(70, 0, 40)).toEqual({ lines: 1, carry: 10 });
    expect(wheelLines(-250, 0, 0)).toEqual({ lines: -2, carry: -50 });
  });

  it('counts a line or page delta as one notch', () => {
    expect(wheelLines(3, 1, 55)).toEqual({ lines: 1, carry: 0 });
    expect(wheelLines(-1, 2, 0)).toEqual({ lines: -1, carry: 0 });
  });
});
