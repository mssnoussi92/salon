// A channel's evening in its sheet (UI-17; 05 §2.17, §4.6; US-23 AC2): what is on, then what follows, one
// line each. Pure. How far it goes is what the provider answered for the channel: nothing more is asked.
import type { Programme } from '@salon/core/domain';

/** Eight lines at most (05 §4.6). */
const LINES = 8;
/** "Tonight" from this hour, "Today" before (05 §2.17). */
const TONIGHT_HOUR = 18;

export interface EveningLine {
  readonly programme: Programme;
  /** How much of it has passed, from 0 to 1; undefined: not on yet. */
  readonly past?: number;
}

/** What is on at `now` and after, by its hour; none without a guide. */
export function eveningOf(
  programmes: readonly Programme[] | undefined,
  now: number,
  most = LINES,
): readonly EveningLine[] {
  if (programmes === undefined) return [];
  return programmes
    .filter(({ start, end }) => end > start && end > now)
    .sort((a, b) => a.start - b.start)
    .slice(0, most)
    .map((programme) =>
      programme.start <= now
        ? { programme, past: (now - programme.start) / (programme.end - programme.start) }
        : { programme },
    );
}

export const isTonight = (now: number): boolean => new Date(now).getHours() >= TONIGHT_HOUR;
