// The words of the rail by language and by year (UI-22; 05 §4.7.1), in both languages, in its own chunk: the
// catalogue of a language is in the first download whole, and only a TV with a home server draws this rail.
// A language, a country or a theme that another list names already is the catalogue's. What a place and a row
// are called is here too, whole and as the rail shortens it.
import type { OriginEntry, OriginFilters, OriginPlace } from '@salon/core/app';
import type { I18n, Translator } from '../../i18n/types.ts';
import { shortName, themeName } from '../live/salon-words.ts';
import type { BrowseKind } from './types.ts';

/** A language, or a country of one. */
export const isCountry = (place: OriginPlace): place is Extract<OriginPlace, `ar/${string}`> =>
  place.startsWith('ar/');

interface Words {
  readonly top: string;
  readonly years: string;
  readonly best: Readonly<Record<BrowseKind, string>>;
  readonly before: (year: string) => string;
  readonly undated: string;
  readonly places: Readonly<
    Record<'all' | 'turkish' | 'asian' | 'indian' | 'spanish' | 'ar/gulf' | 'ar/levant', string>
  >;
  /** On the wall, the remote on the open language: its countries, which OK shows. */
  readonly unfolds: (countries: string) => string;
  /** Syria and Lebanon there: with its "and" the line is longer than the wall is dark. */
  readonly levant: string;
  /** And on another one, or on a country. */
  readonly opens: string;
  /** A place in the Top 500. */
  readonly rank: (place: string) => string;
  /** On the wall, after the number of films: its one line has room for this much. */
  readonly sorting: string;
  /** In the grid's place, which has nothing yet: the whole of it. */
  readonly sorts: Readonly<Record<BrowseKind, string>>;
  /** An entry that isn't loaded, and the home server is silent. */
  readonly away: string;
  /** All years is longer than the device can hold. */
  readonly older: Readonly<Record<BrowseKind, string>>;
  /** The row that opens the sheet, and the sheet. */
  readonly filters: string;
  /** What a screen reader says of that row while one is on. */
  readonly filtersOn: (which: string) => string;
  readonly clear: string;
  readonly rating: string;
  readonly ratingFrom: (least: number) => string;
  readonly available: string;
  /** Any rating, any language. */
  readonly any: string;
  readonly genre: string;
  readonly allGenres: string;
  /** "Available in" among the filters that are on, and alone on the row, which has no room for it. */
  readonly availableIn: Readonly<Record<'ar' | 'fr', string>>;
  readonly availableShort: Readonly<Record<'ar' | 'fr', string>>;
  /** An entry that has nothing with the filters. */
  readonly nothing: (entry: string) => string;
}

const EN: Words = {
  top: 'Top 500',
  years: 'All years',
  best: { movie: 'Best rated', series: 'Best rated' },
  before: (year) => `Before ${year}`,
  undated: 'Year not known',
  places: {
    all: 'All languages',
    turkish: 'Turkish',
    asian: 'Asia',
    indian: 'India',
    spanish: 'Spanish',
    'ar/gulf': 'Gulf (Khaliji)',
    'ar/levant': 'Syria and Lebanon',
  },
  unfolds: (countries) => `OK: ${countries}`,
  levant: 'Syria, Lebanon',
  opens: 'OK opens its years',
  rank: (place) => `No. ${place}`,
  sorting: 'still sorting',
  sorts: {
    movie:
      'Your home server is still sorting. These films will find their place in the coming days.',
    series:
      'Your home server is still sorting. These series will find their place in the coming days.',
  },
  away: 'Your home server doesn’t answer, and it alone can make this list.',
  older: {
    movie: 'The older ones are under their years.',
    series: 'The older ones are under their years.',
  },
  filters: 'Filters',
  filtersOn: (which) => `Filters: ${which}`,
  clear: 'Clear the filters',
  rating: 'Rating',
  ratingFrom: (least) => `${String(least)} and more`,
  available: 'Available in',
  any: 'All',
  genre: 'Genre',
  allGenres: 'All genres',
  availableIn: { ar: 'Available in Arabic', fr: 'Available in French' },
  availableShort: { ar: 'In Arabic', fr: 'In French' },
  nothing: (entry) => `Nothing in ${entry} with these filters.`,
};

const FR: Words = {
  top: 'Top 500',
  years: 'Toutes les années',
  best: { movie: 'Les mieux notés', series: 'Les mieux notées' },
  before: (year) => `Avant ${year}`,
  undated: 'Année inconnue',
  places: {
    all: 'Toutes les langues',
    turkish: 'Turc',
    asian: 'Asie',
    indian: 'Inde',
    spanish: 'Espagnol',
    'ar/gulf': 'Golfe (khaliji)',
    'ar/levant': 'Syrie et Liban',
  },
  unfolds: (countries) => `OK\u202f: ${countries}`,
  levant: 'Syrie, Liban',
  opens: 'OK ouvre ses années',
  rank: (place) => `N° ${place}`,
  sorting: 'tri en cours',
  sorts: {
    movie:
      'Le serveur de la maison trie encore. Ces films trouveront leur place dans les prochains jours.',
    series:
      'Le serveur de la maison trie encore. Ces séries trouveront leur place dans les prochains jours.',
  },
  away: 'Le serveur de la maison ne répond pas, et lui seul peut faire cette liste.',
  older: {
    movie: 'Les plus anciens sont rangés par année.',
    series: 'Les plus anciennes sont rangées par année.',
  },
  filters: 'Filtres',
  filtersOn: (which) => `Filtres\u202f: ${which}`,
  clear: 'Effacer les filtres',
  rating: 'Note',
  ratingFrom: (least) => `${String(least)} et plus`,
  available: 'Disponible en',
  any: 'Toutes',
  genre: 'Genre',
  allGenres: 'Tous les genres',
  availableIn: { ar: 'Disponible en arabe', fr: 'Disponible en français' },
  availableShort: { ar: 'En arabe', fr: 'En français' },
  nothing: (entry) => `Rien dans ${entry} avec ces filtres.`,
};

/** The filters that are on. */
export interface FilterWords {
  /** On the rail: the first of them, and how many more, "Comedy +1". */
  readonly short: string;
  /** On the wall: "Comedy, 7 and more, available in Arabic". */
  readonly whole: string;
}

/** As it stands after another word: "Comedy, available in Arabic". */
const inside = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

/** What one reads or hears takes the place of "available in" there. */
export const isByLanguage = (place: OriginPlace): boolean => place === 'sub' || place === 'dub-ar';

/** One of them rules the place. */
export const isFiltered = (
  { genres, ratingMin, availableIn }: OriginFilters,
  place: OriginPlace,
): boolean =>
  genres.length > 0 || ratingMin !== null || (availableIn !== null && !isByLanguage(place));

export interface OriginNames {
  /** The words of the interface's language of now. */
  readonly say: () => Words;
  /** A place as the list of languages has it: a country without its language. */
  readonly place: (place: OriginPlace, t: Translator['t']) => string;
  /** "Arabic · Egypt": over the rows of its rail, and on the wall. */
  readonly whole: (place: OriginPlace, t: Translator['t']) => string;
  /** An entry among the rows of its place: "All years", "2010–2019". */
  readonly row: (entry: OriginEntry, t: Translator['t']) => string;
  /** The entry by itself, without what says "all": "Arabic", "Arabic · Egypt · 1990–1999", "Top 500". */
  readonly entry: (entry: OriginEntry, t: Translator['t']) => string;
  /** What the wall says of the countries of Arabic that OK shows. */
  readonly unfolds: (countries: readonly OriginPlace[], t: Translator['t']) => string;
  /** The filters that rule a place; null: none is on there. */
  readonly filters: (
    filters: OriginFilters,
    place: OriginPlace,
    t: Translator['t'],
  ) => FilterWords | null;
  /** The name of the row that opens them: "Filters", "Comedy +1"; said whole when it isn't on the rail. */
  readonly filtersRow: (on: FilterWords | null, inRail: boolean) => string;
}

export function createOriginNames(
  { translator }: Pick<I18n, 'translator'>,
  kind: BrowseKind,
): OriginNames {
  const say = (): Words => (translator.get().locale === 'fr' ? FR : EN);
  const place: OriginNames['place'] = (of, t) => {
    switch (of) {
      case 'ar':
      case 'fr':
      case 'en':
      case 'other':
      case 'sub':
      case 'unsaid':
        return t(`live.salon.group.${of}`);
      case 'dub-ar':
        return t(kind === 'movie' ? 'browse.smart.movies.dub.ar' : 'browse.smart.series.dub.ar');
      case 'ar/egypt':
        return t('live.salon.country.eg');
      case 'ar/tunisia':
        return t('live.salon.country.tn');
      default:
        return say().places[of];
    }
  };
  const whole: OriginNames['whole'] = (of, t) =>
    isCountry(of) ? `${place('ar', t)} · ${place(of, t)}` : place(of, t);
  const row: OriginNames['row'] = ({ place: of, row: what, opens }, t) => {
    const words = say();
    switch (what.by) {
      case 'all':
        return words.years;
      case 'best':
        return of === 'all' ? words.top : words.best[kind];
      case 'years':
        return what.from === what.to
          ? String(what.from)
          : `${String(what.from)}–${String(what.to)}`;
      case 'before':
        return words.before(String(what.year));
      case 'undated':
        return words.undated;
      case 'theme':
        return shortName(opens.category)(t);
    }
  };
  return {
    say,
    place,
    whole,
    row,
    entry(of, t) {
      if (of.row.by === 'all') return whole(of.place, t);
      return of.place === 'all' ? row(of, t) : `${whole(of.place, t)} · ${row(of, t)}`;
    },
    unfolds(countries, t) {
      const words = say();
      const short = (of: OriginPlace): string => {
        if (of === 'ar/gulf') return t('live.salon.country.gulf');
        return of === 'ar/levant' ? words.levant : place(of, t);
      };
      return words.unfolds(countries.map(short).join(', '));
    },
    filters({ genres, ratingMin, availableIn }, of, t) {
      const words = say();
      const on = genres.map((genre) => themeName(t, kind, genre));
      if (ratingMin !== null) on.push(words.ratingFrom(ratingMin));
      const language = isByLanguage(of) ? null : availableIn;
      if (language !== null) on.push(words.availableIn[language]);
      const [first, ...others] = on;
      if (first === undefined) return null;
      const more = others.length === 0 ? '' : ` +${String(others.length)}`;
      const isAlone = more === '' && language !== null;
      return {
        short: isAlone ? words.availableShort[language] : first + more,
        whole: [first, ...others.map(inside)].join(', '),
      };
    },
    filtersRow(on, inRail) {
      const words = say();
      if (on === null) return words.filters;
      return inRail ? on.short : words.filtersOn(inside(on.whole));
    },
  };
}
