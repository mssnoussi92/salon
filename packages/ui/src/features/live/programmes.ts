// Now and next from a channel's EPG answer (US-19 AC2; 05 §4.6; PRD US-23 AC2): the programme on
// at a time, the one after it, how far through it is and how long is left. Pure, so the rows, the TV's
// wall and the player's banner agree, and it is tested without a view. Times are UTC epoch ms from the
// source's `*_timestamp` fields (ADR-0004 §3).
import type { Programme } from '@salon/core/domain';

export interface NowNext {
  /** On at `at`: `start ≤ at < end`. */
  readonly now?: Programme;
  /** The first programme that starts at or after the current one ends (or after `at`). */
  readonly next?: Programme;
}

const NOTHING: NowNext = {};

/** The programme on at `at` and the one after it; nothing for an empty or missing answer. */
export function nowNextAt(programmes: readonly Programme[] | undefined, at: number): NowNext {
  if (programmes === undefined || programmes.length === 0) return NOTHING;
  let now: Programme | undefined;
  for (const programme of programmes) {
    if (programme.end <= programme.start) continue;
    if (programme.start <= at && at < programme.end) {
      if (now === undefined || programme.start > now.start) now = programme;
    }
  }
  const after = now === undefined ? at : now.end;
  let next: Programme | undefined;
  for (const programme of programmes) {
    if (programme === now || programme.end <= programme.start) continue;
    if (programme.start >= after && (next === undefined || programme.start < next.start)) {
      next = programme;
    }
  }
  return {
    ...(now === undefined ? {} : { now }),
    ...(next === undefined ? {} : { next }),
  };
}

/** How far through `programme` `at` is, from 0 to 1. */
export function progressAt(programme: Programme, at: number): number {
  const length = programme.end - programme.start;
  if (length <= 0) return 0;
  return Math.min(1, Math.max(0, (at - programme.start) / length));
}

/** What is left of `programme` at `at`, in ms, rounded up to the minute so it never reads 0 while on. */
export function leftAt(programme: Programme, at: number): number {
  const left = Math.max(0, programme.end - at);
  return Math.ceil(left / 60_000) * 60_000;
}
