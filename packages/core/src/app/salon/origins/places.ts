// The places of the rail of films and series by language and by year, and the rows of each, as data and
// pure rules (US-74; ADR-0024 §1.2, §2; 05 §4.7.1): their order, their IDs, and what an index is asked.
import {
  ARAB_REGIONS,
  DEFAULT_SALON_CHOICES,
  GENRES_OF,
  THEME_IDS,
  TITLE_ORIGINS,
  type ArabRegion,
  type FilmYear,
  type SmartKind,
  type SmartWhere,
  type ThemeId,
  type TitleOrigin,
  type TrackLang,
} from '../../../domain/index.ts';
import type { ShelvesRequest } from '../../../ports/index.ts';
import type { OriginEntryId, OriginFilters, OriginPlace, OriginRow } from './types.ts';

/** The genres of the filter, always these and in this order. */
export const ORIGIN_GENRES: readonly ThemeId[] = [
  ...(['action', 'comedy', 'drama', 'crime'] as const),
  ...(['horror', 'science-fiction', 'kids', 'documentary'] as const),
];

export const NO_FILTERS: OriginFilters = { genres: [], ratingMin: null, availableIn: null };

/** What only lists' names say, in the order of the rail. A kind has no list of the others'. */
export const LIST_THEMES: readonly ThemeId[] = [
  ...(['ramadan', 'platform', 'saga', 'uhd', 'music', 'sport', 'shows'] as const),
];

/** A row a year from this one on, a row a decade before it, and one for what is before the last of them. */
const FIRST_YEAR = 2020;
const FIRST_DECADE = 1950;

const PLACES: readonly OriginPlace[] = [
  'all',
  ...TITLE_ORIGINS,
  ...ARAB_REGIONS.map((region) => `ar/${region}` as const),
  ...(['sub', 'dub-ar'] as const),
];

/** Those that a question of their own answers: what one can read or hear, wherever it was made. */
export const isByLanguage = (place: OriginPlace): place is 'sub' | 'dub-ar' =>
  place === 'sub' || place === 'dub-ar';

/** Every place in the order of Left's list. */
export function placesInOrder(languages: readonly TrackLang[]): readonly OriginPlace[] {
  // Each language once, whatever the setting says.
  const own = [...new Set([...languages, ...DEFAULT_SALON_CHOICES.languages])];
  return [
    'all',
    ...own.flatMap((one): readonly OriginPlace[] =>
      one === 'ar' ? [one, ...ARAB_REGIONS.map((region) => `ar/${region}` as const)] : [one],
    ),
    ...(['turkish', 'asian', 'indian', 'spanish', 'other', 'sub', 'dub-ar', 'unsaid'] as const),
  ];
}

/** What is known to be in a place: there or not, never how many. */
export interface PlaceHeld {
  readonly years: ReadonlySet<FilmYear>;
  readonly undated: boolean;
  readonly scored: boolean;
}

const yearsRow = (from: FilmYear, to: FilmYear = from): OriginRow => ({ by: 'years', from, to });

/** Whether it has a title in the row. Undefined: only lists' names say. */
export function hasInRow(
  { years, undated, scored }: PlaceHeld,
  row: OriginRow,
): boolean | undefined {
  if (row.by === 'all') return true;
  if (row.by === 'best') return scored;
  if (row.by === 'undated') return undated;
  if (row.by === 'theme') return undefined;
  const [from, to] = row.by === 'years' ? [row.from, row.to] : [0, row.year - 1];
  return [...years].some((year) => from <= year && year <= to);
}

/** Its rows that have a title, from All years to Year not known. */
export function rowsOf(
  place: OriginPlace,
  held: PlaceHeld,
  thisYear: FilmYear,
): readonly OriginRow[] {
  const single = Array.from({ length: Math.max(0, thisYear - FIRST_YEAR + 1) }, (_, n) =>
    yearsRow(thisYear - n),
  );
  const decades = Array.from({ length: (FIRST_YEAR - FIRST_DECADE) / 10 }, (_, n) =>
    yearsRow(FIRST_YEAR - 10 * (n + 1), FIRST_YEAR - 10 * n - 1),
  );
  const rows: readonly OriginRow[] = [
    { by: 'all' },
    // Of all languages it is the Top 500, which stands elsewhere.
    ...(place === 'all' ? [] : [{ by: 'best' } as const]),
    ...[...single, ...decades],
    { by: 'before', year: FIRST_DECADE },
    { by: 'undated' },
  ];
  return rows.filter((row) => hasInRow(held, row));
}

// --- IDs -----------------------------------------------------------------------------------------

function keyOfRow(row: OriginRow): string {
  if (row.by === 'years')
    return row.from === row.to ? String(row.from) : `${String(row.from)}-${String(row.to)}`;
  if (row.by === 'before') return `before-${String(row.year)}`;
  return row.by === 'theme' ? row.theme : row.by;
}

export const idOf = (kind: SmartKind, place: OriginPlace, row: OriginRow): OriginEntryId =>
  `${kind}/from/${place}/${keyOfRow(row)}`;

export const isSameRow = (a: OriginRow, b: OriginRow): boolean => keyOfRow(a) === keyOfRow(b);

function rowOf(key: string): OriginRow | undefined {
  if (key === 'all' || key === 'best' || key === 'undated') return { by: key };
  const [, before, from, to = from] = /^(?:before-(\d{4})|(\d{4})(?:-(\d{4}))?)$/.exec(key) ?? [];
  if (before !== undefined) return { by: 'before', year: Number(before) };
  if (from !== undefined) return yearsRow(Number(from), Number(to));
  const theme = THEME_IDS.find((one) => one === key);
  return theme && { by: 'theme', theme };
}

/** A row, wherever it stands. */
export interface OriginAt {
  readonly place: OriginPlace;
  readonly row: OriginRow;
}

/** What an ID from the focus memory names; undefined: another rail's, or none that we have. */
export function atOf(kind: SmartKind, id: string): OriginAt | undefined {
  const start = `${kind}/from/`;
  const end = id.lastIndexOf('/');
  if (!id.startsWith(start)) return undefined;
  const place = PLACES.find((one) => one === id.slice(start.length, end));
  const row = rowOf(id.slice(end + 1));
  return place === undefined || row === undefined ? undefined : { place, row };
}

// --- Questions -----------------------------------------------------------------------------------

export type RailWhere = ShelvesRequest['where'];

/** The filters as an index is asked them. A place by language stands in the place of "available in". */
export function whereOfFilters(
  kind: SmartKind,
  { genres, ratingMin, availableIn }: OriginFilters,
  place: OriginPlace,
): RailWhere {
  const asked = genres.flatMap((theme) => GENRES_OF[kind][theme] ?? []);
  const languages = isByLanguage(place)
    ? ([place] as const)
    : availableIn === 'ar'
      ? (['ar', 'dub-ar'] as const)
      : availableIn === 'fr' && (['fr'] as const);
  return {
    ...(ratingMin === null ? {} : { ratingMin }),
    ...(languages === false ? {} : { languages }),
    ...(asked.length === 0 ? {} : { genres: [...new Set(asked)] }),
  };
}

/** The filters that an entry opens with: what its rail was asked, in the same words. */
export const filtersIn = ({ ratingMin, languages, genres }: SmartWhere): RailWhere => ({
  ...(ratingMin === undefined ? {} : { ratingMin }),
  ...(languages === undefined ? {} : { languages }),
  ...(genres === undefined ? {} : { genres }),
});

/** What opens the entry: the same question as its number of a shelf is the total of. */
export function whereOfRow(
  kind: SmartKind,
  { place, row }: OriginAt,
  filters: OriginFilters,
): SmartWhere {
  const [origin, region] = place.split('/') as [TitleOrigin, ArabRegion | undefined];
  const isMadeIn = place !== 'all' && !isByLanguage(place);
  return {
    ...whereOfFilters(kind, filters, place),
    ...(isMadeIn ? { origins: [origin] } : {}),
    ...(region === undefined ? {} : { regions: [region] }),
    ...(row.by === 'years' ? { yearFrom: row.from, yearTo: row.to } : {}),
    ...(row.by === 'before' ? { yearTo: row.year - 1 } : {}),
    ...(row.by === 'undated' ? { undated: true } : {}),
  };
}

export const isSameFilters = (a: OriginFilters, b: OriginFilters): boolean =>
  a.ratingMin === b.ratingMin &&
  a.availableIn === b.availableIn &&
  [...a.genres].sort().join() === [...b.genres].sort().join();

export const hasFilter = (filters: OriginFilters): boolean => !isSameFilters(filters, NO_FILTERS);
