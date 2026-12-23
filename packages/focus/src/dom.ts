// The DOM side (DESIGN.md §7): one class on one element, the real DOM focus without native
// scrolling, and the attributes `followDom` reads. No layout read anywhere in this file.
import type { ArrowAction, FocusTarget } from './types.ts';

/** The container of a node, or an item's element: its ID. Set by the Preact hooks. */
export const FOCUS_ID_ATTRIBUTE = 'data-focus-id';
/** A tile of a row, column or grid: the index it shows now. Set by the virtualiser (UI-04). */
export const FOCUS_INDEX_ATTRIBUTE = 'data-focus-index';
/** The focused element, for a moment, when an arrow couldn't move the focus: which arrow it was. */
export const FOCUS_NUDGE_ATTRIBUTE = 'data-focus-nudge';
/** As long as the frame's movement (05 §2.9; `--motion-nudge`, packages/ui/src/styles/tokens.css). */
const NUDGE_MS = 150;

/** Keeps `focusClass` on exactly one element, the one showing the focused position. */
export class Ring {
  private holder: HTMLElement | null = null;
  private readonly focusClass: string;
  private nudged: ReturnType<typeof setTimeout> | undefined;

  constructor(focusClass: string) {
    this.focusClass = focusClass;
  }

  /**
   * Moves the class to `element` (null: no element shows the focus now) and, with `focusDom`, the
   * DOM focus too, without native scrolling: the engine's nodes scroll (05 §5.3 rule 4).
   */
  paint(element: HTMLElement | null, focusDom: boolean): void {
    if (this.holder !== element) {
      this.holder?.classList.remove(this.focusClass);
      this.still();
      this.holder = element;
    }
    if (element === null) return;
    element.classList.add(this.focusClass);
    if (focusDom && element.ownerDocument.activeElement !== element) {
      element.focus({ preventScroll: true });
    }
  }

  /** The arrow met an edge: the stylesheet moves the frame that way and back (05 §2.9). */
  nudge(arrow: ArrowAction): void {
    if (this.holder === null || this.nudged !== undefined) return;
    this.holder.setAttribute(FOCUS_NUDGE_ATTRIBUTE, arrow);
    this.nudged = setTimeout(() => this.still(), NUDGE_MS);
  }

  private still(): void {
    if (this.nudged === undefined) return;
    clearTimeout(this.nudged);
    this.nudged = undefined;
    this.holder?.removeAttribute(FOCUS_NUDGE_ATTRIBUTE);
  }
}

/**
 * The position an element shows, from the nearest `data-focus-id` and, inside it, the nearest
 * `data-focus-index`. Null when no node owns it.
 */
export function domTarget(element: Element): FocusTarget | null {
  const owner = element.closest(`[${FOCUS_ID_ATTRIBUTE}]`);
  if (owner === null) return null;
  const id = owner.getAttribute(FOCUS_ID_ATTRIBUTE) ?? '';
  const tile = element.closest(`[${FOCUS_INDEX_ATTRIBUTE}]`);
  if (tile === null || !owner.contains(tile)) return { id };
  return { id, index: Number(tile.getAttribute(FOCUS_INDEX_ATTRIBUTE)) };
}
