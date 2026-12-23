// Hold detection for acceleration (US-11b; ADR-0006 §1 `heldMs`; DESIGN.md §13). Every `repeat`
// and `up` carries how long its key has been held; a view turns that into a step size:
//   the VOD seek (US-42 AC2, 05 §6.3): [10, 30, 60][holdStage(event.heldMs, [1000, 3000])] seconds;
//   long lists on the TV (US-14b): a line, a screen, a share of the list (RACE, ui/src/virtual/race.ts).

/** How many of the thresholds (ms) the hold has reached: 0 on a `down`, up to their count. */
export function holdStage(heldMs: number, afterMs: readonly number[]): number {
  return afterMs.filter((threshold) => heldMs >= threshold).length;
}
