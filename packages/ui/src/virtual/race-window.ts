// What a race renders (US-14b; DESIGN.md §17): the lines on screen, in the tiles the pool already has.
import type { SlotMap } from './pool.ts';
import type { IndexRange } from './window.ts';

/** The visible lines and `room` more either side, in a list of `lines` lines. */
export function linesAround(visible: IndexRange, lines: number, room: number): IndexRange {
  return { start: Math.max(0, visible.start - room), end: Math.min(lines, visible.end + room) };
}

/**
 * The indexes to render while a held key races (DESIGN.md §17): the ones on screen, and as many of those
 * rendered before, the nearest, as the pool has slots for. They stay where they are, out of sight, so
 * nothing is created or removed, and a step patches the tiles it shows and no more.
 */
export function keepPool(previous: SlotMap, indexes: readonly number[], count: number): number[] {
  const from = indexes[0] ?? 0;
  const spare = [...previous.keys()]
    .filter((index) => index < count && !indexes.includes(index))
    .sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
  return [...indexes, ...spare.slice(0, Math.max(0, previous.size - indexes.length))];
}
