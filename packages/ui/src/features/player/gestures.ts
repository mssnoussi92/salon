// Touch gestures on the player's picture (US-42c; OD-14 item 2, which brings NAV-08 forward from
// Later and outranks 05 §5.8): what a finger did, from its pointer events, in a framework-free unit
// on the app's Clock (tests move a manual one). Touch mode only: the screen feeds it the picture's
// `touch` pointers; a mouse or a pen clicks as before.
// - A tap: at once where no second tap could make it a double-tap; on a side third where one could
//   (a film playing), DOUBLE_TAP_MS after the lift, so a tap still shows or hides the controls.
// - A double-tap on the left third: −10 s; on the right third: +10 s. Each further tap within
//   SEEK_RUN_MS of the last seeks 10 s more on its side, as YouTube's do; a tap in the middle third
//   ends the run and is a tap again.
// - A vertical swipe that starts on the right half: the volume, up louder, half the picture's height
//   for the whole range, where the page can set it.
// - A sideways swipe (a live channel with a list): left the next channel, right the previous one,
//   when the finger lifts at least SWIPE_MIN_PX away.
// The sides are physical, as the seek bar's: time runs left to right in both writing directions
// (05 §7.7). A swipe that starts within EDGE_PX of the left or right edge is the system's (Android's
// back gesture) and does nothing here; a second finger ends the gesture (no pinch on the video).
import type { Clock, Unsubscribe } from '@salon/core/ports';

/** A finger that moves further is swiping, not tapping. */
const TAP_SLOP_PX = 10;
/** A second tap pressed this soon after the first one's lift makes a double-tap (Android's 300). */
export const DOUBLE_TAP_MS = 300;
/** After a double-tap, a tap pressed this soon after the last one seeks again. */
export const SEEK_RUN_MS = 700;
/** A press held longer is no tap (the browser's own long press). */
export const HOLD_MS = 500;
/** Swipes starting this close to the left or right edge are the system's back gesture. */
export const EDGE_PX = 24;
/** A sideways swipe zaps once it went this far. */
export const SWIPE_MIN_PX = 48;
/** The share of the picture's height a swipe goes for the volume's whole range. */
const VOLUME_SPAN = 0.5;
/** The click a lifted finger sends comes at once (no double-tap zoom to wait for). */
const LIFT_CLICK_MS = 400;

/** What the picture offers now, read when a finger presses it. */
export interface GestureOffers {
  /** A double-tap on a side third seeks: a film playing, its sound on, nothing over it. */
  readonly seek: boolean;
  /** The volume now (0 to 1) where a swipe may change it; null where it can't. */
  readonly volume: number | null;
  /** A sideways swipe zaps: a live channel opened from a list, nothing over it. */
  readonly zap: boolean;
}

/** What the recognizer tells. */
export interface GestureSink {
  offers(): GestureOffers;
  /** A single tap. */
  tap(): void;
  /** A double-tap, or a further tap of its run: −1 the left third, 1 the right one. */
  seek(direction: 1 | -1): void;
  /** A volume swipe: its first level, each new one, and the last one when the finger lifts. */
  volume(level: number, phase: 'start' | 'move' | 'end'): void;
  /** A sideways swipe: 1 the next channel (to the left), −1 the previous one. */
  zap(step: 1 | -1): void;
}

/** A finger's pointer, in the page's pixels. */
export interface GesturePoint {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** The picture's box, in the page's pixels. */
interface GestureBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GestureRecognizer {
  down(point: GesturePoint, box: GestureBox): void;
  move(point: GesturePoint): void;
  up(point: GesturePoint): void;
  cancel(point: GesturePoint): void;
  /**
   * The browser's click after a finger lifted, which the recognizer already read: true once, soon
   * after the lift. A click with no finger before it (a mouse, a key) is false.
   */
  takeClick(): boolean;
  dispose(): void;
}

/** −1 the left third, 0 the middle, 1 the right third. */
type Third = -1 | 0 | 1;

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  readonly box: GestureBox;
  readonly offers: GestureOffers;
  mode: 'press' | 'volume' | 'zap' | 'none';
  level: number;
}

interface PendingTap {
  readonly third: Third;
  /** The lift, monotonic ms. */
  readonly at: number;
  cancel: Unsubscribe | undefined;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

function thirdOf(press: Press): Third {
  const { left, width } = press.box;
  const part = width > 0 ? (press.x - left) / width : 0.5;
  if (part < 1 / 3) return -1;
  return part >= 2 / 3 ? 1 : 0;
}

/** What a finger that left the tap's slop is doing. */
function swipeOf(press: Press, dx: number, dy: number): Press['mode'] {
  const { left, width } = press.box;
  if (press.x - left < EDGE_PX || left + width - press.x < EDGE_PX) return 'none';
  if (Math.abs(dy) > Math.abs(dx)) {
    return press.offers.volume !== null && press.x >= left + width / 2 ? 'volume' : 'none';
  }
  return press.offers.zap ? 'zap' : 'none';
}

/** The level a volume swipe has reached: up louder, rounded to a hundredth. */
function levelOf(press: Press, dy: number): number {
  const span = Math.max(1, press.box.height * VOLUME_SPAN);
  return Math.round(clamp01((press.offers.volume ?? 0) - dy / span) * 100) / 100;
}

export function createGestureRecognizer(clock: Clock, sink: GestureSink): GestureRecognizer {
  let press: Press | null = null;
  let pending: PendingTap | null = null;
  /** The lift of the last tap that seeked, while its run may go on. */
  let run: number | null = null;
  let liftClickUntil = -Infinity;

  /** The first tap of a double-tap that didn't come: a tap of its own, now. */
  const flushTap = (): void => {
    if (pending === null) return;
    pending.cancel?.();
    pending = null;
    sink.tap();
  };

  const tapped = (done: Press, liftedAt: number): void => {
    if (liftedAt - done.at > HOLD_MS) {
      flushTap();
      run = null;
      return;
    }
    const third = thirdOf(done);
    const side = third !== 0 && done.offers.seek;
    if (side && run !== null && done.at - run <= SEEK_RUN_MS) {
      run = liftedAt;
      sink.seek(third);
      return;
    }
    run = null;
    if (pending !== null) {
      const first = pending;
      pending = null;
      if (side && first.third === third && done.at - first.at <= DOUBLE_TAP_MS) {
        run = liftedAt;
        sink.seek(third);
        return;
      }
      sink.tap();
    }
    if (!side) {
      sink.tap();
      return;
    }
    const waiting: PendingTap = { third, at: liftedAt, cancel: undefined };
    waiting.cancel = clock.after(DOUBLE_TAP_MS, () => {
      if (pending !== waiting) return;
      pending = null;
      sink.tap();
    });
    pending = waiting;
  };

  const follow = (now: Press, point: GesturePoint): void => {
    const dx = point.x - now.x;
    const dy = point.y - now.y;
    if (now.mode === 'press') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= TAP_SLOP_PX) return;
      now.mode = swipeOf(now, dx, dy);
      flushTap();
      run = null;
      if (now.mode !== 'volume') return;
      now.level = levelOf(now, dy);
      sink.volume(now.level, 'start');
    } else if (now.mode === 'volume') {
      const level = levelOf(now, dy);
      if (level === now.level) return;
      now.level = level;
      sink.volume(level, 'move');
    }
  };

  /** A second finger, or the browser took the pointer: the gesture ends where it is. */
  const end = (now: Press): void => {
    press = null;
    if (now.mode === 'volume') sink.volume(now.level, 'end');
    else flushTap();
  };

  return {
    down(point, box) {
      if (press !== null) {
        end(press);
        return;
      }
      // The first tap of a double-tap waits for this press to say what it is.
      pending?.cancel?.();
      if (pending !== null) pending.cancel = undefined;
      press = {
        id: point.id,
        x: point.x,
        y: point.y,
        at: clock.monotonic(),
        box,
        offers: sink.offers(),
        mode: 'press',
        level: 0,
      };
    },
    move(point) {
      if (press !== null && press.id === point.id) follow(press, point);
    },
    up(point) {
      const done = press;
      if (done === null || done.id !== point.id) return;
      follow(done, point);
      press = null;
      const now = clock.monotonic();
      liftClickUntil = now + LIFT_CLICK_MS;
      if (done.mode === 'press') tapped(done, now);
      else if (done.mode === 'volume') sink.volume(done.level, 'end');
      else if (done.mode === 'zap') {
        const dx = point.x - done.x;
        if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(point.y - done.y)) {
          sink.zap(dx < 0 ? 1 : -1);
        }
      }
    },
    cancel(point) {
      if (press !== null && press.id === point.id) end(press);
    },
    takeClick() {
      if (clock.monotonic() > liftClickUntil) return false;
      liftClickUntil = -Infinity;
      return true;
    },
    dispose() {
      pending?.cancel?.();
      pending = null;
      press = null;
      run = null;
    },
  };
}
