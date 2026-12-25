// The night of the home server (CMP-06; OD-31): its own time zone, and the two days a year that are an
// hour shorter or longer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNight, nextNight } from './night.ts';

beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Paris');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const at = (iso: string): number => Date.parse(iso);
const iso = (time: number): string => new Date(time).toISOString();

describe('the night', () => {
  it.each([
    ['2026-12-25T00:59:59+01:00', false],
    ['2026-12-25T01:00:00+01:00', true],
    ['2026-12-25T06:59:59+01:00', true],
    ['2026-12-25T07:00:00+01:00', false],
    ['2026-07-14T01:00:00+02:00', true],
    ['2026-12-25T12:00:00+01:00', false],
  ])('%s: %s', (time, expected) => {
    expect(isNight(at(time))).toBe(expected);
  });

  it.each([
    ['at noon, tomorrow’s', '2026-12-25T12:00:00+01:00', '2026-12-26T01:00:00+01:00'],
    ['after midnight, today’s', '2026-12-25T00:30:00+01:00', '2026-12-25T01:00:00+01:00'],
    ['at 01:00, the one after', '2026-12-25T01:00:00+01:00', '2026-12-26T01:00:00+01:00'],
    // From summer to winter time: 25 hours.
    ['over the long day', '2026-10-25T01:00:00+02:00', '2026-10-26T01:00:00+01:00'],
    // And 23.
    ['over the short one', '2026-03-29T01:00:00+01:00', '2026-03-30T01:00:00+02:00'],
    ['over a year’s end', '2026-12-31T23:00:00+01:00', '2027-01-01T01:00:00+01:00'],
  ])('the next one is, %s', (_when, from, expected) => {
    expect(iso(nextNight(at(from)))).toBe(iso(at(expected)));
  });
});
