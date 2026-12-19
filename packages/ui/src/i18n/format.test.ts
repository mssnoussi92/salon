import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from './en.ts';
import { createFormats } from './format.ts';
import { fr } from './fr.ts';

// Local times, so the tests hold in any time zone: the formatters use the device's.
const AT = new Date(2026, 11, 8, 21, 40).getTime(); // a Tuesday
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An engine with `Intl` but without data for any language. */
function withoutIntlData(): void {
  for (const service of [
    'DateTimeFormat',
    'NumberFormat',
    'PluralRules',
    'RelativeTimeFormat',
  ] as const) {
    vi.spyOn(Intl[service], 'supportedLocalesOf').mockReturnValue([]);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('dates and times (05 §7.6, US-61 AC3)', () => {
  const english = createFormats('en', en);
  const french = createFormats('fr', fr);

  it('writes the date, with and without the year, in each language', () => {
    expect(english.date(AT)).toBe('Tue 8 Dec');
    expect(french.date(AT)).toBe('mar. 8 déc.');
    expect(english.dateWithYear(AT)).toBe('Tue 8 Dec 2026');
    expect(french.dateWithYear(AT)).toBe('mar. 8 déc. 2026');
  });

  it('uses a 24-hour clock in both languages', () => {
    expect(english.time(AT)).toBe('21:40');
    expect(french.time(AT)).toBe('21:40');
    expect(english.time(new Date(2026, 11, 8, 0, 5).getTime())).toBe('00:05');
    expect(english.dateTime(AT)).toBe('Tue 8 Dec, 21:40');
    expect(french.dateTime(AT)).toBe('mar. 8 déc., 21:40');
  });

  it('writes numbers in the language', () => {
    expect(english.number(1240)).toBe('1,240');
    expect(french.number(1240)).toBe('1\u202f240');
  });
});

describe('relative times (05 §7.6: "2 min ago" · "il y a 2 min")', () => {
  const english = createFormats('en', en);
  const french = createFormats('fr', fr);

  it('picks the largest whole unit, toward zero', () => {
    expect(english.relative(AT - 2 * MINUTE, AT)).toBe('2 min ago');
    expect(french.relative(AT - 2 * MINUTE, AT)).toBe('il y a 2\u00a0min');
    expect(english.relative(AT - (2 * MINUTE + 50 * SECOND), AT)).toBe('2 min ago');
    expect(english.relative(AT - 45 * SECOND, AT)).toBe('45 sec ago');
    expect(english.relative(AT + 3 * HOUR, AT)).toBe('in 3 hr');
    expect(french.relative(AT + 3 * HOUR, AT)).toBe('dans 3\u00a0h');
    expect(english.relative(AT - 100 * DAY, AT)).toBe('3 mo ago');
    expect(english.relative(AT - 800 * DAY, AT)).toBe('2 yr ago');
  });

  it('says now and yesterday where the language has a word for it', () => {
    expect(english.relative(AT, AT)).toBe('now');
    expect(english.relative(AT - 400, AT)).toBe('now');
    expect(french.relative(AT, AT)).toBe('maintenant');
    expect(english.relative(AT - DAY, AT)).toBe('yesterday');
    expect(french.relative(AT - DAY, AT)).toBe('hier');
  });
});

describe('durations and countdowns (05 §7.6: "1 h 52 min", "3 d 4 h" · "3 j 4 h")', () => {
  const english = createFormats('en', en);
  const french = createFormats('fr', fr);
  /** The no-break spaces between a number and its unit, as plain spaces, for reading. */
  const plain = (text: string) => text.replace(/\u00a0/g, ' ');

  it('keeps the two largest units, without a zero one', () => {
    expect(plain(english.duration(HOUR + 52 * MINUTE))).toBe('1 h 52 min');
    expect(plain(french.duration(HOUR + 52 * MINUTE))).toBe('1 h 52 min');
    expect(plain(english.duration(3 * DAY + 4 * HOUR + 5 * MINUTE))).toBe('3 d 4 h');
    expect(plain(french.duration(3 * DAY + 4 * HOUR))).toBe('3 j 4 h');
    expect(plain(english.duration(23 * HOUR + 41 * MINUTE + 59 * SECOND))).toBe('23 h 41 min');
    expect(plain(english.duration(52 * MINUTE + 30 * SECOND))).toBe('52 min');
    expect(plain(english.duration(2 * HOUR))).toBe('2 h');
    expect(plain(english.duration(3 * DAY + 5 * MINUTE))).toBe('3 d');
  });

  it('shows seconds only under a minute, and nothing below zero', () => {
    expect(plain(english.duration(45 * SECOND + 900))).toBe('45 s');
    expect(plain(english.duration(-5 * MINUTE))).toBe('0 s');
    expect(plain(english.duration(Number.NaN))).toBe('0 s');
  });

  it('keeps each number with its unit on one line', () => {
    expect(english.duration(HOUR + 52 * MINUTE)).toBe('1\u00a0h 52\u00a0min');
  });
});

describe('an engine without Intl data for the language (UNVERIFIED on the TVs, 05 §7.6)', () => {
  it('takes the names and relative times from the catalogue, in the same form', async () => {
    withoutIntlData();
    const fresh = await import('./format.ts');
    const english = fresh.createFormats('en', en);
    const french = fresh.createFormats('fr', fr);
    expect(english.dateTime(AT)).toBe('Tue 8 Dec, 21:40');
    expect(french.dateTime(AT)).toBe('mar. 8 déc., 21:40');
    expect(french.dateWithYear(new Date(2027, 1, 14, 9, 3).getTime())).toBe('dim. 14 févr. 2027');
    expect(french.number(1240)).toBe('1\u202f240');

    expect(english.relative(AT - 2 * MINUTE, AT)).toBe('2 min ago');
    expect(english.relative(AT + 3 * HOUR, AT)).toBe('in 3 hr');
    expect(english.relative(AT - DAY, AT)).toBe('1 day ago');
    expect(english.relative(AT - 2 * DAY, AT)).toBe('2 days ago');
    expect(english.relative(AT, AT)).toBe('now');
    expect(french.relative(AT - 2 * MINUTE, AT)).toBe('il y a 2\u00a0min');
    expect(french.relative(AT + 3 * HOUR, AT)).toBe('dans 3\u00a0h');
    expect(french.relative(AT, AT)).toBe('maintenant');
  });

  it('gives an empty name for a day or month out of range, rather than "undefined"', () => {
    expect(en['format.fallback.weekday'](7)).toBe('');
    expect(fr['format.fallback.month'](12)).toBe('');
  });
});
