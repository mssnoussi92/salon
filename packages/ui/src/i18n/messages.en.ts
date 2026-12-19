// The words dates, times and durations are built from, in English (UI-03; PRD US-61 AC3; 05 §7.6).
// The formatters (format.ts) fill them in; views call `format.date(…)`, never these keys. The
// pseudo-locale leaves `format.*` as it is, so formatted values stay readable there.
import { plural, type PluralForms } from './plural.ts';

/** For an engine without English `Intl` data; in `Date.getDay()` order, Sunday first. */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Intl.RelativeTimeFormat`'s `short` style (en-GB): "2 min ago", "in 3 hr", "2 days ago". */
const UNITS: Readonly<Record<Intl.RelativeTimeFormatUnitSingular, PluralForms>> = {
  second: { other: '# sec' },
  minute: { other: '# min' },
  hour: { other: '# hr' },
  day: { one: '# day', other: '# days' },
  week: { other: '# wk' },
  month: { other: '# mo' },
  quarter: { other: '# qtr' },
  year: { other: '# yr' },
};

export const formatEn = {
  /** "Tue 8 Dec": the names come from `Intl`, the order from here, so every engine agrees. */
  'format.date': (weekday: string, day: string, month: string) => `${weekday} ${day} ${month}`,
  /** "Tue 8 Dec 2026" */
  'format.date.year': (weekday: string, day: string, month: string, year: string) =>
    `${weekday} ${day} ${month} ${year}`,
  /** "21:40": a 24-hour clock in both languages (US-61 AC3). */
  'format.time': (hours: string, minutes: string) => `${hours}:${minutes}`,
  /** "Tue 8 Dec, 21:40" */
  'format.datetime': (date: string, time: string) => `${date}, ${time}`,
  // Durations and countdowns, "1 h 52 min", "3 d 4 h" (05 §7.6): Chromium 79 has no
  // Intl.DurationFormat. A no-break space keeps each number with its unit.
  'format.duration.days': (n: string) => `${n}\u00a0d`,
  'format.duration.hours': (n: string) => `${n}\u00a0h`,
  'format.duration.minutes': (n: string) => `${n}\u00a0min`,
  'format.duration.seconds': (n: string) => `${n}\u00a0s`,
  // For an engine without this language's `Intl` data (UNVERIFIED on the TVs, 05 §7.6).
  'format.fallback.weekday': (day: number) => WEEKDAYS[day] ?? '',
  'format.fallback.month': (month: number) => MONTHS[month] ?? '',
  'format.fallback.relative': (value: number, unit: Intl.RelativeTimeFormatUnitSingular) => {
    if (value === 0) return 'now';
    const amount = plural('en', Math.abs(value), UNITS[unit]);
    return value < 0 ? `${amount} ago` : `in ${amount}`;
  },
};
