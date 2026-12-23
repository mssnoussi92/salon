// The words a search compares (US-38; PRD US-38 AC1, AC5–AC8; ADR-0019 §7): those of a row, made
// once, and those of a query. Both go through the domain's normaliser and its title rules; search
// keeps no copy of either.
//
// A film or a series is searched by its clean title and its year. Its raw name is not searched:
// `FR`, `4K` or `MULTI` stand in tens of thousands of names, and typing "fr" would bring them all
// before "Un frère". AC1 says matching ignores those tags, so they leave the query too:
// "larkhollow 4k" finds every copy of Larkhollow.
//
// A channel is searched by all of its raw name, which is what the screens show: `HD` and `FR` tell
// two copies of one channel apart. Its rank is by the name without them, so `FR: Brivo HD` starts
// with "brivo".
import type { CatalogueKind, ItemSummary } from '../domain/index.ts';
import { cleanTitle, foldWords } from '../domain/index.ts';

/**
 * What the matcher needs of an item, made once: at build time in the companion, which keeps it in
 * its rows file (plain JSON), or when a device reads a cached category.
 */
export interface SearchRow extends Pick<ItemSummary, 'addedAt' | 'adult' | 'categoryIds'> {
  readonly kind: CatalogueKind;
  /** The normalised words of the title, in order, a space between two. */
  readonly titleWords: string;
  /**
   * Words beside the title that may complete a match, never better than the last rank alone: the
   * year of a film or a series, the tags in a channel's name.
   */
  readonly otherWords: string;
}

/** The words of `raw` that `clean`, the same name without its tags, no longer has. */
function wordsTakenOff(raw: readonly string[], clean: readonly string[]): string[] {
  const left = raw.slice();
  for (const word of clean) {
    const at = left.indexOf(word);
    if (at >= 0) left.splice(at, 1);
  }
  return left;
}

/**
 * The row of an item of a catalogue list.
 *
 *   searchRowOf('movie', item)  // `FR - Le Phare (2019) 4K`: titleWords 'le phare', otherWords '2019'
 *   searchRowOf('live', item)   // `FR: Brivo Tena HD`: titleWords 'brivo tena', otherWords 'fr hd'
 */
export function searchRowOf(kind: CatalogueKind, item: ItemSummary): SearchRow {
  const { title, year, addedAt, adult, categoryIds } = item;
  const shown = foldWords(title);
  const named = kind === 'live' ? foldWords(cleanTitle(title).title) : shown;
  const others = kind === 'live' ? wordsTakenOff(shown, named) : year === undefined ? [] : [year];
  return {
    kind,
    titleWords: named.join(' '),
    otherWords: others.join(' '),
    categoryIds,
    ...(addedAt === undefined ? {} : { addedAt }),
    ...(adult === undefined ? {} : { adult }),
  };
}

/** The words of a text made by {@link searchRowOf}. */
export function wordsOf(text: string): string[] {
  return text === '' ? [] : text.split(' ');
}

/** The words a query asks for among the items of `kind`; none for a query without a word. */
export function queryWords(query: string, kind: CatalogueKind): string[] {
  if (kind === 'live') return foldWords(query);
  const { title, year } = cleanTitle(query);
  return foldWords(year === undefined ? title : `${title} ${year}`);
}
