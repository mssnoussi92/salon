// The rail of categories on the TV's stage (UI-21; 05 §4.6, §5.3 rule 5): when the one the remote is on
// opens. Nothing is read while an arrow is held, so the wait is counted from the key-up, not from the
// press: that a key is held is known 400 to 500 ms after it. The other modes keep the shell's 350.
import type { InputEvent } from '@salon/core/ports';
import { isArrow, toLogicalDir, type WritingDirection } from '@salon/focus';

/** After the key-up. */
const UP_MS = 300;
/** After each step, for a remote that doesn't say when a key is up. */
export const RAIL_STEP_MS = 1_000;

/** What the rail does with a category, of either model. */
interface Rail {
  readonly selected: { get(): { readonly id: string } | null };
  readonly list: { get(): { readonly s: string; readonly slow?: boolean } };
  focusCategory(entryId: string, waitMs: number): void;
}

/**
 * A key in the rail, on `category`. True: a press toward the list on one that isn't open yet, or whose
 * list isn't there yet. It opens at once and is entered when it comes, as OK does it. Not once it is slow:
 * its Cancel stands there (05 §4.15.1).
 */
export function railKey(
  rail: Rail,
  category: { readonly id: string },
  { action, phase }: InputEvent,
  dir: WritingDirection,
): boolean {
  if (!isArrow(action)) return false;
  const way = toLogicalDir(action, dir);
  if (phase === 'up' && (way === 'up' || way === 'down')) rail.focusCategory(category.id, UP_MS);
  if (phase === 'up' || way !== 'next') return false;
  const list = rail.list.get();
  return rail.selected.get()?.id !== category.id || (list.s === 'loading' && list.slow !== true);
}
