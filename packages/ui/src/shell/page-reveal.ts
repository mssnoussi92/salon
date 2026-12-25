// The `reveal` of a page that scrolls as a whole on the laptop (05 §5.3 rule 4): the engine focuses
// without scrolling (focus/DESIGN.md §7), so a page longer than the window brings the focused control
// into view itself, as little as it can and clear of the top line (`scroll-padding`, desktop/). By keys
// only: what is under a still pointer never moves. A TV's page never scrolls; touch has its own.
import type { FocusSource, FocusTarget } from '@salon/focus';

export function pageReveal(at: FocusTarget, source: FocusSource): void {
  if (source === 'pointer' || document.documentElement.dataset.ui !== 'desktop') return;
  document
    .querySelector(`[data-focus-id="${at.id}"]`)
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
