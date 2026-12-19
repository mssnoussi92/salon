// Progress and the watched state (CORE-09a; PRD US-31 AC1, US-40 AC2, LIB-02).
import { describe, expect, it } from 'vitest';
import {
  PROGRESS_RULE,
  PROGRESS_STATES,
  progressShare,
  progressState,
  progressStateOf,
} from './progress.ts';

const HOUR = 3600;

describe('PROGRESS_RULE', () => {
  it('is 60 s and 95 % (US-31 AC1, US-40 AC2), with the states of 03 §3.4.1', () => {
    expect(PROGRESS_RULE).toEqual({ startedAfterSec: 60, watchedAtPercent: 95 });
    expect(PROGRESS_STATES).toEqual(['none', 'inProgress', 'watched']);
  });
});

describe('progressState (US-31 AC1, US-40 AC2)', () => {
  it('is none up to and including 60 s, in progress after it', () => {
    expect(progressState(0, HOUR)).toBe('none');
    expect(progressState(59.9, HOUR)).toBe('none');
    expect(progressState(60, HOUR)).toBe('none');
    expect(progressState(60.001, HOUR)).toBe('inProgress');
    expect(progressState(61, HOUR)).toBe('inProgress');
  });

  it('is in progress below 95 % and watched at 95 % or more', () => {
    expect(progressState(3419, HOUR)).toBe('inProgress');
    expect(progressState(3419.99, HOUR)).toBe('inProgress');
    expect(progressState(3420, HOUR)).toBe('watched');
    expect(progressState(HOUR, HOUR)).toBe('watched');
    // A position past the end (the engine's last report can overshoot) is still watched.
    expect(progressState(HOUR + 5, HOUR)).toBe('watched');
  });

  it('decides 95 % exactly for whole seconds (compared in whole per cent, no 0.95 factor)', () => {
    expect(progressState(95, 100)).toBe('watched');
    expect(progressState(94.99, 100)).toBe('inProgress');
    for (const duration of [20, 100, 1240, 2700, 6000, 7200]) {
      const at95 = (duration * 95) / 100;
      expect(progressState(at95, duration), String(duration)).toBe('watched');
      expect(progressState(at95 - 1, duration), String(duration)).not.toBe('watched');
    }
    // 95 % of 2,701 s is 2,565.95 s: 2,566 s is watched, 2,565 s isn't.
    expect(progressState(2566, 2701)).toBe('watched');
    expect(progressState(2565, 2701)).toBe('inProgress');
  });

  it('marks a short item watched at 95 % even before 60 s', () => {
    expect(progressState(38, 40)).toBe('watched');
    expect(progressState(30, 40)).toBe('none');
  });

  it('is watched when playback reached the end, whatever the position (US-31 AC1)', () => {
    expect(progressState(30, 40, true)).toBe('watched');
    expect(progressState(0, undefined, true)).toBe('watched');
    expect(progressState(120, HOUR, true)).toBe('watched');
    expect(progressState(120, HOUR, false)).toBe('inProgress');
  });

  it('without a usable duration, is in progress after 60 s and never watched by position', () => {
    for (const duration of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(progressState(30, duration), String(duration)).toBe('none');
      expect(progressState(7200, duration), String(duration)).toBe('inProgress');
    }
  });

  it('counts a broken or negative position as not started', () => {
    for (const position of [-5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(progressState(position, HOUR), String(position)).toBe('none');
    }
  });
});

describe('progressStateOf (a stored record)', () => {
  it('trusts the watched flag, which also says the end was reached', () => {
    expect(progressStateOf({ positionSec: 30, durationSec: HOUR, watched: true })).toBe('watched');
    expect(progressStateOf({ positionSec: 30, watched: true })).toBe('watched');
  });

  it('otherwise applies progressState to the position and the duration', () => {
    expect(progressStateOf({ positionSec: 30, durationSec: HOUR, watched: false })).toBe('none');
    expect(progressStateOf({ positionSec: 600, durationSec: HOUR, watched: false })).toBe(
      'inProgress',
    );
    expect(progressStateOf({ positionSec: 600, watched: false })).toBe('inProgress');
    expect(progressStateOf({ positionSec: 3500, durationSec: HOUR, watched: false })).toBe(
      'watched',
    );
    expect(progressStateOf({ positionSec: 600, durationSec: undefined, watched: false })).toBe(
      'inProgress',
    );
  });
});

describe('progressShare (the width of the bar, US-31 AC1)', () => {
  it('is the watched share from 0 to 1', () => {
    expect(progressShare(0, HOUR)).toBe(0);
    expect(progressShare(900, HOUR)).toBe(0.25);
    expect(progressShare(HOUR, HOUR)).toBe(1);
  });

  it('stays within 0 and 1 for a position past the end or a broken one', () => {
    expect(progressShare(HOUR * 2, HOUR)).toBe(1);
    expect(progressShare(-10, HOUR)).toBe(0);
    expect(progressShare(Number.NaN, HOUR)).toBe(0);
  });

  it('is undefined when the duration is unknown, zero, broken or infinite (live)', () => {
    for (const duration of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(progressShare(600, duration), String(duration)).toBeUndefined();
    }
  });
});
