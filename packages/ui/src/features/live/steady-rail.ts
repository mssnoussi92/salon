// The rail stays where it is under a finger or the mouse when rows come or go in it (US-72 PR 3c; 05
// §4.6): entries as accounts answer, and the countries of the entry that opens or closes. The open entry
// keeps its place on the screen when it is in view, else the first row in view does. At the list's ends
// there may be no room for that: then it moves by what is left. The chips have ./chip-places.ts.
import { useLayoutEffect, useRef } from 'preact/hooks';

interface Rows {
  readonly ids: readonly string[];
  readonly open: string | undefined;
}

/** How many rows further down the anchor stands now; 0 when none of the view is left. */
export function rowsMoved(before: readonly string[], now: Rows, view: readonly string[]): number {
  const anchors = now.open !== undefined && view.includes(now.open) ? [now.open, ...view] : view;
  for (const id of anchors) {
    const at = now.ids.indexOf(id);
    if (at !== -1) return at - before.indexOf(id);
  }
  return 0;
}

/** `scroller` finds the list's scroller; `pitch`: from one row to the next, px. */
export function useSteadyRail(
  scroller: () => HTMLElement | null,
  ids: readonly string[],
  open: string | undefined,
  pitch: number,
): void {
  const before = useRef(ids);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = ids;
    const box = scroller();
    if (box === null || was === ids || was.length === 0 || ids.length === 0) return;
    const from = Math.floor(box.scrollTop / pitch);
    const view = was.slice(from, from + Math.ceil(box.clientHeight / pitch) + 1);
    const moved = rowsMoved(was, { ids, open }, view);
    if (moved === 0) return;
    // At once: the list's own style makes a write glide.
    box.style.scrollBehavior = 'auto';
    box.scrollTop += moved * pitch;
    box.style.scrollBehavior = '';
  }, [scroller, ids, open, pitch]);
}
