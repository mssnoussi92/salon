// The global classes of `@salon/ui/styles.css` (UI-02a), by name, so views don't spell them by
// hand. A view puts them next to its own CSS Module classes; styles.test.ts checks each has a rule.

/** The focus look, drawn from the focus engine's `is-focused` class (focus-ring.css; UX §2.8). */
export const FOCUS_RING_CLASSES = {
  /** Every focusable element: the 4 TV px ring with its canvas gap, outside the element. */
  ring: 'focusRing',
  /** Text controls (buttons, rows, tabs): white fill and inverse text, on TV. */
  fill: 'focusFill',
  /** Posters and tiles: scale 1.08 above their neighbours, on TV. Use it with `ring`. */
  scale: 'focusScale',
} as const;

/**
 * Hover and pressed looks (states.css; UX §2.8), for the component kit. A press is `:active` or
 * `[data-pressed]` (OK on the keys); a control with `aria-disabled="true"` shows neither.
 */
export const INTERACTION_CLASSES = {
  /** Buttons, rows, tabs, switches: surface-3 fill on hover and press; scale on press (TV, touch). */
  control: 'stateControl',
  /** Posters and tiles: scale 1.04 on hover (desktop), the pressed scale on press (TV, touch). */
  tile: 'stateTile',
} as const;

/** Small page-wide helpers (base.css). */
export const UTILITY_CLASSES = {
  /** Read by screen readers, not shown (UX §7.3). */
  visuallyHidden: 'visuallyHidden',
  /** One line with an ellipsis, for provider text only, on its `dir="auto"` element (UX §2.4). */
  truncate: 'truncate',
  /** Digits of equal width: clock, countdowns, channel numbers (UX §2.4). */
  tabularNums: 'tabularNums',
} as const;
