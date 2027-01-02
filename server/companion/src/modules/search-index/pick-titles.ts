// The titles of one index that a smart category (US-64; core/app/smart/DESIGN.md §5), one of Salon's own
// categories (US-72; ADR-0024 §6) or an entry of the rail of films and series (US-74; §6.1) asks for,
// pure: one pass over a kind's rows, numbers only. The matcher's rows stand newest first already; the
// best ones first are put in their places by counting, and nothing else is ever sorted.
import { GENRE_IDS, LANG_TAGS, type GenreId, type SmartWhere } from '@salon/core/domain';
import type { TitlesRequest } from '@salon/core/ports';
import { shownPlaces, type PackedRows } from '@salon/core/search';
import { bitsOf, YEAR_BEFORE, yearByte, type TitleFacts } from './facts.ts';
import { originFilter, type RailFacts } from './title-origins.ts';

export interface PickedTitles {
  /** Of the page, as `TitlesIndex.itemsAt` takes them. */
  readonly positions: readonly number[];
  /** Of all the pages. */
  readonly total: number;
  /** For `countGenres`: how many of them all have each genre. */
  readonly genres?: Readonly<Partial<Record<GenreId, number>>>;
  /** For an `order`: of each of `positions`. */
  readonly scores?: readonly number[];
}

/** What is known of the titles, in the order of the matcher's rows. */
export interface KnownFacts {
  readonly facts: TitleFacts;
  /** Made when it is asked for: a smart category has no use for it. */
  readonly rail: () => RailFacts;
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

/** undefined: a file of format 1. */
export function knownOf({
  facts,
  rail,
}: {
  readonly facts: TitleFacts | undefined;
  readonly rail: () => RailFacts | undefined;
}): KnownFacts | undefined {
  return facts && { facts, rail: rail as () => RailFacts };
}

type Shown = Pick<TitlesRequest, 'kind' | 'excludeCategoryIds' | 'includeAdultItems'>;

/** One of `DOOR` for each place. What the household sees is the search's own rule (`shownPlaces`). */
export function doorsOf(
  places: PackedRows['places'],
  request: Shown & Pick<TitlesRequest, 'alsoIn' | 'alsoMarkedAdult'>,
): Uint8Array {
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
export function filterOf(
  { facts, rail }: KnownFacts,
  where: SmartWhere | null,
  isUnsaid = false,
): (row: number) => boolean {
  if (where === null) return () => false;
  const { ratingMin, yearFrom, yearTo, undated = false } = where;
  const rating = (ratingMin ?? 0) * 10;
  const from = yearFrom === undefined ? 0 : yearByte(yearFrom);
  const to = yearTo === undefined ? 255 : yearByte(yearTo);
  const needsYear = yearFrom !== undefined || yearTo !== undefined;
  const languages = where.languages === undefined ? null : bitsOf(LANG_TAGS, where.languages);
  const genres = where.genres === undefined ? null : bitsOf(GENRE_IDS, where.genres);
  const isByOrigin = where.origins !== undefined || where.regions !== undefined;
  const origins = isByOrigin ? rail().origins : null;
  const isMadeThere = originFilter(where.origins, where.regions);
  return (row) => {
    if ((facts.ratings[row] as number) < rating) return false;
    const year = facts.years[row] as number;
    if (year < from || year > to || (needsYear && year === 0)) return false;
    if (undated && year !== 0) return false;
    if (origins !== null && !isMadeThere(origins[row] as number)) return false;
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

/**
 * The same rows with the largest score first, and the newest added first of those that have the same one.
 * By counting: how many have each score says where the first of them goes.
 */
function bestFirst(rows: readonly number[], scores: Uint8Array | Uint16Array): Uint32Array {
  const scoreOf = (row: number): number => scores[row] as number;
  let most = 0;
  for (const row of rows) most = Math.max(most, scoreOf(row));
  /** At each score, the place of its next row. */
  const next = new Uint32Array(most + 1);
  for (const row of rows) (next[scoreOf(row)] as number) += 1;
  let place = 0;
  for (let score = most; score >= 0; score -= 1) {
    const count = next[score] as number;
    next[score] = place;
    place += count;
  }
  const best = new Uint32Array(rows.length);
  for (const row of rows) {
    const score = scoreOf(row);
    best[next[score] as number] = row;
    (next[score] as number) += 1;
  }
  return best;
}

export function pickTitles(
  {
    ranges,
    places,
    placeOf,
    positions,
  }: Pick<PackedRows, 'ranges' | 'places' | 'placeOf' | 'positions'>,
  known: KnownFacts,
  request: TitlesRequest,
  /** One condition more on `where`: a title with the person that it names. */
  isWith: (row: number) => boolean = () => true,
): PickedTitles {
  const { kind, where, unsaid = false, countGenres = false, order, offset, limit } = request;
  const doors = doorsOf(places, request);
  const meetsFilter = filterOf(known, where, unsaid);
  const genres = countGenres ? genreCounter(known.facts) : undefined;
  // `null`: as they stand, the newest added first.
  const scores =
    order === 'top' ? known.rail().scores : order === 'year' ? known.facts.years : null;
  const saidOf = (score: number): number =>
    order === 'year' && score > 0 ? score + YEAR_BEFORE : score;
  const page: number[] = [];
  /** With an order alone: else they are in their places as they come. */
  const scored: number[] = [];
  let total = 0;
  const [first, end] = ranges[kind];
  for (let row = first; row < end; row += 1) {
    const door = doors[placeOf[row] as number];
    if (door === DOOR.closed) continue;
    if (door === DOOR.filter && !(meetsFilter(row) && isWith(row))) continue;
    if (scores === null) {
      if (total >= offset && page.length < limit) page.push(row);
      // Without a score a title has no place among the best; without a year it is the last.
    } else if (order === 'top' && scores[row] === 0) continue;
    else scored.push(row);
    total += 1;
    genres?.add(row);
  }
  if (scores !== null) page.push(...bestFirst(scored, scores).subarray(offset, offset + limit));
  return {
    positions: page.map((row) => positions[row] as number),
    total,
    ...(genres && { genres: genres.counts() }),
    ...(scores && { scores: page.map((row) => saidOf(scores[row] as number)) }),
  };
}
