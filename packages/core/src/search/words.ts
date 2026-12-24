// The words a search compares (US-38; PRD US-38 AC1, AC5–AC8, US-29 AC5; ADR-0019 §7): those of a
// row, made once, and those of a query. Both go through the domain's normaliser and its title rules;
// search keeps no copy of either.
//
// A row has two parts. Its title is the name without its tags, and gives the rank: `FR: Brivo HD`
// starts with "brivo". The words beside it are the rest of the raw name, and the year: with the
// title they complete a match, alone they reach only the last rank. So "fr" gives "Frostgate", then
// "Un frère", and only then the tens of thousands of films tagged FR.
//
// A tag typed with the title of a film or a series is not required (AC1), and changes no rank:
// "larkhollow 4k" finds every copy of Larkhollow, the ones in 4K first, then the longer titles. For a
// channel it is required: `HD` and `FR` tell two copies of one channel apart, and the screens show them.
import type { CatalogueKind, ItemSummary } from '../domain/index.ts';
import { areTags, cleanTitle, foldWords } from '../domain/index.ts';

/**
 * What the matcher needs of an item, made once: when the companion builds an index, whose file keeps
 * the rows packed (`packRows`), or when a device reads a cached category.
 */
export interface SearchRow extends Pick<ItemSummary, 'addedAt' | 'adult' | 'categoryIds'> {
  readonly kind: CatalogueKind;
  /** The normalised words of the title, in order, a space between two. */
  readonly titleWords: string;
  /** The other words of the raw name, its tags most of all, and the year of a film or a series. */
  readonly otherWords: string;
}

/**
 * The words of `raw` that `clean`, the same name without its tags, no longer has: each word of
 * `clean` takes off one, the first. Counted, never looked up in a list: that takes minutes for a name
 * of a million letters, and a provider can send one.
 */
function wordsTakenOff(raw: readonly string[], clean: readonly string[]): string[] {
  // The words both begin with go first: in most names that is the whole title, and nothing is counted.
  let same = 0;
  while (same < clean.length && raw[same] === clean[same]) same += 1;
  const rest = raw.slice(same);
  if (same === clean.length) return rest;
  const counts = new Map<string, number>();
  for (const word of clean.slice(same)) counts.set(word, (counts.get(word) ?? 0) + 1);
  return rest.filter((word) => {
    const count = counts.get(word) ?? 0;
    if (count > 0) counts.set(word, count - 1);
    return count === 0;
  });
}

/**
 * The row of an item of a catalogue list.
 *
 *   searchRowOf('movie', item)  // `FR - Le Phare (2019) 4K`: titleWords 'le phare', otherWords 'fr 2019 4k'
 *   searchRowOf('live', item)   // `FR: Brivo Tena HD`: titleWords 'brivo tena', otherWords 'fr hd'
 */
export function searchRowOf(kind: CatalogueKind, item: ItemSummary): SearchRow {
  const { name, title, year, addedAt, adult, categoryIds } = item;
  const titleWords = foldWords(kind === 'live' ? cleanTitle(title).title : title);
  const all = foldWords(name);
  if (year !== undefined && !all.includes(String(year))) all.push(String(year));
  return {
    kind,
    titleWords: titleWords.join(' '),
    otherWords: wordsTakenOff(all, titleWords).join(' '),
    categoryIds,
    ...(addedAt === undefined ? {} : { addedAt }),
    ...(adult === undefined ? {} : { adult }),
  };
}

/** The words of a text made by {@link searchRowOf}. */
export function wordsOf(text: string): string[] {
  return text === '' ? [] : text.split(' ');
}

/** A word of a query, normalised. */
export interface QueryWord {
  readonly text: string;
  /** A tag typed with other words: an item is found without it too. */
  readonly isOptional: boolean;
}

/** The words a query asks for among the items of `kind`; none for a query without a word. */
export function queryWords(query: string, kind: CatalogueKind): QueryWord[] {
  const words = foldWords(query);
  const tags = kind === 'live' ? [] : areTags(words);
  // Nothing but tags: "fr 4k" asks for the films that have both.
  const onlyTags = !tags.includes(false);
  return words.map((text, at) => ({ text, isOptional: !onlyTags && tags[at] === true }));
}
