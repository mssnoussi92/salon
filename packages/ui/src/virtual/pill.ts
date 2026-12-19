// The position pill (UI-04 design; DESIGN.md §10; 05 §0.2 item 3, §4.7, §5.3 rule 5): "1,240 of
// 5,000" at the list's top end while the content moves fast, in the transform model, which has no
// scrollbar. The native model keeps the browser's own scroll indicator. Pure rules; the component
// arms the idle timer through the Clock port and binds the state in a leaf, so only the pill renders.

/** Lists and grids above this many items show the pill (US-14 AC2: "a grid of more than 100 items"). */
export const PILL_MIN_COUNT = 100;

/** The pill hides this long after the last move or wheel step. A proposal; UX confirms (DESIGN.md §16). */
export const PILL_IDLE_MS = 800;

export interface PillState {
  readonly visible: boolean;
  /** 1-based: the focused item, or the first visible one while the wheel scrolls. */
  readonly position: number;
}

export const PILL_HIDDEN: PillState = { visible: false, position: 0 };

/**
 * `move`: the focus moved by a key; `held` while the arrow repeats (the `repeat` phase seen by the
 * node's `onAction`). `wheel`: the Magic Remote's wheel scrolled the view (the focus stays).
 * `idle`: `PILL_IDLE_MS` passed since the last move or wheel step.
 */
export type PillEvent =
  | { readonly type: 'move'; readonly index: number; readonly held: boolean }
  | { readonly type: 'wheel'; readonly firstVisible: number }
  | { readonly type: 'idle' };

/**
 * The pill after `event` in a list of `count` items. It appears while an arrow is held or the
 * wheel turns, follows single presses while it is up, and hides when idle. The state object stays
 * the same when nothing changes, so a store of it notifies only on a change.
 */
export function nextPill(state: PillState, event: PillEvent, count: number): PillState {
  if (event.type === 'idle' || count <= PILL_MIN_COUNT) return state.visible ? PILL_HIDDEN : state;
  const index = event.type === 'move' ? event.index : event.firstVisible;
  const position = Math.min(count, Math.max(1, Math.floor(index) + 1));
  const show = event.type === 'wheel' || event.held || state.visible;
  if (!show) return state;
  return state.visible && state.position === position ? state : { visible: true, position };
}
