// The global classes of `@salon/ui/styles.css` (UI-02a), by name, so views don't spell them by
// hand. A view puts them next to its own CSS Module classes; styles.test.ts checks each has a rule.

/** The focus look, drawn from the focus engine's `is-focused` class (focus-ring.css; UX §2.8). */
export const FOCUS_RING_CLASSES = {
  /** Every focusable element: a frame of linen with a dark gap, outside the element. */
  ring: 'focusRing',
  /** Controls of words (buttons, rows, tabs), on TV: linen, ink, and the lamp's ring around. */
  fill: 'focusFill',
  /** Posters and tiles, on TV: scale 1.08 and the lamp's halo behind. Use it with `ring`. */
  scale: 'focusScale',
} as const;

/**
 * Hover and pressed looks (states.css; UX §2.8), for the component kit. A press is `:active` or
 * `[data-pressed]` (OK on the keys); a control with `aria-disabled="true"` shows neither.
 */
export const INTERACTION_CLASSES = {
  /** Buttons, rows, tabs, switches: a key's matter on hover and press; the pressed scale. */
  control: 'stateControl',
  /** Posters and tiles: scale 1.04 on hover (desktop), the pressed scale on press. */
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
  /** A layer as large as its container: a list's box. */
  cover: 'cover',
  /** Second words: a row's second line, a label, a note (UX §2.4). */
  secondary: 'secondaryText',
  /** One line that goes on past its edge: the seasons (UX §4.9, §4.11). */
  strip: 'strip',
} as const;
