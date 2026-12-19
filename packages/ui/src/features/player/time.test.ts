// The player's times (US-42 AC1): the clock text beside the seek bar and the buffered range.
import { describe, expect, it } from 'vitest';
import { bufferedEnd, clockOf, type BufferedRanges } from './time.ts';

const ranges = (...spans: readonly (readonly [number, number])[]): BufferedRanges => ({
  length: spans.length,
  start: (i) => spans[i]?.[0] ?? Number.NaN,
  end: (i) => spans[i]?.[1] ?? Number.NaN,
});

describe('clockOf', () => {
  it('minutes and seconds, with the hours when there are any', () => {
    expect(clockOf(0)).toBe('0:00');
    expect(clockOf(9)).toBe('0:09');
    expect(clockOf(2530)).toBe('42:10');
    expect(clockOf(4190.9)).toBe('1:09:50');
    expect(clockOf(36000)).toBe('10:00:00');
  });

  it('a negative, unknown or infinite time reads as 0:00', () => {
    expect(clockOf(-3)).toBe('0:00');
    expect(clockOf(Number.NaN)).toBe('0:00');
    expect(clockOf(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('bufferedEnd', () => {
  it('the end of the range around the position', () => {
    expect(bufferedEnd(ranges([0, 30], [100, 160]), 12)).toBe(30);
    expect(bufferedEnd(ranges([0, 30], [100, 160]), 120)).toBe(160);
  });

  it('just before a range (a fresh seek) counts as inside it', () => {
    expect(bufferedEnd(ranges([100.5, 160]), 100)).toBe(160);
  });

  it('the position itself when nothing is buffered there, or no ranges at all', () => {
    expect(bufferedEnd(ranges([0, 30]), 60)).toBe(60);
    expect(bufferedEnd(ranges(), 60)).toBe(60);
    expect(bufferedEnd(null, 60)).toBe(60);
    expect(bufferedEnd(undefined, 60)).toBe(60);
    expect(bufferedEnd(ranges([0, Number.POSITIVE_INFINITY]), 60)).toBe(60);
  });
});
