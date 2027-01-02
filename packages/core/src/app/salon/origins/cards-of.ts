// The number beside an entry of the rail by language and by year (US-74; ADR-0024 §6.1; 05 §4.7.1): the
// cards on this device, each title once, and whether they are all. Never a number of the home server's.
import type { SalonTitlesState } from '../types.ts';
import { hasFilter } from './places.ts';
import type { OriginRail } from './types.ts';

export interface CardsThere {
  readonly count: number;
  /** "38 films"; else "120 films and more", which can be so for good: see `cardsOf`. */
  readonly isWhole: boolean;
}

/** The Top 500 and Best rated end there, whoever has more. */
export const TOP_CARDS = 500;

/**
 * Of the entry that is open. Whole: every page of every account was read. An account that is there by the
 * names of its lists has films that no name says where they belong, so with one an entry is never whole,
 * but for All years of all languages without a filter: that is all its lists.
 *
 * It says nothing of what is still on its way: `SalonTitlesState`'s `reading.rest` does.
 */
export function cardsOf(
  state: SalonTitlesState,
  { open: { place, row }, filters, isAsking, byNames, notes }: OriginRail,
): CardsThere {
  if (state.s !== 'ready') return { count: 0, isWhole: false };
  const count = state.rows.length;
  const isAll = place === 'all' && row.by === 'all' && !hasFilter(filters);
  const isFull = row.by === 'best' && count >= TOP_CARDS;
  const isWhole =
    !isAsking &&
    state.reading.rest === 'none' &&
    state.waiting === undefined &&
    state.notes.length === 0 &&
    notes.length === 0 &&
    (byNames.length === 0 || isAll || isFull);
  return { count, isWhole };
}
