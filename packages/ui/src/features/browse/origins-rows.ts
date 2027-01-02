// The rows of the rail by language and by year (UI-22; 05 §4.7.1), pure, in the shape of Salon's other rail
// (../live/salon-rail.ts), so that the same model and the same list draw them: Favourites while there are
// some, the Top 500, the row that opens the filters, then what the open place has, its name over the first
// row of it, the adult entry with a line, and last the way to the providers' categories. Which rows there are
// is the service's to say. The filters that are on are said by their own row and by the open one.
import type { OriginEntry, OriginFilters, OriginPlace, OriginRail } from '@salon/core/app';
import type { LangTag } from '@salon/core/domain';
import { FAVOURITES_ROW, TO_PROVIDER, type SalonRailEntry } from '../live/salon-rail.ts';
import { isCountry, isFiltered, type OriginNames } from './origins-words.ts';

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

/** The row that opens the filters. Never an entry's ID. */
export const FILTERS_ID = ':filters';

/** The name of a place and the filters beside it have room for so many letters in the rail. */
const HEAD_LETTERS = 20;

/** What the filters make of an entry's list: its place is kept apart from the one without them. */
const keyOf = ({ genres, ratingMin, availableIn }: OriginFilters): string =>
  [...genres, ratingMin, availableIn].filter((each) => each !== null).join('+');

export interface OriginRows {
  /** The rows of now: of an entry the same object while the entry and the filters are. */
  all(rail: OriginRail, withFavourites: boolean): readonly SalonRailEntry[];
}

/** `withFilters`: on the TV. Elsewhere the filters have a key of their own, away from the rail. */
export function createOriginRows(names: OriginNames, withFilters: boolean): OriginRows {
  const toProvider: SalonRailEntry = {
    ...TO_PROVIDER,
    salon: {
      ...TO_PROVIDER.salon,
      name: (t, inRail) => (inRail ? names.say().provider : t('live.salon.to.provider')),
    },
  };
  let filters: OriginFilters | null = null;
  let plain = new WeakMap<OriginEntry, SalonRailEntry>();
  /** The same at the head of its place. */
  let first = new WeakMap<OriginEntry, SalonRailEntry>();
  /** The row of the filters, by the place of what is open: not all of them rule each. */
  let byPlace = new Map<OriginPlace, SalonRailEntry>();

  function filtersRow({ filters: of, open: { place } }: OriginRail): SalonRailEntry {
    let row = byPlace.get(place);
    if (row === undefined) {
      row = {
        id: FILTERS_ID,
        name: '',
        salon: {
          name: (t, inRail) => names.filtersRow(names.filters(of, place, t), inRail),
          // OK alone opens it, and it opens nothing of the list.
          isWay: true,
          sign: { icon: 'filter', isOn: isFiltered(of, place) },
        },
        group: null,
        entry: null,
      };
      byPlace.set(place, row);
    }
    return row;
  }

  const make = (entry: OriginEntry, isFirst: boolean, of: OriginFilters): SalonRailEntry => {
    const key = keyOf(of);
    const isAdult = entry.row.by === 'theme' && entry.row.theme === 'adult';
    return {
      id: entry.id,
      name: '',
      salon: {
        name: (t, inRail) => (inRail ? names.row(entry, t) : names.entry(entry, t)),
        whileOpen(t) {
          const on = names.filters(of, entry.place, t);
          if (on === null) return undefined;
          if (!isFirst) return { line: on.short };
          const head = names.beside(entry.place, t);
          const isLong = `${head} · ${on.short}`.length > HEAD_LETTERS;
          return { head, line: isLong ? on.count : on.short };
        },
        ...(isFirst
          ? { head: (t: Parameters<OriginNames['whole']>[1]) => names.whole(entry.place, t) }
          : isAdult
            ? { head: null }
            : {}),
      },
      group: null,
      entry: entry.opens,
      origin: {
        entry,
        shared: sharedIn(entry.place),
        list: key === '' ? entry.id : `${entry.id} ${key}`,
      },
    };
  };

  return {
    all(rail, withFavourites) {
      const now = rail.filters;
      if (now !== filters) {
        filters = now;
        plain = new WeakMap();
        first = new WeakMap();
        byPlace = new Map();
      }
      const of = (entry: OriginEntry, isFirst: boolean): SalonRailEntry => {
        const known = isFirst ? first : plain;
        let row = known.get(entry);
        if (row === undefined) {
          row = make(entry, isFirst, now);
          known.set(entry, row);
        }
        return row;
      };
      const { top, entries } = rail;
      return [
        ...(withFavourites ? [FAVOURITES_ROW] : []),
        ...(top === null ? [] : [of(top, false)]),
        ...(withFilters ? [filtersRow(rail)] : []),
        ...entries.map((entry, at) => of(entry, at === 0)),
        toProvider,
      ];
    },
  };
}
