// The words dates, times and durations are built from, in French (UI-03; PRD US-61 AC3; 05 §7.6).
// Draft wording: someone at home checks the French (05 §10.2, UI-09).
import type { formatEn } from './messages.en.ts';
import { plural, type PluralForms } from './plural.ts';

/** For an engine without French `Intl` data (05 §7.6, UNVERIFIED on the TVs); Sunday first. */
const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

/** `Intl.RelativeTimeFormat`'s `short` style (fr): "il y a 2 min", "dans 3 h". */
const UNITS: Readonly<Record<Intl.RelativeTimeFormatUnitSingular, PluralForms>> = {
  second: { other: '#\u00a0s' },
  minute: { other: '#\u00a0min' },
  hour: { other: '#\u00a0h' },
  day: { other: '#\u00a0j' },
  week: { other: '#\u00a0sem.' },
  month: { other: '#\u00a0m.' },
  quarter: { other: '#\u00a0trim.' },
  year: { other: '#\u00a0a' },
};

export const formatFr = {
  'format.date': (weekday: string, day: string, month: string) => `${weekday} ${day} ${month}`,
  'format.date.year': (weekday: string, day: string, month: string, year: string) =>
    `${weekday} ${day} ${month} ${year}`,
  'format.time': (hours: string, minutes: string) => `${hours}:${minutes}`,
  /** "mar. 8 déc., 21:40" (05 §7.6). */
  'format.datetime': (date: string, time: string) => `${date}, ${time}`,
  'format.duration.days': (n: string) => `${n}\u00a0j`,
  'format.duration.hours': (n: string) => `${n}\u00a0h`,
  'format.duration.minutes': (n: string) => `${n}\u00a0min`,
  'format.duration.seconds': (n: string) => `${n}\u00a0s`,
  'format.fallback.weekday': (day: number) => WEEKDAYS[day] ?? '',
  'format.fallback.month': (month: number) => MONTHS[month] ?? '',
  'format.fallback.relative': (value: number, unit: Intl.RelativeTimeFormatUnitSingular) => {
    if (value === 0) return 'maintenant';
    const amount = plural('fr', Math.abs(value), UNITS[unit]);
    return value < 0 ? `il y a ${amount}` : `dans ${amount}`;
  },
} satisfies typeof formatEn;
