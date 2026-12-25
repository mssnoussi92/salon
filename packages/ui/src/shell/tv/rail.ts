// The rail of categories on the TV's stage (UI-21; 05 §4.6, §5.3 rule 5): when the one the remote is on
// opens. Nothing is read while an arrow is held, so the wait is counted from the key-up, not from the
// press: that a key is held is known 400 to 500 ms after it. And opening one costs the TV more than a
// move, so it waits for the remote to have stopped, by the remote's own pace (UI-21b). The other modes
// keep the shell's 350.
import type { InputEvent } from '@salon/core/ports';
import { isArrow, toLogicalDir, type WritingDirection } from '@salon/focus';

/** After the key-up of a lone press, and of a held arrow. */
const UP_MS = 300;
/** After each step, for a remote that doesn't say when a key is up; and the most a category waits. */
export const RAIL_STEP_MS = 1_000;
/**
 * After the key-up while the remote steps from one to the next: so many times its own pace. A category
 * opens once the remote has stopped, never just before its next press, which then waits for the opening
 * (05 §5.3 rule 5).
 */
const PACES = 1.5;
/** Held longer, a press isn't a step: where the arrow stops, the remote has stopped. */
const HELD_MS = 400;

/** What the rail does with a category, of either model. */
interface Rail {
  readonly selected: { get(): { readonly id: string } | null };
  readonly list: { get(): { readonly s: string; readonly slow?: boolean } };
  focusCategory(entryId: string, waitMs: number): void;
}

/** The remote in one rail: when its last press came, and how long after the one before. */
interface Pace {
  at: number;
  gap: number;
}

const paces = new WeakMap<Rail, Pace>();

/** How long the category the remote rests on waits, from the key-up. */
function waitOf({ gap }: Pace): number {
  return gap < RAIL_STEP_MS ? Math.min(RAIL_STEP_MS, Math.max(UP_MS, gap * PACES)) : UP_MS;
}

/**
 * A key in the rail, on `category`. True: a press toward the list on one that isn't open yet, or whose
 * list isn't there yet. It opens at once and is entered when it comes, as OK does it. Not once it is slow:
 * its Cancel stands there (05 §4.15.1).
 */
export function railKey(
  rail: Rail,
  category: { readonly id: string },
  { action, phase, at, heldMs }: InputEvent,
  dir: WritingDirection,
): boolean {
  if (!isArrow(action)) return false;
  const way = toLogicalDir(action, dir);
  if (way === 'up' || way === 'down') {
    const pace = paces.get(rail) ?? { at: -Infinity, gap: Infinity };
    paces.set(rail, pace);
    if (phase === 'up') {
      rail.focusCategory(category.id, heldMs < HELD_MS ? waitOf(pace) : UP_MS);
    } else if (phase === 'down') {
      pace.gap = at - pace.at;
      pace.at = at;
    }
  }
  if (phase === 'up' || way !== 'next') return false;
  const list = rail.list.get();
  return rail.selected.get()?.id !== category.id || (list.s === 'loading' && list.slow !== true);
}
