// The `reveal` of Home's rows on the page (05 §5.3 rule 4): the engine focuses without scrolling, so a row
// that scrolls by itself, in a page that scrolls, brings the focused card into view, as little as it can.
// By keys, or when a screen comes back; what is under a still pointer or a finger never moves.
import type { FocusSource, FocusTarget } from '@salon/focus';

export function rowReveal(at: FocusTarget, source: FocusSource): void {
  if (source === 'pointer') return;
  if (source !== 'keys' && document.documentElement.dataset.ui !== 'desktop') return;
  document
    .querySelector(`[data-focus-id=${JSON.stringify(at.id)}]`)
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
