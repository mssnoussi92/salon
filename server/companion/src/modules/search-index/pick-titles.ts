// The titles of one index that meet a filter (US-64; core/app/smart/DESIGN.md
// §5), pure: one pass over a kind's rows, numbers only. Nothing is sorted: the matcher's rows stand
// newest first already, and that is the one order a smart category has.
import { GENRE_IDS, LANG_TAGS, type SmartWhere } from '@salon/core/domain';
import type { TitlesRequest } from '@salon/core/ports';
import type { PackedRows } from '@salon/core/search';
import { bitsOf, yearByte, type TitleFacts } from './facts.ts';

/** A smart category's filter: all that this route answers yet. */
export interface FilterRequest extends TitlesRequest {
  readonly where: SmartWhere;
}

export interface PickedTitles {
  /** Of the page, as `OpenIndex.itemsAt` takes them. */
  readonly positions: readonly number[];
  /** Of all the pages. */
  readonly total: number;
}

/** A condition that isn't there lets every title through, one with no rating or no year too. */
function limitsOf({ ratingMin, yearFrom, yearTo, languages, genres }: SmartWhere) {
  return {
    rating: (ratingMin ?? 0) * 10,
    from: yearFrom === undefined ? 0 : yearByte(yearFrom),
    to: yearTo === undefined ? 255 : yearByte(yearTo),
    needsYear: yearFrom !== undefined || yearTo !== undefined,
    languages: languages === undefined ? null : bitsOf(LANG_TAGS, languages),
    genres: genres === undefined ? null : bitsOf(GENRE_IDS, genres),
  };
}

/** `shown`: 1 for each place whose rows may be found, by the search's own rule (`shownPlaces`). */
export function pickTitles(
  { ranges, placeOf, positions }: Pick<PackedRows, 'ranges' | 'placeOf' | 'positions'>,
  facts: TitleFacts,
  shown: Uint8Array,
  { kind, where, offset, limit }: Pick<FilterRequest, 'kind' | 'where' | 'offset' | 'limit'>,
): PickedTitles {
  const { rating, from, to, needsYear, languages, genres } = limitsOf(where);
  const page: number[] = [];
  let total = 0;
  const [first, end] = ranges[kind];
  for (let row = first; row < end; row += 1) {
    if (shown[placeOf[row] as number] === 0) continue;
    if ((facts.ratings[row] as number) < rating) continue;
    const year = facts.years[row] as number;
    if (year < from || year > to || (needsYear && year === 0)) continue;
    if (languages !== null && ((facts.languages[row] as number) & languages) === 0) continue;
    if (genres !== null && ((facts.genres[row] as number) & genres) === 0) continue;
    if (total >= offset && page.length < limit) page.push(positions[row] as number);
    total += 1;
  }
  return { positions: page, total };
}
