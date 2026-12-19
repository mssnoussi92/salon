// Now and next (US-19 AC2; 05 §4.6): which programme is on, which comes after it, how far through
// it is and how long is left. Placeholder titles only.
import type { Programme } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { leftAt, nowNextAt, progressAt } from './programmes.ts';

const MINUTE = 60_000;
const at = (minutes: number): number => minutes * MINUTE;
const show = (title: string, from: number, to: number): Programme => ({
  channelId: 'epg-1',
  title,
  start: at(from),
  end: at(to),
});

describe('nowNextAt', () => {
  const a = show('A', 0, 30);
  const b = show('B', 30, 60);
  const c = show('C', 60, 90);

  it('finds the programme on now and the one after it, whatever the answer’s order', () => {
    expect(nowNextAt([c, a, b], at(10))).toEqual({ now: a, next: b });
    expect(nowNextAt([a, b, c], at(30))).toEqual({ now: b, next: c });
    expect(nowNextAt([a, b, c], at(89))).toEqual({ now: c });
  });

  it('nothing on now: the next one still shows', () => {
    expect(nowNextAt([b, c], at(10))).toEqual({ next: b });
    expect(nowNextAt([a], at(30))).toEqual({});
  });

  it('no answer, an empty one, or only broken entries: no line', () => {
    expect(nowNextAt(undefined, at(10))).toEqual({});
    expect(nowNextAt([], at(10))).toEqual({});
    expect(nowNextAt([show('Broken', 20, 20), show('Backwards', 40, 30)], at(20))).toEqual({});
  });

  it('overlapping entries: the latest start is on now; next starts after it ends', () => {
    const long = show('Long', 0, 120);
    const inside = show('Inside', 20, 40);
    expect(nowNextAt([long, inside, c], at(25))).toEqual({ now: inside, next: c });
  });
});

describe('progressAt and leftAt', () => {
  const a = show('A', 0, 40);

  it('progress runs from 0 to 1 and stays inside', () => {
    expect(progressAt(a, at(10))).toBe(0.25);
    expect(progressAt(a, at(-5))).toBe(0);
    expect(progressAt(a, at(50))).toBe(1);
    expect(progressAt(show('Empty', 10, 10), at(10))).toBe(0);
  });

  it('time left is rounded up to the minute, never below 0', () => {
    expect(leftAt(a, at(10))).toBe(at(30));
    expect(leftAt(a, at(39) + 1)).toBe(at(1));
    expect(leftAt(a, at(41))).toBe(0);
  });
});
