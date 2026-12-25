// The titles of one index that a smart category (US-64; core/app/smart/DESIGN.md §5) or one of Salon's
// own categories (US-72; ADR-0024 §6) asks for, pure: one pass over a kind's rows, numbers only. Nothing
// is sorted: the matcher's rows stand newest first already, and that is the one order there is.
import { GENRE_IDS, LANG_TAGS, type GenreId, type SmartWhere } from '@salon/core/domain';
import type { TitlesRequest } from '@salon/core/ports';
import { shownPlaces, type PackedRows } from '@salon/core/search';
import { bitsOf, yearByte, type TitleFacts } from './facts.ts';

export interface PickedTitles {
  /** Of the page, as `OpenIndex.itemsAt` takes them. */
  readonly positions: readonly number[];
  /** Of all the pages. */
  readonly total: number;
  /** For `countGenres`: how many of them all have each genre. */
  readonly genres?: Readonly<Partial<Record<GenreId, number>>>;
}

/**
 * What a request lets of the titles that are in the same categories, and marked adult or not. The first
 * two are what `shownPlaces` gives.
 */
const DOOR = {
  /** None: the household hides them. */
  closed: 0,
  /** Those that meet the filter. */
  filter: 1,
  /**
   * All: one of their categories is asked for by its name (`alsoIn`), and isn't hidden itself; or they
   * are marked adult, and those are asked for (`alsoMarkedAdult`).
   */
  open: 2,
} as const;

/** One of `DOOR` for each place. What the household sees is the search's own rule (`shownPlaces`). */
function doorsOf(places: PackedRows['places'], request: TitlesRequest): Uint8Array {
  const { kind, alsoIn = [], alsoMarkedAdult = false } = request;
  const { excludeCategoryIds, includeAdultItems } = request;
  const doors = shownPlaces(places, {
    excludeCategoryIds: { [kind]: excludeCategoryIds },
    includeAdultItems,
  });
  const asked = new Set(alsoIn);
  // A title that a shown category has too stays, but not through the hidden one.
  for (const id of excludeCategoryIds) asked.delete(id);
  if (asked.size === 0 && !alsoMarkedAdult) return doors;
  places.forEach(({ kind: ofKind, adult, categoryIds }, at) => {
    if (doors[at] === DOOR.closed || ofKind !== kind) return;
    const isMarked = alsoMarkedAdult && adult === true;
    if (isMarked || categoryIds.some((id) => asked.has(id))) doors[at] = DOOR.open;
  });
  return doors;
}

/** A condition that isn't there lets every title through, one with no rating or no year too. */
function filterOf(
  facts: TitleFacts,
  where: SmartWhere | null,
  isUnsaid: boolean,
): (row: number) => boolean {
  if (where === null) return () => false;
  const { ratingMin, yearFrom, yearTo } = where;
  const rating = (ratingMin ?? 0) * 10;
  const from = yearFrom === undefined ? 0 : yearByte(yearFrom);
  const to = yearTo === undefined ? 255 : yearByte(yearTo);
  const needsYear = yearFrom !== undefined || yearTo !== undefined;
  const languages = where.languages === undefined ? null : bitsOf(LANG_TAGS, where.languages);
  const genres = where.genres === undefined ? null : bitsOf(GENRE_IDS, where.genres);
  return (row) => {
    if ((facts.ratings[row] as number) < rating) return false;
    const year = facts.years[row] as number;
    if (year < from || year > to || (needsYear && year === 0)) return false;
    const said = facts.languages[row] as number;
    if ((isUnsaid && said !== 0) || (languages !== null && (said & languages) === 0)) return false;
    return genres === null || ((facts.genres[row] as number) & genres) !== 0;
  };
}

/** Counts each genre of the titles it is given. */
function genreCounter(facts: TitleFacts) {
  const counts = GENRE_IDS.map(() => 0);
  return {
    add(row: number): void {
      const bits = facts.genres[row] as number;
      for (let at = 0; bits >> at > 0; at += 1) {
        if ((bits >> at) & 1) (counts[at] as number) += 1;
      }
    },
    /** A genre that no title has isn't there. */
    counts: (): NonNullable<PickedTitles['genres']> =>
      Object.fromEntries(
        GENRE_IDS.map((id, at) => [id, counts[at] as number] as const).filter(([, n]) => n > 0),
      ),
  };
}

export function pickTitles(
  {
    ranges,
    places,
    placeOf,
    positions,
  }: Pick<PackedRows, 'ranges' | 'places' | 'placeOf' | 'positions'>,
  facts: TitleFacts,
  request: TitlesRequest,
): PickedTitles {
  const { kind, where, unsaid = false, countGenres = false, offset, limit } = request;
  const doors = doorsOf(places, request);
  const meetsFilter = filterOf(facts, where, unsaid);
  const genres = countGenres ? genreCounter(facts) : undefined;
  const page: number[] = [];
  let total = 0;
  const [first, end] = ranges[kind];
  for (let row = first; row < end; row += 1) {
    const door = doors[placeOf[row] as number];
    if (door === DOOR.closed || (door === DOOR.filter && !meetsFilter(row))) continue;
    if (total >= offset && page.length < limit) page.push(positions[row] as number);
    total += 1;
    genres?.add(row);
  }
  return { positions: page, total, ...(genres && { genres: genres.counts() }) };
}
