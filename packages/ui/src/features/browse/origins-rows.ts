// The rows of the rail by language and by year (UI-22; 05 §4.7.1), pure, in the shape of Salon's other rail
// (../live/salon-rail.ts), so that the same model and the same list draw them: Favourites while there are
// some, the Top 500, then what the open place has, its name over the first row of it, the adult entry with a
// line, and last the way to the providers' categories. Which rows there are is the service's to say.
import type { OriginEntry, OriginPlace, OriginRail } from '@salon/core/app';
import type { LangTag } from '@salon/core/domain';
import { FAVOURITES_ROW, TO_PROVIDER, type SalonRailEntry } from '../live/salon-rail.ts';
import { isCountry, type OriginNames } from './origins-words.ts';

const NO_TAGS: readonly LangTag[] = [];
/** The chips that every title of a place would have: none of its posters says them (05 §4.18). */
const SHARED: Readonly<Partial<Record<OriginPlace, readonly LangTag[]>>> = {
  ar: ['ar'],
  fr: ['fr'],
  en: ['en'],
  sub: ['sub'],
  'dub-ar': ['dub-ar'],
};
const sharedIn = (place: OriginPlace): readonly LangTag[] =>
  SHARED[isCountry(place) ? 'ar' : place] ?? NO_TAGS;

export interface OriginRows {
  /** The row of an entry: the same object while the entry is. */
  of(entry: OriginEntry, isFirst: boolean): SalonRailEntry;
  /** The rows of now. */
  all(rail: OriginRail, withFavourites: boolean): readonly SalonRailEntry[];
}

export function createOriginRows(names: OriginNames): OriginRows {
  const plain = new WeakMap<OriginEntry, SalonRailEntry>();
  /** The same at the head of its place. */
  const first = new WeakMap<OriginEntry, SalonRailEntry>();

  const make = (entry: OriginEntry, isFirst: boolean): SalonRailEntry => {
    const isAdult = entry.row.by === 'theme' && entry.row.theme === 'adult';
    return {
      id: entry.id,
      name: '',
      salon: {
        name: (t, inRail) => (inRail ? names.row(entry, t) : names.entry(entry, t)),
        ...(isFirst
          ? { head: (t: Parameters<OriginNames['whole']>[1]) => names.whole(entry.place, t) }
          : isAdult
            ? { head: null }
            : {}),
      },
      group: null,
      entry: entry.opens,
      origin: { entry, shared: sharedIn(entry.place) },
    };
  };

  const of: OriginRows['of'] = (entry, isFirst) => {
    const known = isFirst ? first : plain;
    let row = known.get(entry);
    if (row === undefined) {
      row = make(entry, isFirst);
      known.set(entry, row);
    }
    return row;
  };

  return {
    of,
    all: ({ top, entries }, withFavourites) => [
      ...(withFavourites ? [FAVOURITES_ROW] : []),
      ...(top === null ? [] : [of(top, false)]),
      ...entries.map((entry, at) => of(entry, at === 0)),
      TO_PROVIDER,
    ],
  };
}
