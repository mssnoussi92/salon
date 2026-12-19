// The recycled tile pool (UI-04 design; DESIGN.md §7). In the transform model each rendered index
// sits in a slot, and the slot is the Preact key: a window shift gives the slots of the lines that
// left to the lines that came in, so their elements are patched in place, never created, removed
// or moved, and the focused tile keeps its element and the DOM focus.

/** Index → slot, for the indexes rendered now. */
export type SlotMap = ReadonlyMap<number, number>;

/**
 * The slots for the next window. An index rendered before keeps its slot; a new index takes the
 * smallest free slot, in ascending index order. A new slot is never above `indexes.length - 1`, so
 * every slot stays below the largest window so far and the pool never holds more elements than
 * `poolCapacity`.
 */
export function assignSlots(previous: SlotMap, indexes: readonly number[]): Map<number, number> {
  const next = new Map<number, number>();
  const taken = new Set<number>();
  for (const index of indexes) {
    const slot = previous.get(index);
    if (slot !== undefined && !next.has(index)) {
      next.set(index, slot);
      taken.add(slot);
    }
  }
  let free = 0;
  for (const index of indexes) {
    if (next.has(index)) continue;
    while (taken.has(free)) free += 1;
    next.set(index, free);
    taken.add(free);
  }
  return next;
}
