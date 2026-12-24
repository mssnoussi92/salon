// The lines and the tiles of a race (US-14b; DESIGN.md §17).
import { describe, expect, it } from 'vitest';
import { assignSlots, type SlotMap } from './pool.ts';
import { keepPool, linesAround } from './race-window.ts';

const range = (start: number, end: number): number[] =>
  Array.from({ length: end - start }, (_, i) => start + i);

/** No two indexes share a slot. */
const distinct = (slots: SlotMap): boolean => new Set(slots.values()).size === slots.size;

describe('linesAround', () => {
  it('the visible lines and as many more either side, within the list', () => {
    expect(linesAround({ start: 8, end: 11 }, 334, 0)).toEqual({ start: 8, end: 11 });
    expect(linesAround({ start: 8, end: 11 }, 334, 2)).toEqual({ start: 6, end: 13 });
    expect(linesAround({ start: 1, end: 4 }, 5, 9)).toEqual({ start: 0, end: 5 });
  });
});

describe('keepPool: a step of a held key (DESIGN.md §17)', () => {
  const before = assignSlots(new Map(), range(0, 54));

  it('the tiles on screen first, then the nearest of the others, as many as there were', () => {
    const next = keepPool(before, range(12, 30), 2_000);
    expect(next.slice(0, 18)).toEqual(range(12, 30));
    expect(new Set(next)).toEqual(new Set(range(0, 54)));
    const further = keepPool(before, range(48, 66), 2_000);
    expect(new Set(further)).toEqual(new Set(range(12, 66)));
  });

  it('a jump changes the tiles it shows and no other, and no slot comes or goes', () => {
    const slots = assignSlots(before, keepPool(before, range(600, 618), 2_000));
    expect(slots.size).toBe(54);
    expect(distinct(slots)).toBe(true);
    expect(range(0, 54).filter((index) => slots.get(index) === before.get(index))).toHaveLength(36);
  });

  it('a list that got shorter: only what it still has', () => {
    const next = keepPool(before, range(0, 10), 10);
    expect(next).toEqual(range(0, 10));
  });
});
