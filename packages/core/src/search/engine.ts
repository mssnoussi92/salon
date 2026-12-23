// The one matcher of the companion's index and of the device's fallback search (US-38; PRD US-38
// AC1–AC9; ADR-0011 §3, §4; 03 §4.4): a linear scan over rows prepared once.
//
// Prepared, a row is a few numbers: the places of its words in one list of the catalogue's distinct
// words, of its categories in a list of the distinct ones, and of the row itself among those given.
// A search compares each word of the query with each distinct word once, then reads the rows' numbers
// and never a string. The rows stand newest first, so the first ones found in a rank are the ones to
// give (AC4: "ties go to the most recently added") and nothing is sorted while someone waits.
import { withoutArticle, type CatalogueKind } from '../domain/index.ts';
import type { SearchRequest } from '../ports/index.ts';
import { CLOSENESS, closenessOf, typedWordOf } from './closeness.ts';
import { queryWords, wordsOf, type QueryWord, type SearchRow } from './words.ts';

/** For each kind asked for, the rows found, best first: their positions among the rows given. */
export type SearchMatches = Readonly<Partial<Record<CatalogueKind, readonly number[]>>>;

/**
 * Answers a search. Another way to look (a prefix map, ADR-0011 §4) is another function of this
 * type, made from the same rows.
 */
export type SearchEngine = (request: SearchRequest) => SearchMatches;

/** Where a row found stands (AC4), best first; `none` when it is not found. */
const RANK = {
  /** The whole title was typed. */
  exact: 0,
  /** The title starts with what was typed. */
  starts: 1,
  /** Each word typed starts a word of the title. */
  words: 2,
  /** A typing mistake, a tag typed that the row doesn't have, or nothing of the title typed. */
  near: 3,
  none: 4,
} as const;

/** What rows have in common as far as `isItemVisible` (core/app/languages) goes. */
type Place = Pick<SearchRow, 'kind' | 'adult' | 'categoryIds'>;

/** The rows by kind, newest first. A row's cells run from the end of the row before it. */
interface PackedRows {
  /** Each distinct word once. */
  readonly words: readonly string[];
  /** Where each word starts without its article ال; 0 when it has none. */
  readonly bareAt: Uint8Array;
  /** A word of a row, as its place in `words`: the title's first, then the others. */
  readonly cells: Uint32Array;
  readonly titleEnds: Uint32Array;
  readonly rowEnds: Uint32Array;
  /** Each distinct place once, and each row's. */
  readonly places: readonly Place[];
  readonly placeOf: Uint32Array;
  /** Each row's position among the rows given. */
  readonly positions: Uint32Array;
  /** The first row of a kind, and the one after its last. */
  readonly ranges: Readonly<Record<CatalogueKind, readonly [from: number, to: number]>>;
}

/** Gives each distinct value a number, in the order they come. */
function numbered<T>(keyOf: (value: T) => string) {
  const numbers = new Map<string, number>();
  const list: T[] = [];
  return {
    list,
    numberOf(value: T): number {
      const key = keyOf(value);
      let number = numbers.get(key);
      if (number === undefined) {
        number = list.push(value) - 1;
        numbers.set(key, number);
      }
      return number;
    },
  };
}

function packRows(rows: readonly SearchRow[]): PackedRows {
  // A row with no date goes last; two of one date stay in the order given, the provider's.
  const addedAt = rows.map((row) => row.addedAt ?? 0);
  const newestFirst = (a: number, b: number): number =>
    (addedAt[b] as number) - (addedAt[a] as number) || a - b;
  let positions: number[] = [];
  const rangeOf = (kind: CatalogueKind): readonly [number, number] => {
    const own: number[] = [];
    rows.forEach((row, position) => {
      if (row.kind === kind) own.push(position);
    });
    const from = positions.length;
    positions = positions.concat(own.sort(newestFirst));
    return [from, positions.length];
  };
  const ranges = { live: rangeOf('live'), movie: rangeOf('movie'), series: rangeOf('series') };

  const words = numbered<string>((word) => word);
  const places = numbered<Place>(({ kind, adult, categoryIds }) =>
    JSON.stringify([kind, adult, ...categoryIds]),
  );
  const cells: number[] = [];
  const titleEnds = new Uint32Array(rows.length);
  const rowEnds = new Uint32Array(rows.length);
  const placeOf = new Uint32Array(rows.length);
  positions.forEach((position, row) => {
    const {
      kind,
      adult = false,
      categoryIds,
      titleWords,
      otherWords,
    } = rows[position] as SearchRow;
    for (const word of wordsOf(titleWords)) cells.push(words.numberOf(word));
    titleEnds[row] = cells.length;
    for (const word of wordsOf(otherWords)) cells.push(words.numberOf(word));
    rowEnds[row] = cells.length;
    placeOf[row] = places.numberOf({ kind, adult, categoryIds });
  });

  return {
    words: words.list,
    bareAt: Uint8Array.from(
      words.list,
      (word) => word.length - (withoutArticle(word) ?? word).length,
    ),
    cells: Uint32Array.from(cells),
    titleEnds,
    rowEnds,
    places: places.list,
    placeOf,
    positions: Uint32Array.from(positions),
    ranges,
  };
}

/**
 * 1 for each place whose rows may be found, by the rule of the lists (`isItemVisible`): one category
 * that is not excluded is enough, and a row with no category is never excluded.
 */
function shownPlaces(
  places: readonly Place[],
  { excludeCategoryIds, includeAdultItems }: SearchRequest,
): Uint8Array {
  const excluded: Record<CatalogueKind, ReadonlySet<string>> = {
    live: new Set(excludeCategoryIds.live),
    movie: new Set(excludeCategoryIds.movie),
    series: new Set(excludeCategoryIds.series),
  };
  return Uint8Array.from(places, ({ kind, adult, categoryIds }) => {
    if (adult === true && !includeAdultItems) return 0;
    return categoryIds.length === 0 || categoryIds.some((id) => !excluded[kind].has(id)) ? 1 : 0;
  });
}

/** The closest of the words in cells `from` to `to` to one typed word. */
function closest(closeness: Uint8Array, cells: Uint32Array, from: number, to: number): number {
  let best: number = CLOSENESS.none;
  for (let cell = from; cell < to; cell += 1) {
    best = Math.max(best, closeness[cells[cell] as number] as number);
  }
  return best;
}

/** A word of the query, with how close every distinct word is to it. */
interface AskedWord extends Pick<QueryWord, 'isOptional'> {
  readonly closeness: Uint8Array;
}

/**
 * The rank of a row. A typed word that only the row's other words answer is set aside: "larkhollow
 * 2019" is the exact title of a Larkhollow of 2019. With `besideFirst`, so is one that is exactly one
 * of them, even when a title word answers too.
 */
function rankAs(
  packed: PackedRows,
  row: number,
  query: readonly AskedWord[],
  besideFirst: boolean,
): number {
  const { cells } = packed;
  const start = row === 0 ? 0 : (packed.rowEnds[row - 1] as number);
  const titleEnd = packed.titleEnds[row] as number;
  const rowEnd = packed.rowEnds[row] as number;
  /** The title word that comes next if the title was typed from its start. */
  let next = start;
  let inOrder = true;
  let isWhole = true;
  let isNear = false;
  let lacksOne = false;
  for (const { closeness, isOptional } of query) {
    const inTitle = closest(closeness, cells, start, titleEnd);
    const beside =
      besideFirst || inTitle === CLOSENESS.none
        ? closest(closeness, cells, titleEnd, rowEnd)
        : CLOSENESS.none;
    if (inTitle === CLOSENESS.none || beside === CLOSENESS.same) {
      if (beside === CLOSENESS.none) {
        if (!isOptional) return RANK.none;
        lacksOne = true;
      }
      isNear = isNear || beside === CLOSENESS.near;
      continue;
    }
    isNear = isNear || inTitle === CLOSENESS.near;
    const here = next < titleEnd ? (closeness[cells[next] as number] as number) : CLOSENESS.none;
    // Only the last word typed may be the start of a word.
    inOrder = inOrder && isWhole && here >= CLOSENESS.starts;
    isWhole = here === CLOSENESS.same;
    next += 1;
  }
  // "2019 4k" asks for the films of 2019 in 4K, not for all those of 2019.
  if (next === start) return lacksOne ? RANK.none : RANK.near;
  if (isNear || lacksOne) return RANK.near;
  if (!inOrder) return RANK.words;
  return isWhole && next === titleEnd ? RANK.exact : RANK.starts;
}

/**
 * The better rank of the two ways to read a query: in "fr frostgate", "fr" starts a word of the title
 * of `FR - Frostgate`, and is its tag.
 */
function rankOf(packed: PackedRows, row: number, query: readonly AskedWord[]): number {
  const rank = rankAs(packed, row, query, false);
  // The second way never finds a row the first doesn't, and only makes up for a word out of place.
  if (rank < RANK.words || rank === RANK.none) return rank;
  return Math.min(rank, rankAs(packed, row, query, true));
}

/** The best rows of a kind, at most `limit`. */
function bestRows(
  packed: PackedRows,
  kind: CatalogueKind,
  query: readonly AskedWord[],
  shown: Uint8Array,
  limit: number,
): number[] {
  const ranks: number[][] = [[], [], [], []];
  const [from, to] = packed.ranges[kind];
  for (let row = from; row < to; row += 1) {
    if (shown[packed.placeOf[row] as number] === 0) continue;
    const found = ranks[rankOf(packed, row, query)];
    if (found !== undefined && found.length < limit) found.push(packed.positions[row] as number);
  }
  return ranks.flat().slice(0, limit);
}

/**
 * Prepares rows for searching. The rows may be let go afterwards: the answers are positions among
 * them, for the caller to turn into the items it keeps, in memory or on disk.
 *
 *   const search = createSearchEngine(items.map((item) => searchRowOf('movie', item)));
 *   search({ q: 'harr pot', kinds: ['movie'], … }).movie?.map((at) => items[at]);
 */
export function createSearchEngine(rows: readonly SearchRow[]): SearchEngine {
  const packed = packRows(rows);
  const { words, bareAt } = packed;

  const closenessTo = (text: string): Uint8Array => {
    const typed = typedWordOf(text);
    const closeness = new Uint8Array(words.length);
    // A plain loop: `Uint8Array.from` with a function takes ten times as long.
    for (let at = 0; at < words.length; at += 1) {
      closeness[at] = closenessOf(words[at] as string, bareAt[at] as number, typed);
    }
    return closeness;
  };

  return (request) => {
    const shown = shownPlaces(packed.places, request);
    const known = new Map<string, Uint8Array>();
    const matches: Partial<Record<CatalogueKind, readonly number[]>> = {};
    for (const kind of request.kinds) {
      const query = queryWords(request.q, kind).map(({ text, isOptional }): AskedWord => {
        const closeness = known.get(text) ?? closenessTo(text);
        known.set(text, closeness);
        return { closeness, isOptional };
      });
      matches[kind] =
        query.length === 0 ? [] : bestRows(packed, kind, query, shown, request.limitPerKind);
    }
    return matches;
  };
}
