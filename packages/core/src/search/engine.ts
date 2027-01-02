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
import { wordListOf, type WordList } from './word-list.ts';
import { queryWords, wordsOf, type QueryWord, type SearchRow } from './words.ts';

/** A row found. */
export interface SearchMatch {
  /** Its position among the rows given. */
  readonly at: number;
  /**
   * How well it answers, the smaller the better, 0 the best. First by the ranks of US-38 AC4: the
   * exact title, a title that starts with what was typed, words of it, a near match. Then, within one
   * of them, by how many of the tags typed the row lacks (AC1). Ties go to the most recently added.
   *
   * It comes from the row and the query alone, never from the rows around it: the matches of several
   * catalogues can be put in one order by it, wherever each was searched (CORE-16). Only for one kind
   * and one query: from one rank of AC4 to the next it grows by the number of words typed, so 3 is a
   * near match for one word, and the start of a title for three.
   */
  readonly rank: number;
}

/** For each kind asked for, the rows found, best first. */
export type SearchMatches = Readonly<Partial<Record<CatalogueKind, readonly SearchMatch[]>>>;

/**
 * Answers a search. Another way to look (a prefix map, ADR-0011 §4) is another function of this
 * type, made from the same rows.
 */
export type SearchEngine = (request: SearchRequest) => SearchMatches;

/** The ranks of AC4, best first; `none` when a row is not found. */
const RANK = {
  /** The whole title was typed. */
  exact: 0,
  /** The title starts with what was typed. */
  starts: 1,
  /** Each word typed starts a word of the title. */
  words: 2,
  /** A typing mistake, or nothing of the title typed. Never a tag typed that the row lacks. */
  near: 3,
  none: 4,
} as const;

/** What rows have in common as far as `isItemVisible` (core/app/languages) goes. */
type Place = Pick<SearchRow, 'kind' | 'adult' | 'categoryIds'>;

/**
 * The rows by kind, newest first. A row's cells run from the end of the row before it. Strings,
 * numbers and typed arrays only: the companion keeps them in a file (CMP-03a) and searches them again
 * without the rows.
 */
export interface PackedRows {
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

/** The same, its words as a search reads them. */
export interface SearchableRows extends Omit<PackedRows, 'words'> {
  readonly words: WordList;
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

/** The slow half of {@link createSearchEngine}, done once. The rows may be let go afterwards. */
export function packRows(rows: readonly SearchRow[]): PackedRows {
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
 * that is not excluded is enough, and a row with no category is never excluded. The smart categories
 * of the companion ask it too (US-64), so that a hidden category hides the same titles everywhere.
 */
export function shownPlaces(
  places: PackedRows['places'],
  { excludeCategoryIds, includeAdultItems }: Omit<SearchRequest, 'q' | 'kinds' | 'limitPerKind'>,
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
interface AskedWord extends QueryWord {
  readonly closeness: Uint8Array;
}

/**
 * Where a row stands, the smaller the better, which is the `rank` of its match: by its rank of AC4,
 * then by how many of the tags typed it lacks. A lacking tag never changes the rank (AC1). Fewer tags
 * than words can be lacking, so the places of two ranks don't meet.
 */
function standing(rank: number, lacking: number, query: readonly AskedWord[]): number {
  return rank * query.length + lacking;
}

/**
 * Where a row stands. A typed word that only the row's other words answer is set aside: "larkhollow
 * 2019" is the exact title of a Larkhollow of 2019. So is a tag typed that the row doesn't have.
 *
 * With `tagsAside`, a word that starts a title word is set aside too when it isn't the title's next
 * word, if it is a tag typed or is exactly one of the other words.
 */
function standingAs(
  packed: SearchableRows,
  row: number,
  query: readonly AskedWord[],
  tagsAside: boolean,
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
  let lacking = 0;
  for (const { closeness, isOptional } of query) {
    const inTitle = closest(closeness, cells, start, titleEnd);
    const here = next < titleEnd ? (closeness[cells[next] as number] as number) : CLOSENESS.none;
    const mayGoAside = inTitle === CLOSENESS.none || (tagsAside && here !== CLOSENESS.same);
    const beside = mayGoAside ? closest(closeness, cells, titleEnd, rowEnd) : CLOSENESS.none;
    if (mayGoAside && isOptional) {
      // 1080p is no typing mistake for 1080i.
      if (beside < CLOSENESS.starts) lacking += 1;
      continue;
    }
    if (inTitle === CLOSENESS.none && beside === CLOSENESS.none) {
      return standing(RANK.none, 0, query);
    }
    if (inTitle === CLOSENESS.none || beside === CLOSENESS.same) {
      isNear = isNear || beside === CLOSENESS.near;
      continue;
    }
    isNear = isNear || inTitle === CLOSENESS.near;
    // Only the last word typed may be the start of a word.
    inOrder = inOrder && isWhole && here >= CLOSENESS.starts;
    isWhole = here === CLOSENESS.same;
    next += 1;
  }
  let rank: number = RANK.words;
  if (next === start) {
    // "2019 4k" asks for the films of 2019 in 4K, not for all those of 2019.
    rank = lacking > 0 ? RANK.none : RANK.near;
  } else if (isNear) {
    rank = RANK.near;
  } else if (inOrder) {
    rank = isWhole && next === titleEnd ? RANK.exact : RANK.starts;
  }
  return standing(rank, rank === RANK.none ? 0 : lacking, query);
}

/**
 * The better of the two ways to read a query. In "frostgate fr", "fr" starts a word of the title
 * `Frostgate`, and is a tag: the title is exact, whether the copy is tagged FR or EN.
 */
function standingOf(packed: SearchableRows, row: number, query: readonly AskedWord[]): number {
  const first = standingAs(packed, row, query, false);
  // The second way never finds a row the first doesn't, and only makes up for a word out of place.
  if (first < standing(RANK.words, 0, query) || first === standing(RANK.none, 0, query)) {
    return first;
  }
  return Math.min(first, standingAs(packed, row, query, true));
}

/** The best rows of a kind, at most `limit`. */
function bestRows(
  packed: SearchableRows,
  kind: CatalogueKind,
  query: readonly AskedWord[],
  shown: Uint8Array,
  limit: number,
): SearchMatch[] {
  // One list for each place a row found can stand at, the best first.
  const lists = Array.from({ length: standing(RANK.none, 0, query) }, (): number[] => []);
  const [from, to] = packed.ranges[kind];
  const { cells, rowEnds, placeOf } = packed;
  // Most rows have nothing like the longest of the words that they must have: one look at each is
  // enough, which is half the work of a search.
  const required = query.filter(({ isOptional }) => !isOptional);
  const rarest = required.sort((a, b) => b.text.length - a.text.length)[0]?.closeness;
  let end = from === 0 ? 0 : (rowEnds[from - 1] as number);
  for (let row = from; row < to; row += 1) {
    let cell = end;
    end = rowEnds[row] as number;
    if (shown[placeOf[row] as number] === 0) continue;
    if (rarest !== undefined) {
      while (cell < end && rarest[cells[cell] as number] === CLOSENESS.none) cell += 1;
      if (cell === end) continue;
    }
    const found = lists[standingOf(packed, row, query)];
    if (found !== undefined && found.length < limit) found.push(packed.positions[row] as number);
  }
  // Plain loops: with `flatMap` and `map` the whole search took a seventh longer.
  const best: SearchMatch[] = [];
  for (let rank = 0; rank < lists.length; rank += 1) {
    for (const at of lists[rank] as number[]) {
      if (best.length < limit) best.push({ at, rank });
    }
  }
  return best;
}

/** The quick half: searches rows packed now, or by an earlier run with the same word rules. */
export function searchEngineOf(packed: SearchableRows): SearchEngine {
  const { bareAt } = packed;
  const { letters, ends } = packed.words;

  const closenessTo = (text: string): Uint8Array => {
    const typed = typedWordOf(text);
    const closeness = new Uint8Array(ends.length);
    let from = 0;
    // A plain loop: `Uint8Array.from` with a function takes ten times as long.
    for (let at = 0; at < ends.length; at += 1) {
      const to = ends[at] as number;
      closeness[at] = closenessOf(letters, from, to, bareAt[at] as number, typed);
      from = to;
    }
    return closeness;
  };

  return (request) => {
    const shown = shownPlaces(packed.places, request);
    const known = new Map<string, Uint8Array>();
    const matches: Partial<Record<CatalogueKind, readonly SearchMatch[]>> = {};
    for (const kind of request.kinds) {
      const query = queryWords(request.q, kind).map(({ text, isOptional }): AskedWord => {
        const closeness = known.get(text) ?? closenessTo(text);
        known.set(text, closeness);
        return { text, closeness, isOptional };
      });
      matches[kind] =
        query.length === 0 ? [] : bestRows(packed, kind, query, shown, request.limitPerKind);
    }
    return matches;
  };
}

/**
 * Prepares rows for searching. The rows may be let go afterwards: a match gives a position among
 * them, for the caller to turn into the item it keeps, in memory or on disk.
 *
 *   const search = createSearchEngine(items.map((item) => searchRowOf('movie', item)));
 *   search({ q: 'harr pot', kinds: ['movie'], … }).movie?.map(({ at }) => items[at]);
 */
export function createSearchEngine(rows: readonly SearchRow[]): SearchEngine {
  const packed = packRows(rows);
  return searchEngineOf({ ...packed, words: wordListOf(packed.words) });
}
