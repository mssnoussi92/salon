// The DOM side (DESIGN.md §7): one class on one element, the real DOM focus without native
// scrolling, and the attributes `followDom` reads. No layout read anywhere in this file.
import type { FocusTarget } from './types.ts';

/** The container of a node, or an item's element: its ID. Set by the Preact hooks. */
export const FOCUS_ID_ATTRIBUTE = 'data-focus-id';
/** A tile of a row, column or grid: the index it shows now. Set by the virtualiser (UI-04). */
export const FOCUS_INDEX_ATTRIBUTE = 'data-focus-index';

/** Keeps `focusClass` on exactly one element, the one showing the focused position. */
export class Ring {
  private holder: HTMLElement | null = null;
  private readonly focusClass: string;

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
      this.holder = element;
    }
    if (element === null) return;
    element.classList.add(this.focusClass);
    if (focusDom && element.ownerDocument.activeElement !== element) {
      element.focus({ preventScroll: true });
    }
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
