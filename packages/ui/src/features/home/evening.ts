// The evening grid's arithmetic (UI-14; 05 §2.17): what the household's channels show now and next, on
// one time line. Without a view and without a unit: the caller says how long the line is, in minutes
// and in whatever it draws with (TV design px, or 100 for shares of the row), so the TV, the Fold and
// the laptop lay the same evening out. Nothing here is measured on a screen; times are epoch ms, so an
// evening over midnight or over a change of the hour is one like the others.
import type { Programme } from '@salon/core/domain';

/** The evening's name from this hour on (05 §4.5): "On now" before. */
const TONIGHT_FROM = 18;
const MINUTE_MS = 60_000;
const HALF_HOUR_MS = 30 * MINUTE_MS;
/** Under this width a title is left out rather than cut to three letters (05 §2.17). */
const WORDS_MS = 20 * MINUTE_MS;
/** A half hour this near the hour it is gives it its place over the line. */
const NEAR_MS = 8 * MINUTE_MS;

/** 05 §2.17's lines: 1 h 45 on the TV and the laptop, 1 h 30 on the Fold. */
export const LONG_LINE_MS = 105 * MINUTE_MS;
export const FOLD_LINE_MS = 90 * MINUTE_MS;

export interface EveningSpan {
  /** How much time the line shows. */
  readonly ms: number;
  /** Its length, in the unit the pieces come in. */
  readonly size: number;
}

/** A programme's place on the line. */
export interface EveningPiece {
  readonly programme: Programme;
  /** From the line's start. */
  readonly start: number;
  readonly size: number;
  /** It ends after the line does: its piece runs off the screen's end. */
  readonly runsOff: boolean;
  /** Wide enough for its title. */
  readonly words: boolean;
}

/** A channel's line: at most the programme on now and the one after it. */
export interface EveningRow {
  readonly now: EveningPiece | null;
  readonly next: EveningPiece | null;
}

export interface Evening {
  /** When the line starts: the last half hour. */
  readonly from: number;
  /** The place of the hour it is. */
  readonly at: number;
  /** The half hours over the line, without the one it starts at and the one the hour it is stands on. */
  readonly hours: readonly { readonly time: number; readonly at: number }[];
  /** One per channel asked for, in the same order. */
  readonly rows: readonly EveningRow[];
}

/** The last half hour on the device's clock (21:00 at 21:14). */
function lastHalfHour(now: number): number {
  const clock = new Date(now);
  const past = (clock.getMinutes() % 30) * MINUTE_MS + clock.getSeconds() * 1000;
  return now - past - clock.getMilliseconds();
}

/** The programme a channel shows at `now`: of two that overlap, the one that started last. */
export function onNow(
  programmes: readonly Programme[] | undefined,
  now: number,
): Programme | undefined {
  let on: Programme | undefined;
  for (const each of programmes ?? []) {
    if (each.start > now || each.end <= now) continue;
    if (on === undefined || each.start > on.start) on = each;
  }
  return on;
}

/** The first programme to start after `now`. */
function after(programmes: readonly Programme[] | undefined, now: number): Programme | undefined {
  let next: Programme | undefined;
  for (const each of programmes ?? []) {
    if (each.start <= now || each.end <= each.start) continue;
    if (next === undefined || each.start < next.start) next = each;
  }
  return next;
}

/** Where each channel's programmes stand on a line of `span`, at `now`. */
export function layoutEvening(
  rows: readonly (readonly Programme[] | undefined)[],
  now: number,
  span: EveningSpan,
): Evening {
  const from = lastHalfHour(now);
  const to = from + span.ms;
  const place = (time: number): number => ((time - from) * span.size) / span.ms;

  /** `programme` from its start to `until` at most; null when nothing of it is on the line. */
  const piece = (programme: Programme, until: number): EveningPiece | null => {
    const start = Math.max(programme.start, from);
    const end = Math.min(programme.end, until);
    const shown = Math.min(end, to);
    if (shown <= start) return null;
    return {
      programme,
      start: place(start),
      size: place(shown) - place(start),
      runsOff: end > to,
      words: shown - start >= WORDS_MS,
    };
  };

  const hours: { readonly time: number; readonly at: number }[] = [];
  for (let time = from + HALF_HOUR_MS; time < to; time += HALF_HOUR_MS) {
    if (Math.abs(time - now) > NEAR_MS) hours.push({ time, at: place(time) });
  }

  return {
    from,
    at: place(now),
    hours,
    rows: rows.map((programmes) => {
      const on = onNow(programmes, now);
      const next = after(programmes, now);
      return {
        // The later start wins from its own start.
        now: on === undefined ? null : piece(on, next?.start ?? Infinity),
        next: next === undefined ? null : piece(next, Infinity),
      };
    }),
  };
}

/** "Tonight" from 18:00 to midnight, "On now" the rest of the day, on the device's clock. */
export const isTonight = (now: number): boolean => new Date(now).getHours() >= TONIGHT_FROM;

/** The greeting's hours (05 §3.6): morning from 5:00, afternoon from 12:00, evening from 18:00. */
export function greetingOf(now: number): 'morning' | 'afternoon' | 'evening' {
  const hour = new Date(now).getHours();
  if (hour >= TONIGHT_FROM || hour < 5) return 'evening';
  return hour < 12 ? 'morning' : 'afternoon';
}
