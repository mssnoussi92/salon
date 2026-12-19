// The player's touch gestures (US-42c; OD-14 item 2) as a framework-free unit on fake timers: tap
// against double-tap against swipe, the windows, the thresholds, the edges, repeated taps adding
// up, and what a second finger, a held press or a cancelled pointer do.
import type { Clock } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGestureRecognizer,
  DOUBLE_TAP_MS,
  EDGE_PX,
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
const FILM: GestureOffers = { seek: true, volume: 0.5, zap: false };
const LIVE: GestureOffers = { seek: false, volume: 0.5, zap: true };

let offers: GestureOffers;
let said: string[];
let gestures: GestureRecognizer;
let pointer = 0;

beforeEach(() => {
  vi.useFakeTimers();
  offers = FILM;
  said = [];
  gestures = createGestureRecognizer(clock, {
    offers: () => offers,
    tap: () => said.push('tap'),
    seek: (direction) => said.push(`seek ${String(direction)}`),
    volume: (level, phase) => said.push(`volume ${String(level)} ${phase}`),
    zap: (step) => said.push(`zap ${String(step)}`),
  });
});
afterEach(() => {
  gestures.dispose();
  vi.useRealTimers();
});

/** A finger pressed at (x, y): its pointer, to move and lift. */
function press(x: number, y = 450) {
  pointer += 1;
  const id = pointer;
  gestures.down({ id, x, y }, BOX);
  return {
    move: (dx: number, dy: number) => gestures.move({ id, x: x + dx, y: y + dy }),
    up: (dx = 0, dy = 0) => gestures.up({ id, x: x + dx, y: y + dy }),
    cancel: () => gestures.cancel({ id, x, y }),
  };
}

/** A quick tap at x: pressed, then lifted 80 ms later where it was. */
function tap(x: number): void {
  const finger = press(x);
  vi.advanceTimersByTime(80);
  finger.up();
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
  it('in the middle third, or on live, or muted: at once', () => {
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

  it('a slight wobble is still a tap; a press held long is none', () => {
    const finger = press(MIDDLE);
    finger.move(6, -7);
    finger.up(8, -9);
    expect(said).toEqual(['tap']);
    const held = press(MIDDLE);
    vi.advanceTimersByTime(HOLD_MS + 1);
    held.up();
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual(['tap']);
  });

  it('the browser’s click after a finger’s lift is taken once; a mouse’s click is not', () => {
    expect(gestures.takeClick()).toBe(false);
    tap(MIDDLE);
    expect(gestures.takeClick()).toBe(true);
    expect(gestures.takeClick()).toBe(false);
    tap(MIDDLE);
    vi.advanceTimersByTime(1_000);
    expect(gestures.takeClick()).toBe(false);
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

  it('a second tap too late, or on the other side, is a tap of its own', () => {
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 50);
    tap(RIGHT);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(said).toEqual(['tap', 'tap']);
    said = [];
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

  it('none on live: two quick taps are two taps', () => {
    offers = LIVE;
    tap(RIGHT);
    tap(RIGHT);
    expect(said).toEqual(['tap', 'tap']);
  });
});

describe('the volume (a vertical swipe on the right half)', () => {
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

  it('never on a film', () => {
    swipe(MIDDLE, 450, -120, 0);
    vi.advanceTimersByTime(1_000);
    expect(said).toEqual([]);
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
