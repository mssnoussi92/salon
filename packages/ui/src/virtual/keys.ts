// The focus engine's keys for a virtual list (UI-04 design; DESIGN.md §9). With them, focus memory,
// snapshots and a revalidated list follow the item, not the position (05 §5.5; US-55 AC2; 03 §3.5
// "revalidation without jumps"). The component builds one per items array and keeps it while the
// array is the same, so the engine's live spec reads the keys of the list on screen.
import type { IndexKeys } from '@salon/focus';

/**
 * `at(index)` reads `itemKey` of that item; `indexOf(key)` uses a key → index map built on its
 * first call, so a list nobody revalidates never builds one. A key that appears twice resolves to
 * its first index.
 */
export function listKeys<T>(items: readonly T[], itemKey: (item: T) => string): IndexKeys {
  let positions: Map<string, number> | undefined;
  return {
    at(index) {
      const item = items[index];
      return item === undefined ? undefined : itemKey(item);
    },
    indexOf(key) {
      if (positions === undefined) {
        const built = new Map<string, number>();
        items.forEach((item, index) => {
          const own = itemKey(item);
          if (!built.has(own)) built.set(own, index);
        });
        positions = built;
      }
      return positions.get(key) ?? -1;
    },
  };
}
