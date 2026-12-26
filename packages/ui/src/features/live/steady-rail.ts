// The rail stays where it is under a finger or the mouse when rows come or go in it (US-72 PR 3c; 05
// §4.6): entries as accounts answer, and the countries of the entry that opens or closes. The open entry
// keeps its place on the screen when it is in view, else the first row in view does. A list too short to
// scroll that far gets room at its foot. Only when rows above it leave at the list's very top does it move
// up: what the person closed. The chips have ./chip-places.ts.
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

/** Room under the rows, so that the list can scroll to `to`; what isn't needed any more goes. */
function makeRoom(box: HTMLElement, to: number): void {
  const track = box.querySelector<HTMLElement>('ul');
  if (track === null) return;
  track.style.marginBlockEnd = '0px';
  const lacks = to - (box.scrollHeight - box.clientHeight);
  if (lacks > 0) track.style.marginBlockEnd = `${String(lacks)}px`;
}

/** `scroller` finds the list's scroller; `pitch`: from one row to the next, px. */
export function useSteadyRail(
  scroller: () => HTMLElement | null,
  ids: readonly string[],
  open: string | undefined,
  pitch: number,
): void {
  const before = useRef(ids);
  const top = useRef(0);
  // While it renders: the list's own effects, which run first, already scroll for the row with the focus.
  if (before.current !== ids) top.current = scroller()?.scrollTop ?? 0;
  useLayoutEffect(() => {
    const was = before.current;
    before.current = ids;
    const box = scroller();
    if (box === null || was === ids || was.length === 0 || ids.length === 0) return;
    const from = Math.floor(top.current / pitch);
    const view = was.slice(from, from + Math.ceil(box.clientHeight / pitch) + 1);
    const moved = rowsMoved(was, { ids, open }, view);
    if (moved === 0) return;
    // At once: the list's own style makes a write glide.
    box.style.scrollBehavior = 'auto';
    const to = Math.max(0, top.current + moved * pitch);
    makeRoom(box, to);
    box.scrollTop = to;
    box.style.scrollBehavior = '';
  }, [scroller, ids, open, pitch]);
}
