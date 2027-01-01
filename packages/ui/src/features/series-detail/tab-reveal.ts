// A line of seasons follows the focus (UI-16, US-34b; 05 §4.9, §4.11.1): the series' page and the player's
// episodes.
import type { FocusTarget } from '@salon/focus';

/** Brings a season into view in its line, its ring whole. */
export function tabReveal(at: FocusTarget): void {
  const tab = document.querySelector(`[data-focus-id="${at.id}"]`);
  const line = tab?.parentElement;
  if (tab == null || line == null) return;
  const [to, box] = [tab.getBoundingClientRect(), line.getBoundingClientRect()];
  // The ring keeps its room.
  const room = to.height / 2;
  if (to.left - room < box.left) line.scrollLeft += to.left - room - box.left;
  else if (to.right + room > box.right) line.scrollLeft += to.right + room - box.right;
}
