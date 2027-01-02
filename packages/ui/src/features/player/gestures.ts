// Touch gestures on the player's picture (US-42c; OD-14 item 2, which brings NAV-08 forward from
// Later and outranks 05 §5.8): what a finger did, from its pointer events, in a framework-free unit
// on the app's Clock (tests move a manual one). Touch mode only: the screen feeds it the picture's
// `touch` pointers; a mouse or a pen clicks as before.
// - A tap: where no second tap could make it a double-tap (the middle third, live, a muted start),
//   the browser's click after the lift is the tap, as it was before the gestures. Chrome picks that
//   click's target after the lift's handlers ran, so nothing may change under the finger before it:
//   a control shown at the lift would take the click (a tap that shows the controls would also
//   pause the film or change the channel). On a side third where a second tap could follow (a film
//   playing), the tap waits DOUBLE_TAP_MS after the lift and its click is taken here; a first tap
//   that a later press turns out not to double runs inside that press's click.
// - A double-tap on the left third: −10 s; on the right third: +10 s. Each further tap within
//   SEEK_RUN_MS of the last seeks 10 s more on its side, as YouTube's do; a tap in the middle third
//   ends the run and is a tap again.
// - A slow double-tap (CHORE-PLAYER-12): a second tap on the same side within SEEK_RUN_MS of the
//   first one's lift, after that first tap ran single (it showed or hid the controls), still seeks.
//   The sink hears how long that may take, so the controls the first tap showed leave the second
//   tap to the picture meanwhile (Back and Subtitles sit in the top corners).
// - A vertical swipe that starts on the right half: the volume, up louder, half the picture's height
//   for the whole range, where the page can set it.
// - A sideways swipe on live (a channel with a list): left the next one, right the previous one, when the
//   finger lifts at least SWIPE_MIN_PX away.
// - On a film with a list too (US-70 AC3), but it must be meant: with the keys gone, at least a quarter of
//   the picture wide, twice as far across as up or down, and never from the low part, where the bar stands.
// - A sideways drag in that low part, the keys on the screen or not, moves a film's or an episode's time with
//   the finger, from where it is. The bar itself takes the finger that lands on it (seek-bar.tsx).
// The sides are physical, as the seek bar's: time runs left to right in both writing directions
// (05 §7.7). A swipe that starts within EDGE_PX of the left or right edge is the system's (Android's
// back gesture) and does nothing here; a second finger ends the gesture (no pinch on the video).
import type { Clock, Unsubscribe } from '@salon/core/ports';
import { EDGE_PX } from './edge.ts';

/** A finger that moves further is swiping, not tapping. */
const TAP_SLOP_PX = 10;
/** A second tap pressed this soon after the first one's lift makes a double-tap (Android's 300). */
export const DOUBLE_TAP_MS = 300;
/** After a double-tap, a tap pressed this soon after the last one seeks again. */
export const SEEK_RUN_MS = 700;
/** A press held longer is no tap (the browser's own long press). */
export const HOLD_MS = 500;
/** A sideways swipe zaps once it went this far. */
export const SWIPE_MIN_PX = 48;
/** A film changes once the swipe went this share of the picture's width… */
export const FILM_SWIPE_SHARE = 0.25;
/** …and this many times further across than up or down. */
const FILM_SWIPE_FLAT = 2;
/** The share of the picture's height a swipe goes for the volume's whole range. */
const VOLUME_SPAN = 0.5;
/**
 * The click a lifted finger sends comes at once (no double-tap zoom to wait for): where the click
 * doesn't say it was a finger's (Chromium before 92), one this soon after a lift is; and a tap owed
 * to a click that doesn't come (a long press sends none) runs this soon after the lift.
 */
const LIFT_CLICK_MS = 400;

/** What the picture offers now, read when a finger presses it. */
export interface GestureOffers {
  /** A double-tap on a side third seeks: a film playing, its sound on, nothing over it. */
  readonly seek: boolean;
  /** The volume now (0 to 1) where a swipe may change it; null where it can't. */
  readonly volume: number | null;
  /**
   * What a sideways swipe changes: a live channel, or a film whose keys are gone (US-70), each with a list
   * and nothing over it.
   */
  readonly zap: 'channel' | 'film' | null;
  /** A sideways drag in the low part moves the time: a film or an episode that plays or is paused. */
  readonly scrub: boolean;
}

/** What the recognizer tells. */
export interface GestureSink {
  offers(): GestureOffers;
  /**
   * A single tap the recognizer read itself: a side tap whose double-tap didn't come, never at a
   * finger's lift (a tap that answers at once is the browser's click, the screen's). `slowMs`: how
   * long from now a second tap on its side still makes a (slow) double-tap; 0 where none can.
   */
  tap(slowMs: number): void;
  /** A double-tap, or a further tap of its run: −1 the left third, 1 the right one. */
  seek(direction: 1 | -1): void;
  /** A volume swipe: its first level, each new one, and the last one when the finger lifts. */
  volume(level: number, phase: 'start' | 'move' | 'end'): void;
  /** A sideways swipe: 1 the next channel or film (to the left), −1 the previous one. */
  zap(step: 1 | -1): void;
  /**
   * A drag in the low part: how far from its start, in lengths of the bar; positive to the right. `cancel`
   * is no lift: the time stays where it was.
   */
  scrub(share: number, phase: 'start' | 'move' | 'end' | 'cancel'): void;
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
  /** Where a film's table and its bar stand, on the screen or not: the table's top, the bar's length. */
  readonly low?: { readonly top: number; readonly bar: number } | null;
}

export interface GestureRecognizer {
  down(point: GesturePoint, box: GestureBox): void;
  move(point: GesturePoint): void;
  up(point: GesturePoint): void;
  cancel(point: GesturePoint): void;
  /**
   * The browser's click on the picture, with its `pointerType` where the click has one (Chrome 92
   * and later; undefined before). After a finger's lift, it first runs the taps that lift owes. True
   * when the recognizer read that lift itself (a side tap that waits, a double-tap or its run, a
   * swipe, a long press): the click is done. False when the click is a tap of its own, which the
   * screen makes: a finger's tap that answers at once, a mouse's click, a key.
   */
  takeClick(pointerType?: string): boolean;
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
  mode: 'press' | 'volume' | 'zap' | 'scrub' | 'none';
  level: number;
  /** A drag in the low part: where it was known for one, and how far it went from there. */
  grip: number;
  share: number;
}

interface PendingTap {
  readonly third: Third;
  /** The lift, monotonic ms. */
  readonly at: number;
  cancel: Unsubscribe | undefined;
}

/** A finger's lift, until the browser's click after it. */
interface Lift {
  /** Monotonic ms. */
  readonly at: number;
  /** The click is the tap (one that answers at once): the screen makes it, as a mouse's. */
  readonly tap: boolean;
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
  const { left, width, low } = press.box;
  if (press.x - left < EDGE_PX || left + width - press.x < EDGE_PX) return 'none';
  if (Math.abs(dy) > Math.abs(dx)) {
    return press.offers.volume !== null && press.x >= left + width / 2 ? 'volume' : 'none';
  }
  if (low && press.y >= low.top) return press.offers.scrub ? 'scrub' : 'none';
  return press.offers.zap === null ? 'none' : 'zap';
}

/** A sideways swipe lifted (dx, dy) away is meant: a channel's soon, a film's only when long and flat. */
function isMeant(press: Press, dx: number, dy: number): boolean {
  const [far, off] = [Math.abs(dx), Math.abs(dy)];
  if (press.offers.zap === 'channel') return far >= SWIPE_MIN_PX && far > off;
  return far >= press.box.width * FILM_SWIPE_SHARE && far >= off * FILM_SWIPE_FLAT;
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
  /**
   * A side tap that ran single when DOUBLE_TAP_MS had passed: a second press on its side within
   * SEEK_RUN_MS of its lift still makes the double-tap (a slow one). The next press ends it.
   */
  let slow: { readonly third: Third; readonly at: number } | null = null;
  let lift: Lift | null = null;
  /** First taps that a later press turned out not to double: they run inside that press's click. */
  let owed = 0;
  /** No click came after the lift that owes them: the owed taps run anyway. */
  let owedTimer: Unsubscribe | undefined;

  const payOwed = (): void => {
    owedTimer?.();
    owedTimer = undefined;
    const count = owed;
    owed = 0;
    for (let i = 0; i < count; i += 1) sink.tap(0);
  };

  /**
   * The taps that waited, now, where no click follows (a swipe began, a second finger, the browser
   * took the pointer): the owed ones, then a first tap whose double-tap didn't come.
   */
  const flushTaps = (): void => {
    payOwed();
    slow = null;
    if (pending === null) return;
    pending.cancel?.();
    pending = null;
    sink.tap(0);
  };

  /**
   * A side tap waits for a second one; with none, it is a tap of its own, and a second one may
   * still come for a slow double-tap until SEEK_RUN_MS after its lift.
   */
  const wait = (third: Third, liftedAt: number): void => {
    const waiting: PendingTap = { third, at: liftedAt, cancel: undefined };
    waiting.cancel = clock.after(DOUBLE_TAP_MS, () => {
      if (pending !== waiting) return;
      pending = null;
      slow = { third, at: liftedAt };
      sink.tap(SEEK_RUN_MS - DOUBLE_TAP_MS);
    });
    pending = waiting;
  };

  /** A press lifted where it was: true when the click after it is the tap. */
  const tapped = (done: Press, liftedAt: number): boolean => {
    const first = pending;
    const late = slow;
    pending = null;
    slow = null;
    const held = liftedAt - done.at > HOLD_MS;
    const third = thirdOf(done);
    const side = !held && third !== 0 && done.offers.seek;
    // Within the window while the first tap waits; or slowly, after it ran single (CHORE-PLAYER-12).
    const double =
      side &&
      ((first !== null && first.third === third && done.at - first.at <= DOUBLE_TAP_MS) ||
        (late !== null && late.third === third && done.at - late.at <= SEEK_RUN_MS));
    // A first tap this press doesn't double was single: it runs inside this lift's click, first.
    if (first !== null && !double) owed += 1;
    if (side && (double || (run !== null && done.at - run <= SEEK_RUN_MS))) {
      run = liftedAt;
      sink.seek(third);
      return false;
    }
    run = null;
    // A press held long is no tap; where no second tap can follow, the click is the tap.
    if (!side) return !held;
    wait(third, liftedAt);
    return false;
  };

  const follow = (now: Press, point: GesturePoint): void => {
    const dx = point.x - now.x;
    const dy = point.y - now.y;
    if (now.mode === 'press') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= TAP_SLOP_PX) return;
      now.mode = swipeOf(now, dx, dy);
      flushTaps();
      run = null;
      if (now.mode === 'scrub') {
        // From here on: the time doesn't jump by the slop.
        now.grip = point.x;
        sink.scrub(0, 'start');
      }
      if (now.mode !== 'volume') return;
      now.level = levelOf(now, dy);
      sink.volume(now.level, 'start');
    } else if (now.mode === 'scrub') {
      const share = (point.x - now.grip) / Math.max(1, now.box.low?.bar ?? now.box.width);
      if (share === now.share) return;
      now.share = share;
      sink.scrub(share, 'move');
    } else if (now.mode === 'volume') {
      const level = levelOf(now, dy);
      if (level === now.level) return;
      now.level = level;
      sink.volume(level, 'move');
    }
  };

  /**
   * A second finger, or the browser took the pointer (Android's Back): the volume stays where it is, and the
   * time goes back to where it was.
   */
  const end = (now: Press): void => {
    press = null;
    slow = null;
    if (now.mode === 'volume') sink.volume(now.level, 'end');
    else if (now.mode === 'scrub') sink.scrub(now.share, 'cancel');
    else flushTaps();
  };

  return {
    down(point, box) {
      if (press !== null) {
        end(press);
        return;
      }
      // The first tap of a double-tap waits for this press to say what it is; taps owed to a click
      // that didn't come go with this press's lift; the last lift's click is not coming now.
      pending?.cancel?.();
      if (pending !== null) pending.cancel = undefined;
      owedTimer?.();
      owedTimer = undefined;
      lift = null;
      press = {
        id: point.id,
        x: point.x,
        y: point.y,
        at: clock.monotonic(),
        box,
        offers: sink.offers(),
        mode: 'press',
        level: 0,
        grip: point.x,
        share: 0,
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
      let tap = false;
      if (done.mode === 'press') tap = tapped(done, now);
      else if (done.mode === 'volume') sink.volume(done.level, 'end');
      else if (done.mode === 'scrub') sink.scrub(done.share, 'end');
      else if (done.mode === 'zap') {
        const dx = point.x - done.x;
        if (isMeant(done, dx, point.y - done.y)) sink.zap(dx < 0 ? 1 : -1);
      }
      lift = { at: now, tap };
      // Nothing changes under the finger before its click: the owed taps run inside it, or a
      // moment later if it doesn't come.
      if (owed > 0) owedTimer = clock.after(LIFT_CLICK_MS, payOwed);
    },
    cancel(point) {
      if (press !== null && press.id === point.id) end(press);
    },
    takeClick(pointerType) {
      const last = lift;
      // A mouse's or a pen's click is never a finger's. Where the click doesn't say (Chromium
      // before 92, a key), one soon after the lift is.
      if (last === null || pointerType === 'mouse' || pointerType === 'pen') return false;
      if (pointerType !== 'touch' && clock.monotonic() - last.at > LIFT_CLICK_MS) return false;
      lift = null;
      payOwed();
      return !last.tap;
    },
    dispose() {
      pending?.cancel?.();
      pending = null;
      owedTimer?.();
      owedTimer = undefined;
      owed = 0;
      press = null;
      run = null;
      slow = null;
      lift = null;
    },
  };
}
