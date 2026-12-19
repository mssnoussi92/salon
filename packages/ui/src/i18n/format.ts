// Dates, times, numbers, relative times and durations in the interface language and the device's
// time zone, on a 24-hour clock (UI-03; PRD US-61 AC3, I18N-04; 05 §7.6; 04 §3: `Intl` only).
//
// What comes from where, and why (checked on the Chromium 79 snapshot, 2026-12-08):
// - Day and month names: `Intl.DateTimeFormat#formatToParts`, put in order by the catalogue. Whole
//   `Intl` patterns differ between engines (Chromium 79 writes "Tue, 8 Dec" and "mar. 8 déc. à
//   21:40"; newer data "Tue 8 Dec"), so the order is ours and every engine shows 05 §7.6's form.
// - The time: the hours and minutes themselves. Both languages use "21:40", and `hour12: false`
//   wrote "24:05" for 00:05 in some Chromium versions after 79.
// - Numbers: `Intl.NumberFormat`. Relative times: `Intl.RelativeTimeFormat`, `short` style.
// - Durations: the catalogue; Chromium 79 has no `Intl.DurationFormat`.
// Where an engine lacks the language's data (UNVERIFIED on the LG and CHiQ, 05 §7.6), the
// catalogue's `format.fallback.*` words are used instead.
import type { Messages } from './en.ts';
import { intlSupports } from './intl.ts';
import { INTL_TAGS, type Locale } from './locale.ts';
import { formatNumber } from './numbers.ts';

export interface Formats {
  /** "1,240" · "1 240" */
  number(n: number): string;
  /** "Tue 8 Dec" · "mar. 8 déc." (epoch ms, the device's time zone) */
  date(at: number): string;
  /** "Tue 8 Dec 2026" · "mar. 8 déc. 2026" */
  dateWithYear(at: number): string;
  /** "21:40" in both languages */
  time(at: number): string;
  /** "Tue 8 Dec, 21:40" · "mar. 8 déc., 21:40" */
  dateTime(at: number): string;
  /** `at` seen from `now` (the Clock's): "2 min ago", "in 3 hr", "yesterday" · "il y a 2 min" */
  relative(at: number, now: number): string;
  /** A duration or a countdown, its two largest units: "1 h 52 min", "3 d 4 h" · "3 j 4 h" */
  duration(ms: number): string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The unit a relative time is written in, largest first; months and years are approximate. */
const RELATIVE_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnitSingular, number])[] = [
  ['year', 365 * DAY],
  ['month', 30 * DAY],
  ['week', 7 * DAY],
  ['day', DAY],
  ['hour', HOUR],
  ['minute', MINUTE],
];

interface DateParts {
  readonly weekday: string;
  readonly day: string;
  readonly month: string;
  readonly year: string;
}

/** Builds an `Intl` object once, on first use (a TV pays for each one it makes). */
function once<T>(make: () => T): () => T {
  let made: { readonly value: T } | undefined;
  return () => {
    if (made === undefined) made = { value: make() };
    return made.value;
  };
}

const twoDigits = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** A language's formatters; `messages` is that language's catalogue (or its pseudo-locale). */
export function createFormats(locale: Locale, messages: Messages): Formats {
  const tag = INTL_TAGS[locale];
  const names = once(() =>
    intlSupports('DateTimeFormat', tag)
      ? new Intl.DateTimeFormat(tag, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : undefined,
  );
  const relativeTime = once(() =>
    intlSupports('RelativeTimeFormat', tag)
      ? new Intl.RelativeTimeFormat(tag, { style: 'short', numeric: 'auto' })
      : undefined,
  );

  const dateParts = (at: number): DateParts => {
    const date = new Date(at);
    const intl = names();
    if (intl === undefined) {
      return {
        weekday: messages['format.fallback.weekday'](date.getDay()),
        day: String(date.getDate()),
        month: messages['format.fallback.month'](date.getMonth()),
        year: String(date.getFullYear()),
      };
    }
    const parts = intl.formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? '';
    return { weekday: part('weekday'), day: part('day'), month: part('month'), year: part('year') };
  };
  const number = (n: number): string => formatNumber(locale, n);
  const date = (at: number): string => {
    const p = dateParts(at);
    return messages['format.date'](p.weekday, p.day, p.month);
  };
  const time = (at: number): string => {
    const d = new Date(at);
    return messages['format.time'](twoDigits(d.getHours()), twoDigits(d.getMinutes()));
  };

  return {
    number,
    date,
    dateWithYear(at) {
      const p = dateParts(at);
      return messages['format.date.year'](p.weekday, p.day, p.month, p.year);
    },
    time,
    dateTime: (at) => messages['format.datetime'](date(at), time(at)),
    relative(at, now) {
      const delta = at - now;
      const step = RELATIVE_UNITS.find(([, ms]) => Math.abs(delta) >= ms);
      const unit = step === undefined ? 'second' : step[0];
      // Toward zero, as a clock reads: 2 min 50 s ago is "2 min ago". `|| 0` turns -0 into 0.
      const value = Math.trunc(delta / (step === undefined ? SECOND : step[1])) || 0;
      const intl = relativeTime();
      return intl === undefined
        ? messages['format.fallback.relative'](value, unit)
        : intl.format(value, unit);
    },
    duration(ms) {
      // Rounded down, as a countdown reads; a negative or unknown duration reads as none.
      const total = ms > 0 ? ms : 0;
      if (total < MINUTE) {
        return messages['format.duration.seconds'](number(Math.floor(total / SECOND)));
      }
      const amounts = [
        ['format.duration.days', Math.floor(total / DAY)],
        ['format.duration.hours', Math.floor((total % DAY) / HOUR)],
        ['format.duration.minutes', Math.floor((total % HOUR) / MINUTE)],
      ] as const;
      // The largest unit that isn't zero and the one after it, if that isn't zero: "3 d", not "3 d 0 h".
      const first = amounts.findIndex(([, n]) => n > 0);
      return amounts
        .slice(first, first + 2)
        .filter(([, n]) => n > 0)
        .map(([key, n]) => messages[key](number(n)))
        .join(' ');
    },
  };
}
