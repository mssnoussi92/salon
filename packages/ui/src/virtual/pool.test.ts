// The recycled tile pool's slots (UI-04 design; DESIGN.md §7): an index keeps its slot while it
// stays rendered, so its element and the DOM focus survive a window shift.
import { describe, expect, it } from 'vitest';
import { assignSlots, keepPool, type SlotMap } from './pool.ts';

const range = (start: number, end: number): number[] =>
  Array.from({ length: end - start }, (_, i) => start + i);

/** No two indexes share a slot. */
const distinct = (slots: SlotMap): boolean => new Set(slots.values()).size === slots.size;

describe('assignSlots', () => {
  it('fills the first window from slot 0', () => {
    const slots = assignSlots(new Map(), range(0, 6));
    expect([...slots]).toEqual(range(0, 6).map((i) => [i, i]));
  });

  it('keeps every index that stays, and gives the line that left to the line that came in', () => {
    const first = assignSlots(new Map(), range(0, 60));
    const next = assignSlots(first, range(6, 66));
    for (const index of range(6, 60)) expect(next.get(index)).toBe(first.get(index));
    expect(range(60, 66).map((i) => next.get(i))).toEqual(range(0, 6));
    expect(distinct(next)).toBe(true);
  });

  it('works the same way up', () => {
    const first = assignSlots(new Map(), range(60, 120));
    const next = assignSlots(first, range(54, 114));
    for (const index of range(60, 114)) expect(next.get(index)).toBe(first.get(index));
    expect(new Set(range(54, 60).map((i) => next.get(i)))).toEqual(new Set(range(54, 60)));
  });

  it('keeps the pinned focused index on its slot when the window moves away and back', () => {
    let slots = assignSlots(new Map(), range(0, 60));
    const focused = 30;
    const slot = slots.get(focused);
    slots = assignSlots(slots, [focused, ...range(300, 360)]);
    expect(slots.get(focused)).toBe(slot);
    slots = assignSlots(slots, range(0, 60));
    expect(slots.get(focused)).toBe(slot);
    expect(distinct(slots)).toBe(true);
  });

  it('reuses the slots for a jump, and never goes past the window size', () => {
    const first = assignSlots(new Map(), range(0, 61));
    const jump = assignSlots(first, range(1200, 1260));
    expect(new Set(jump.values())).toEqual(new Set(range(0, 60)));
    let slots: SlotMap = first;
    for (let start = 0; start < 600; start += 6) {
      slots = assignSlots(slots, range(start, start + 60));
      expect(Math.max(...slots.values())).toBeLessThan(61);
      expect(distinct(slots)).toBe(true);
    }
  });

  it('returns an empty map for an empty window', () => {
    expect(assignSlots(assignSlots(new Map(), range(0, 6)), []).size).toBe(0);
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
