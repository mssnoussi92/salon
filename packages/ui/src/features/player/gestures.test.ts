// The player's touch gestures (US-42c; OD-14 item 2) as a framework-free unit on fake timers: tap
// against double-tap against swipe, the windows, the thresholds, the edges, repeated taps adding
// up, and what a second finger, a held press or a cancelled pointer do. A tap never acts at the
// finger's lift: Chrome picks the click's target after the lift, so a tap that answers at once is
// the click's (the screen's), and a first tap a later press doesn't double runs inside its click.
// A slow double-tap (CHORE-PLAYER-12): a second tap on the side within the run window after the
// first one ran single still seeks, and the sink hears how long it may take.
import type { Clock } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDGE_PX } from './edge.ts';
import {
  createGestureRecognizer,
  DOUBLE_TAP_MS,
  HOLD_MS,
  SEEK_RUN_MS,
  SWIPE_MIN_PX,
  type GestureOffers,
  type GestureRecognizer,
} from './gestures.ts';

/** The app's Clock on Vitest's fake timers. */
const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => Date.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

/** The picture of a phone held upright: 412 × 915 at the page's origin. */
const BOX = { left: 0, top: 0, width: 412, height: 915 };
const LEFT = 60;
const MIDDLE = 206;
const RIGHT = 350;
const FILM: GestureOffers = { seek: true, volume: 0.5, zap: null, scrub: true };
const LIVE: GestureOffers = { seek: false, volume: 0.5, zap: 'channel', scrub: false };
/** Where a film's table stands on that phone, and how long its bar is. */
const LOW = { top: 559, bar: 350 };

let offers: GestureOffers;
let said: string[];
/** Each recognizer tap's `slowMs`, in order. */
let slows: number[];
let gestures: GestureRecognizer;
let pointer = 0;

beforeEach(() => {
  vi.useFakeTimers();
  offers = FILM;
  said = [];
  slows = [];
  gestures = createGestureRecognizer(clock, {
    offers: () => offers,
    tap(slowMs) {
      said.push('tap');
      slows.push(slowMs);
    },
    seek: (direction) => said.push(`seek ${String(direction)}`),
    volume: (level, phase) => said.push(`volume ${String(level)} ${phase}`),
    zap: (step) => said.push(`zap ${String(step)}`),
    scrub: (share, phase) => said.push(`time ${share.toFixed(2)} ${phase}`),
  });
});
afterEach(() => {
  gestures.dispose();
  vi.useRealTimers();
});

/** A finger pressed at (x, y): its pointer, to move and lift. `low`: a film's table is there. */
function press(x: number, y = 450, low: typeof LOW | null = null) {
  pointer += 1;
  const id = pointer;
  gestures.down({ id, x, y }, { ...BOX, low });
  return {
    move: (dx: number, dy: number) => gestures.move({ id, x: x + dx, y: y + dy }),
    up: (dx = 0, dy = 0) => gestures.up({ id, x: x + dx, y: y + dy }),
    cancel: () => gestures.cancel({ id, x, y }),
  };
}

/**
 * The browser's click on the picture, as the screen takes it: a tap of its own (said as 'tap', the
 * model's tap) unless the recognizer took it.
 */
function click(pointerType?: string): void {
  if (!gestures.takeClick(pointerType)) said.push('tap');
}

/** A quick tap at x: pressed, lifted 80 ms later where it was, then the click Chrome sends. */
function tap(x: number, clicked = true): void {
  const finger = press(x);
  vi.advanceTimersByTime(80);
  finger.up();
  if (clicked) click();
}

/** A swipe from (x, y) by (dx, dy), in steps, lifted at its end. */
function swipe(x: number, y: number, dx: number, dy: number): void {
  const finger = press(x, y);
  for (const part of [0.25, 0.5, 0.75, 1]) {
    vi.advanceTimersByTime(16);
    finger.move(dx * part, dy * part);
  }
  finger.up(dx, dy);
}

describe('a tap', () => {
  it('in the middle third, or on live, or muted: the click right after the lift', () => {
    tap(MIDDLE);
    expect(said).toEqual(['tap']);
    offers = LIVE;
    tap(RIGHT);
    offers = { ...FILM, seek: false };
    tap(LEFT);
    expect(said).toEqual(['tap', 'tap', 'tap']);
  });

  it('on a film’s side third: the double-tap window later, no more', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual(['tap']);
  });

  it('nothing at the lift where it answers at once: the click after it is the tap', () => {
    // Chrome picks the click's target after the lift: a control shown under the finger at the lift
    // would take the click (a tap that shows the controls would also pause or zap).
    for (const [x, now] of [
      [MIDDLE, FILM],
      [RIGHT, LIVE],
      [LEFT, { ...FILM, seek: false }],
    ] as const) {
      offers = now;
      tap(x, false);
      expect(said).toEqual([]);
      expect(gestures.takeClick('touch')).toBe(false);
      // Nothing runs later either: the click made the tap (the screen's).
      vi.advanceTimersByTime(1_000);
      expect(said).toEqual([]);
    }
  });

  it('a slight wobble is still a tap; a press held long is none, nor its click', () => {
    const finger = press(MIDDLE);
    finger.move(6, -7);
    finger.up(8, -9);
    click();
    expect(said).toEqual(['tap']);
    const held = press(MIDDLE);
    vi.advanceTimersByTime(HOLD_MS + 1);
    held.up();
    click();
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual(['tap']);
  });

  it('the click after a lift it read is taken once; a mouse’s, a pen’s or a late one is not', () => {
    expect(gestures.takeClick()).toBe(false);
    tap(RIGHT, false);
    expect(gestures.takeClick('mouse')).toBe(false);
    expect(gestures.takeClick('pen')).toBe(false);
    expect(gestures.takeClick()).toBe(true);
    expect(gestures.takeClick()).toBe(false);
    vi.advanceTimersByTime(1_000);
    tap(RIGHT, false);
    vi.advanceTimersByTime(1_000);
    expect(gestures.takeClick()).toBe(false);
  });

  it('a click that says it is a finger’s (Chrome 92 on) is the lift’s, however late', () => {
    tap(RIGHT, false);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap']);
    vi.advanceTimersByTime(1_000);
    expect(gestures.takeClick('touch')).toBe(true);
    expect(said).toEqual(['tap']);
    tap(MIDDLE, false);
    vi.advanceTimersByTime(1_000);
    expect(gestures.takeClick('touch')).toBe(false);
  });
});

describe('a first tap that turned out single', () => {
  it('runs inside the click of the press that didn’t double it, never at its lift', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    tap(MIDDLE, false);
    expect(said).toEqual([]);
    expect(gestures.takeClick()).toBe(false);
    expect(said).toEqual(['tap']);
    // The middle tap's own click is the screen's: two taps in all.
    said.push('tap');
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual(['tap', 'tap']);
  });

  it('with no click after that press (a long press sends none), a moment after its lift', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    const held = press(LEFT);
    vi.advanceTimersByTime(HOLD_MS + 1);
    held.up();
    expect(said).toEqual([]);
    vi.advanceTimersByTime(399);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual(['tap']);
    // A finger's click after all: the held press was no tap, and the owed one ran once.
    expect(gestures.takeClick('touch')).toBe(true);
    expect(said).toEqual(['tap']);
  });

  it('goes with the next press’s click if a new press comes first', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    tap(LEFT, false);
    vi.advanceTimersByTime(50);
    tap(MIDDLE, false);
    expect(said).toEqual([]);
    click();
    // The right tap, the left one (single too), then the middle one's own.
    expect(said).toEqual(['tap', 'tap', 'tap']);
  });

  it('is dropped with the recognizer', () => {
    tap(RIGHT);
    tap(MIDDLE, false);
    gestures.dispose();
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual([]);
  });
});

describe('a double-tap (films and episodes)', () => {
  it('right third: +10 s, left third: −10 s, and no tap', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(150);
    tap(RIGHT);
    vi.advanceTimersByTime(SEEK_RUN_MS + 100);
    tap(LEFT);
    // The second press within the window after the first one's lift.
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    tap(LEFT);
    vi.advanceTimersByTime(2_000);
    expect(said).toEqual(['seek 1', 'seek -1']);
  });

  it('a second tap after the run window, or on the other side, is a tap of its own', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(SEEK_RUN_MS + 1);
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'tap']);
    said = [];
    // Past the last one's window for a slow double-tap.
    vi.advanceTimersByTime(SEEK_RUN_MS);
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    tap(LEFT);
    expect(said).toEqual(['tap']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'tap']);
  });

  it('each further tap within the run adds 10 s, on its side; the middle ends the run', () => {
    tap(RIGHT);
    tap(RIGHT);
    for (let i = 0; i < 3; i += 1) {
      vi.advanceTimersByTime(SEEK_RUN_MS - 100);
      tap(RIGHT);
    }
    expect(said).toEqual(['seek 1', 'seek 1', 'seek 1', 'seek 1']);
    tap(LEFT);
    expect(said.slice(-1)).toEqual(['seek -1']);
    tap(MIDDLE);
    expect(said.slice(-1)).toEqual(['tap']);
    // The run ended: a side tap waits for a second one again.
    tap(RIGHT);
    expect(said).toHaveLength(6);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said.slice(-1)).toEqual(['tap']);
  });

  it('a run ends after its window', () => {
    tap(LEFT);
    tap(LEFT);
    vi.advanceTimersByTime(SEEK_RUN_MS + 1);
    tap(LEFT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['seek -1', 'tap']);
  });

  it('slow (CHORE-PLAYER-12): a second tap on its side within the run window after the first ran single seeks', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    // The first one ran single (it showed or hid the controls), and says how long a second one
    // may still come: the run window from its lift, less the double-tap window it waited.
    expect(said).toEqual(['tap']);
    expect(slows).toEqual([SEEK_RUN_MS - DOUBLE_TAP_MS]);
    // 380 ms between the taps, as a slow finger does.
    vi.advanceTimersByTime(80);
    tap(RIGHT);
    expect(said).toEqual(['tap', 'seek 1']);
    // Its click was the recognizer's, and the run goes on as after a quick double-tap.
    vi.advanceTimersByTime(SEEK_RUN_MS - 100);
    tap(RIGHT);
    vi.advanceTimersByTime(2_000);
    expect(said).toEqual(['tap', 'seek 1', 'seek 1']);
    // Left too, at the window's last moment: the press SEEK_RUN_MS after the first one's lift.
    said = [];
    tap(LEFT);
    vi.advanceTimersByTime(SEEK_RUN_MS - 80);
    tap(LEFT);
    expect(said).toEqual(['tap', 'seek -1']);
  });

  it('slow: none on the other side, after the middle or a swipe, or once held; one chance only', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 50);
    tap(LEFT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'tap']);
    said = [];
    // The middle ends it: a right tap after it waits again.
    vi.advanceTimersByTime(1_000);
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 20);
    tap(MIDDLE);
    tap(RIGHT);
    expect(said).toEqual(['tap', 'tap']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'tap', 'tap']);
    said = [];
    // A swipe in between.
    vi.advanceTimersByTime(1_000);
    offers = { ...FILM, zap: 'film' };
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 20);
    swipe(MIDDLE, 450, -120, 0);
    tap(RIGHT);
    expect(said).toEqual(['tap', 'zap 1']);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'zap 1', 'tap']);
    said = [];
    offers = FILM;
    // A held press is no tap and ends it.
    vi.advanceTimersByTime(1_000);
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    const held = press(RIGHT);
    vi.advanceTimersByTime(HOLD_MS + 1);
    held.up();
    click();
    expect(said).toEqual(['tap']);
  });

  it('slow: the taps that run at once, or inside another press’s click, offer no window', () => {
    // A first tap a middle press didn't double, and one a swipe let through.
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    tap(MIDDLE);
    tap(LEFT);
    vi.advanceTimersByTime(100);
    swipe(RIGHT, 600, 0, -100);
    expect(said.slice(0, 3)).toEqual(['tap', 'tap', 'tap']);
    // The middle tap's was the screen's click (pushed by `click`); the recognizer's own said 0.
    expect(slows).toEqual([0, 0]);
    // No slow double-tap after them.
    said = [];
    tap(LEFT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap']);
  });

  it('none on live: two quick taps are two taps', () => {
    offers = LIVE;
    tap(RIGHT);
    tap(RIGHT);
    expect(said).toEqual(['tap', 'tap']);
  });
});

describe('the volume (a vertical swipe on the right half)', () => {
  it('a slow double-tap’s window ends with a swipe’s start', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    swipe(RIGHT, 600, 0, -100);
    said = [];
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap']);
  });

  it('up louder, down quieter: half the picture’s height is the whole range', () => {
    swipe(RIGHT, 600, 0, -BOX.height * 0.25);
    expect(said[0]).toMatch(/^volume 0\.\d+ start$/);
    expect(said.slice(-1)).toEqual(['volume 1 end']);
    said = [];
    offers = { ...FILM, volume: 1 };
    swipe(RIGHT, 300, 0, BOX.height * 0.1);
    expect(said.slice(-1)).toEqual(['volume 0.8 end']);
  });

  it('kept between 0 and 1', () => {
    offers = { ...FILM, volume: 0.2 };
    swipe(RIGHT, 100, 0, 800);
    expect(said.slice(-1)).toEqual(['volume 0 end']);
  });

  it('on live too; never on the left half, nor where the volume can’t be set', () => {
    offers = LIVE;
    swipe(RIGHT, 600, 0, -200);
    expect(said.slice(-1)).toEqual([expect.stringMatching(/ end$/)]);
    said = [];
    swipe(LEFT, 600, 0, -200);
    offers = { ...FILM, volume: null };
    swipe(RIGHT, 600, 0, -200);
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual([]);
  });

  it('a cancelled pointer or a second finger ends it where it was', () => {
    const finger = press(RIGHT, 600);
    finger.move(0, -100);
    finger.cancel();
    expect(said.slice(-1)).toEqual([expect.stringMatching(/ end$/)]);
    said = [];
    const first = press(RIGHT, 600);
    first.move(0, -100);
    press(MIDDLE);
    first.move(0, -300);
    first.up(0, -300);
    expect(said).toHaveLength(2);
    expect(said[1]).toMatch(/ end$/);
  });
});

describe('zapping (a sideways swipe on a live channel)', () => {
  it('left: the next channel; right: the previous one', () => {
    offers = LIVE;
    swipe(MIDDLE, 450, -120, 10);
    swipe(MIDDLE, 450, 120, -10);
    expect(said).toEqual(['zap 1', 'zap -1']);
  });

  it('too short, or turned vertical at the lift: nothing', () => {
    offers = LIVE;
    swipe(MIDDLE, 450, -(SWIPE_MIN_PX - 1), 0);
    const finger = press(MIDDLE);
    finger.move(-30, 0);
    finger.up(-60, 90);
    expect(said).toEqual([]);
  });
});

describe('a film (US-70 AC3)', () => {
  const QUARTER = BOX.width / 4;

  it('its keys on the screen: no swipe changes it', () => {
    swipe(RIGHT, 450, -300, 0);
    swipe(LEFT, 450, 300, 0);
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual([]);
  });

  it('its keys gone: from a quarter of the picture wide, and twice as far across as up or down', () => {
    offers = { ...FILM, zap: 'film' };
    swipe(RIGHT, 450, -(QUARTER - 1), 0);
    swipe(RIGHT, 450, -150, 76);
    swipe(RIGHT, 450, -150, -76);
    expect(said).toEqual([]);
    swipe(RIGHT, 450, -QUARTER, 0);
    swipe(LEFT, 450, 150, 75);
    expect(said).toEqual(['zap 1', 'zap -1']);
  });

  it('a drag in the low part moves the time, from where it was known for one; never the film', () => {
    for (const zap of [null, 'film'] as const) {
      offers = { ...FILM, zap };
      said = [];
      const finger = press(MIDDLE, LOW.top, LOW);
      finger.move(-8, 0);
      finger.move(-20, 2);
      finger.move(-90, 40);
      finger.move(50, 40);
      finger.up(50, 40);
      expect(said).toEqual([
        'time 0.00 start',
        'time -0.20 move',
        'time 0.20 move',
        'time 0.20 end',
      ]);
    }
  });

  it('a tap in the low part is a tap; up and down there is the volume; nothing where no time moves', () => {
    const volume = press(RIGHT, 700, LOW);
    volume.move(0, -100);
    volume.up(0, -100);
    expect(said.every((each) => each.startsWith('volume'))).toBe(true);
    said = [];
    offers = { ...FILM, seek: false, scrub: false, zap: 'film' };
    const finger = press(MIDDLE, 700, LOW);
    finger.move(-200, 0);
    finger.up(-200, 0);
    expect(said).toEqual([]);
    press(MIDDLE, 700, LOW).up();
    expect(gestures.takeClick('touch')).toBe(false);
  });

  it('a second finger, or the system that takes this one, undoes the drag', () => {
    const drag = (): ReturnType<typeof press> => {
      said = [];
      const finger = press(MIDDLE, 700, LOW);
      finger.move(20, 0);
      finger.move(55, 0);
      return finger;
    };
    drag();
    press(LEFT);
    expect(said).toEqual(['time 0.00 start', 'time 0.10 move', 'time 0.10 cancel']);
    drag().cancel();
    expect(said).toEqual(['time 0.00 start', 'time 0.10 move', 'time 0.10 cancel']);
  });
});

describe('the edges and the page', () => {
  it('a swipe that starts within 24 px of the left or right edge is the system’s', () => {
    offers = LIVE;
    swipe(EDGE_PX - 1, 450, 150, 0);
    swipe(BOX.width - EDGE_PX + 1, 450, -150, 0);
    swipe(BOX.width - 10, 600, 0, -200);
    expect(said).toEqual([]);
    swipe(EDGE_PX, 450, 150, 0);
    expect(said).toEqual(['zap -1']);
  });

  it('a tap by the edge is still a tap', () => {
    offers = LIVE;
    tap(5);
    expect(said).toEqual(['tap']);
  });

  it('a swipe after a first tap lets that tap through first', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(100);
    swipe(RIGHT, 600, 0, -100);
    expect(said[0]).toBe('tap');
    expect(said.slice(-1)).toEqual([expect.stringMatching(/ end$/)]);
  });

  it('a pinch is nothing, and lets a first tap through', () => {
    tap(LEFT);
    const one = press(LEFT);
    press(RIGHT);
    one.move(-80, 0);
    one.up(-80, 0);
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual(['tap']);
  });

  it('dispose drops a tap that waited', () => {
    tap(RIGHT);
    gestures.dispose();
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual([]);
  });
});
