// The race's rhythm (US-14b; DESIGN.md §17): the hold as a function of time, whatever the remote sends
// and however late the frames are. What it does to a list is in virtual-race.test.tsx.
import type { InputAction, InputEvent } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRISK, Race, RACE, raceLines, type Rhythm } from './race.ts';

const FRAME = 16;

/** A list of `lines` lines, a clock that only `pass` moves, and a remote. */
function track(lines = 334, screen = 2, rhythm?: Rhythm) {
  let now = 0;
  let line = 0;
  let timers: { at: number; fn: () => void }[] = [];
  let frames = new Map<number, () => void>();
  let ids = 0;
  /** What a frame costs: later ones come this much later. */
  let slow = FRAME;
  let nextFrame = 0;
  const moves: { at: number; line: number }[] = [];
  const rest = vi.fn();
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    ids += 1;
    frames.set(ids, fn);
    return ids;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const race = new Race(
    {
      clock: {
        monotonic: () => now,
        after: (ms, fn) => {
          const timer = { at: now + ms, fn };
          timers.push(timer);
          return () => {
            timers = timers.filter((one) => one !== timer);
          };
        },
      },
      step: (action, heldMs, sinceMs) => {
        const by = raceLines(heldMs, lines, screen, sinceMs);
        const to = Math.min(lines - 1, Math.max(0, action === 'up' ? line - by : line + by));
        if (to === line) return false;
        line = to;
        moves.push({ at: now, line });
        return true;
      },
      rest,
    },
    { repeats: false, ups: false },
    rhythm,
  );
  const send = (action: InputAction, phase: InputEvent['phase']): boolean =>
    race.see(
      { action, phase, heldMs: 0, at: now, source: 'keys' },
      action === 'down' || action === 'up',
    );
  /** Time goes by, a millisecond at a time; `each` is what the remote does. */
  const pass = (ms: number, each?: (at: number) => void): void => {
    for (const end = now + ms; now < end;) {
      now += 1;
      each?.(now);
      const due = timers.filter((one) => one.at <= now);
      timers = timers.filter((one) => one.at > now);
      due.forEach((one) => one.fn());
      if (now < nextFrame) continue;
      nextFrame = now + slow;
      const run = [...frames.values()];
      frames = new Map();
      run.forEach((fn) => fn());
    }
  };
  /** The key held for `ms`, repeated every `gap` ms after half a second (0: not at all). */
  const hold = (ms: number, gap: number, action: InputAction = 'down'): boolean => {
    const from = now;
    const taken = send(action, 'down');
    pass(ms, (at) => {
      if (gap > 0 && at - from >= 500 && (at - from - 500) % gap === 0) send(action, 'repeat');
    });
    return taken;
  };
  return {
    race,
    moves,
    rest,
    send,
    pass,
    hold,
    line: () => line,
    now: () => now,
    set: (to: number) => {
      line = to;
    },
    frames: (ms: number) => {
      slow = ms;
    },
    idle: () => timers.length === 0 && frames.size === 0,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('raceLines', () => {
  it('a line, then a screen after 2 s (US-14 AC2), then the share of the list that crosses it in 7 s', () => {
    expect(raceLines(400, 334, 2)).toBe(1);
    expect(raceLines(RACE.screenAfterMs - 1, 334, 2)).toBe(1);
    expect(raceLines(RACE.screenAfterMs, 334, 2)).toBe(2);
    expect(raceLines(RACE.sweepAfterMs, 334, 2)).toBe(6);
    expect(raceLines(RACE.sweepAfterMs, 2_000, 10)).toBe(36);
  });

  it('never less than a screen in a shorter list, nor less than a line where a line is a screen', () => {
    expect(raceLines(RACE.sweepAfterMs, 150, 10)).toBe(10);
    expect(raceLines(RACE.sweepAfterMs, 20, 0)).toBe(1);
  });
});

describe('the rhythm is time’s', () => {
  it('a short press takes no step, nor does the race have the key', () => {
    const t = track();
    expect(t.hold(RACE.holdMs - 20, 0)).toBe(false);
    expect(t.send('down', 'up')).toBe(false);
    t.pass(2_000);
    expect(t.moves).toEqual([]);
    expect(t.rest).not.toHaveBeenCalled();
    expect(t.idle()).toBe(true);
  });

  it('eight steps a second, the same places at the same times, whatever the remote sends', () => {
    const lines = [33, 50, 110, 200].map((gap) => {
      const t = track();
      t.hold(3_000, gap);
      return t.moves.map((move) => move.line);
    });
    // 1.6 s of lines, a second of screens.
    expect(lines[1]?.length).toBeGreaterThanOrEqual(20);
    expect(lines[1]?.length).toBeLessThanOrEqual(21);
    for (const one of lines) expect(one).toEqual(lines[0]);
  });

  it('a remote that repeats nothing races as fast, once it has said when a key is let go', () => {
    const [silent, repeating] = [0, 50].map((gap) => {
      const t = track();
      t.hold(80, 0);
      t.send('down', 'up');
      t.pass(300);
      t.hold(3_000, gap);
      return t;
    }) as [ReturnType<typeof track>, ReturnType<typeof track>];
    expect(silent.moves.length).toBeGreaterThan(18);
    expect(silent.moves).toEqual(repeating.moves);
    silent.send('down', 'up');
    const { length } = silent.moves;
    silent.pass(2_000);
    expect(silent.moves).toHaveLength(length);
  });

  it('2,000 films or 2,000 channels take about 10 s from end to end, and any list 12 at most', () => {
    const crossing = (lines: number, screen: number): number => {
      const t = track(lines, screen);
      t.hold(14_000, 50);
      expect(t.line()).toBe(lines - 1);
      return t.moves[t.moves.length - 1]?.at ?? 0;
    };
    for (const [lines, screen] of [
      [334, 2],
      [2_000, 10],
    ] as const) {
      expect(crossing(lines, screen)).toBeGreaterThan(9_000);
      expect(crossing(lines, screen)).toBeLessThan(11_000);
    }
    expect(crossing(20_000, 10)).toBeLessThan(12_000);
  });

  it('Up as well as Down, to the first line', () => {
    const t = track();
    t.set(20);
    t.hold(1_000, 50, 'up');
    expect(t.moves[0]?.line).toBe(19);
    t.pass(6_000, () => t.send('up', 'repeat'));
    expect(t.line()).toBe(0);
  });
});

describe('the TV’s rebuilt lists (UI-21): 20 steps a second', () => {
  /** The time between each two steps, by when the first of them came. */
  const gaps = (moves: readonly { at: number }[], from: number, to: number): number[] =>
    moves.flatMap(({ at }, i) => {
      const next = moves[i + 1];
      return next !== undefined && at >= from && at < to ? [next.at - at] : [];
    });

  it('a line every 125 ms for the first half second, then a step every 50 to the end', () => {
    const t = track(20_000, 10, BRISK);
    t.hold(6_000, 50);
    const eased = RACE.holdMs + BRISK.easeMs;
    for (const gap of gaps(t.moves, 0, eased - FRAME)) {
      expect(Math.abs(gap - RACE.stepMs)).toBeLessThanOrEqual(FRAME);
    }
    const later = gaps(t.moves, eased + RACE.stepMs, 6_000);
    expect(later.length).toBeGreaterThan(95);
    // It slows nowhere, as a line becomes a share of a screen, then of the list.
    for (const gap of later) expect(Math.abs(gap - BRISK.stepMs)).toBeLessThanOrEqual(FRAME);
    const lines = t.moves.filter(({ at }) => at < RACE.screenAfterMs).map(({ line }) => line);
    expect(lines).toEqual(lines.map((_, i) => i + 1));
  });

  it('as many lines a second as eight steps give, however late the frames, and never a longer step', () => {
    const travelled = (rhythm: Rhythm | undefined, frame: number): number => {
      const t = track(20_000, 10, rhythm);
      t.frames(frame);
      t.hold(3_900, 50);
      const at = t.moves.findIndex((move) => move.at >= RACE.screenAfterMs);
      const steps = t.moves.slice(at).map(({ line }, i) => line - (t.moves[at + i - 1]?.line ?? 0));
      expect(Math.max(...steps)).toBeLessThanOrEqual(10);
      return steps.reduce((sum, step) => sum + step, 0);
    };
    const today = travelled(undefined, FRAME);
    for (const frame of [FRAME, 60, 100]) {
      expect(travelled(BRISK, frame) / today).toBeGreaterThan(0.85);
      expect(travelled(BRISK, frame) / today).toBeLessThan(1.3);
    }
  });

  it('a lost key-up runs on for half a second, ten steps at the most, and the first repeat may be late', () => {
    const t = track(20_000, 10, BRISK);
    t.hold(3_000, 50);
    const { length } = t.moves;
    t.pass(5_000);
    expect(t.moves.length - length).toBeLessThanOrEqual(BRISK.silenceMs / BRISK.stepMs);
    expect(t.rest).toHaveBeenCalledTimes(1);
    // The next hold, on a remote whose first repeat comes 700 ms after the press: a step, a stop, on.
    const before = t.moves.length;
    t.send('down', 'down');
    t.pass(700);
    expect(t.moves.length - before).toBeLessThanOrEqual(1);
    t.pass(1_000, (at) => at % 50 === 0 && t.send('down', 'repeat'));
    expect(t.moves.length - before).toBeGreaterThan(8);
  });

  it('any list is crossed in under 12 s here too, and no step comes after the key-up', () => {
    for (const [lines, screen] of [
      [167, 2],
      [1_800, 7],
      [20_000, 10],
    ] as const) {
      const t = track(lines, screen, BRISK);
      t.hold(12_000, 50);
      expect(t.line()).toBe(lines - 1);
    }
    const t = track(20_000, 10, BRISK);
    t.hold(5_000, 50);
    t.send('down', 'up');
    const { length } = t.moves;
    t.pass(2_000);
    expect(t.moves).toHaveLength(length);
    expect(t.rest).toHaveBeenCalledTimes(1);
  });
});

describe('on release', () => {
  it('nothing moves after the key-up, and the list is told that the focus rests', () => {
    const t = track();
    t.hold(5_000, 50);
    const { length } = t.moves;
    t.send('down', 'up');
    expect(t.rest).toHaveBeenCalledTimes(1);
    t.pass(2_000);
    expect(t.moves).toHaveLength(length);
    expect(t.rest).toHaveBeenCalledTimes(1);
    expect(t.idle()).toBe(true);
  });

  it('a second with no frame at all: the steps it missed are not made up for', () => {
    const t = track();
    t.hold(1_500, 50);
    t.frames(1_000);
    t.pass(FRAME, (at) => at % 50 === 0 && t.send('down', 'repeat'));
    t.frames(FRAME);
    const { length } = t.moves;
    t.pass(1_250, (at) => at % 50 === 0 && t.send('down', 'repeat'));
    // One when the frames are back, the next in its turn: not the eight of that second.
    expect(t.moves.length - length).toBeLessThanOrEqual(4);
  });

  it('late frames: a step a frame at most, none owed, and a heap of repeats plays nothing', () => {
    const t = track();
    t.frames(400);
    t.hold(3_000, 0);
    // The page was busy: 60 repeats come at once, then the key-up.
    const before = t.moves.length;
    expect(before).toBeLessThanOrEqual(8);
    for (let at = 0; at < 60; at += 1) expect(t.send('down', 'repeat')).toBe(true);
    expect(t.moves).toHaveLength(before);
    t.send('down', 'up');
    t.pass(2_000);
    expect(t.moves).toHaveLength(before);
  });
});

describe('what the remote doesn’t say', () => {
  it('nothing but `down`s: the first press waits for a repeat, and each press is a step of its own', () => {
    const t = track();
    for (let press = 0; press < 5; press += 1) {
      expect(t.send('down', 'down')).toBe(false);
      t.pass(700);
    }
    expect(t.moves).toEqual([]);
  });

  it('repeats that aren’t flagged: a second `down` with no `up` between is one', () => {
    const t = track();
    t.send('down', 'down');
    t.send('down', 'up');
    expect(t.send('down', 'down')).toBe(false);
    t.pass(500);
    expect(t.send('down', 'down')).toBe(true);
    const taken: boolean[] = [];
    t.pass(2_000, (at) => at % 50 === 0 && taken.push(t.send('down', 'down')));
    expect(new Set(taken)).toEqual(new Set([true]));
    expect(t.moves.length).toBeGreaterThan(12);
  });

  it('a lost key-up: a remote that repeats has gone silent, so the race stops, and goes on at its next repeat', () => {
    const t = track();
    t.hold(1_500, 50);
    t.pass(RACE.silenceMs + 200);
    const { length } = t.moves;
    expect(t.rest).toHaveBeenCalledTimes(1);
    t.pass(5_000);
    expect(t.moves).toHaveLength(length);
    expect(t.send('down', 'repeat')).toBe(true);
    t.pass(100);
    expect(t.moves).toHaveLength(length + 1);
  });

  it('a hold that began before the focus was in the list starts here, slowly', () => {
    const t = track();
    expect(t.send('down', 'repeat')).toBe(true);
    t.pass(1_000, (at) => at % 50 === 0 && t.send('down', 'repeat'));
    expect(t.line()).toBeGreaterThan(5);
    expect(t.line()).toBeLessThan(9);
  });
});

describe('what ends it', () => {
  it('another key, whose press goes on as usual; what is left of the hold moves nothing', () => {
    const t = track();
    t.hold(1_500, 50);
    const { length } = t.moves;
    expect(t.send('right', 'down')).toBe(false);
    expect(t.rest).toHaveBeenCalledTimes(1);
    expect(t.send('right', 'up')).toBe(false);
    t.pass(1_000, (at) => at % 50 === 0 && t.send('down', 'repeat'));
    expect(t.moves).toHaveLength(length);
    t.send('down', 'up');
    expect(t.send('down', 'down')).toBe(false);
    t.pass(RACE.holdMs + 50);
    expect(t.moves).toHaveLength(length + 1);
  });

  it('the last line: the rest of the hold is the race’s, and does nothing', () => {
    const t = track(12, 2);
    t.hold(4_000, 50);
    expect(t.line()).toBe(11);
    expect(t.rest).toHaveBeenCalledTimes(1);
    expect(t.idle()).toBe(true);
    expect(t.send('down', 'repeat')).toBe(true);
    t.send('down', 'up');
    expect(t.rest).toHaveBeenCalledTimes(1);
  });

  it('the focus leaves: the press is forgotten, so a repeat back in the list is a new hold’s first', () => {
    const t = track();
    t.hold(1_500, 50);
    const from = t.line();
    t.race.forget();
    expect(t.rest).toHaveBeenCalledTimes(1);
    expect(t.idle()).toBe(true);
    // Its key-up went elsewhere, and another key brought the focus back.
    expect(t.send('up', 'repeat')).toBe(true);
    t.pass(RACE.stepMs + FRAME);
    expect(t.line()).toBe(from - 1);
  });

  it('the opposite arrow: a new hold, from its beginning', () => {
    const t = track();
    t.hold(4_500, 50);
    const from = t.line();
    t.hold(700, 50, 'up');
    expect(from - t.line()).toBe(3);
  });
});
