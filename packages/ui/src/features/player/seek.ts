// Seeking by keys and buttons (US-42 AC2, AC4; 05 §4.11.1, §6.2, §6.3): the head moves at once,
// the seek itself happens 500 ms after the last press, and a held Left or Right takes bigger
// steps. Always a jump to a position: no fast-forward by playback speed (the LG plays at 1× only).
import { holdStage } from '@salon/focus';
import type { InputEvent } from '@salon/core/ports';

/** The steps of Left and Right: a press, then held for 1 s, then held for 3 s (05 §6.3). */
const SEEK_STEPS_SEC = [10, 30, 60] as const;
/** When a held key moves to the next step (05 §6.3). */
const SEEK_HOLD_MS = [1000, 3000] as const;
/** FF and RW, per press (05 §6.2). */
export const JUMP_SEC = 30;
/** The −10 s and +10 s buttons (05 §4.11.1 «10, 10»). */
export const SKIP_SEC = 10;
/** The seek happens this long after the last press or the key's release (05 §4.11.1). */
export const SEEK_COMMIT_MS = 500;
/** The controls hide after this long without input, unless paused (US-42 AC2, 05 §7.5). */
export const CONTROLS_HIDE_MS = 5000;

/** The size of one Left or Right event's step, in seconds: 10, then 30 after 1 s, 60 after 3 s. */
export function stepFor(event: Pick<InputEvent, 'phase' | 'heldMs'>): number {
  if (event.phase === 'down') return SEEK_STEPS_SEC[0];
  return SEEK_STEPS_SEC[holdStage(event.heldMs, SEEK_HOLD_MS)] ?? SEEK_STEPS_SEC[2];
}

/** `sec` kept between 0 and the duration; with no duration known, only above 0. */
export function clampTo(sec: number, duration: number | undefined): number {
  const floor = Math.max(0, sec);
  return duration !== undefined && duration > 0 ? Math.min(duration, floor) : floor;
}
