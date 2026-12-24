// What a smart category asks about a title, as numbers beside the matcher's rows (US-64;
// core/app/smart/DESIGN.md §3): 5 bytes a title. The items have the rating and the year too, but in
// compressed blocks that a question about a whole catalogue would all have to open; the languages and
// the genres stand nowhere else. Each list is a gzip member of the file, under its name (index-file.ts).
import {
  GENRE_IDS,
  genresOf,
  LANG_TAGS,
  ratingTenths,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import type { PackedRows } from '@salon/core/search';

/**
 * One number a title in each list, in the order of the matcher's rows: newest first in a kind.
 *
 * The orders of `LANG_TAGS` and of `GENRE_IDS` are the layout of the file: changing one takes a new
 * format (index-format.test.ts holds them, F7).
 */
export interface TitleFacts {
  /** Tenths; 0: none to believe (`ratingTenths`). */
  readonly ratings: Uint8Array;
  /** Years since 1899; 0: not known. */
  readonly years: Uint8Array;
  /** A bit each, in the order of `LANG_TAGS`. */
  readonly languages: Uint8Array;
  /** A bit each, in the order of `GENRE_IDS`. */
  readonly genres: Uint16Array;
}

/** The names that every file has. One added later is "not known" in a file without it. */
export const FACT_LISTS = [
  'ratings',
  'years',
  'languages',
  'genres',
] as const satisfies readonly (keyof TitleFacts)[];

/** The same of one title, while an index is built. */
export type TitleFact = Readonly<Record<keyof TitleFacts, number>>;

/** `readYear` (core/sources/xtream) gives 1900 to 2100: one byte has room to 2154. */
const YEAR_BEFORE = 1899;
export const yearByte = (year: number | undefined): number =>
  year === undefined ? 0 : Math.min(255, Math.max(1, year - YEAR_BEFORE));

/** One bit for each of `all` that is in `some`. */
export const bitsOf = <T>(all: readonly T[], some: readonly T[]): number =>
  all.reduce((bits, one, at) => (some.includes(one) ? bits | (1 << at) : bits), 0);

/** A panel writes a few words there. A million commas would be a list of a million, made in one call. */
const MOST_GENRE_LETTERS = 500;

/** `langTags`: the title's, as a hit of the search has them (lang-tags.ts). */
export const factOf = (
  { year, rating, genre }: ItemSummary,
  langTags: readonly LangTag[],
): TitleFact => ({
  ratings: ratingTenths(rating),
  years: yearByte(year),
  languages: bitsOf(LANG_TAGS, langTags),
  genres: bitsOf(GENRE_IDS, genresOf(genre?.slice(0, MOST_GENRE_LETTERS))),
});

/**
 * How many titles of a kind say something of themselves: what the build's log tells of a provider's
 * lists, which no tool may read (OD-08). Numbers only, never a title, a genre's words or a category.
 */
export type FactCounts = Record<
  | 'titles'
  | 'rating'
  /** Of those: above 9.5, so that no filter finds them (`ratingTenths`). */
  | 'ratingNotBelieved'
  /** And of 7 and more, and 8 and more, as the presets ask. */
  | 'rating7'
  | 'rating8'
  | 'year'
  /** With one of `GENRE_IDS`; then with words that name none of them. */
  | 'genre'
  | 'genreUnknown',
  number
>;

export const noFactCounts = (): FactCounts => ({
  titles: 0,
  rating: 0,
  ratingNotBelieved: 0,
  rating7: 0,
  rating8: 0,
  year: 0,
  genre: 0,
  genreUnknown: 0,
});

/** Adds a title, with the fact made of it. */
export function countFact(counts: FactCounts, item: ItemSummary, fact: TitleFact): void {
  const isRated = item.rating !== undefined;
  const hasGenre = fact.genres !== 0;
  const says: Readonly<Record<keyof FactCounts, boolean>> = {
    titles: true,
    rating: isRated,
    ratingNotBelieved: isRated && fact.ratings === 0,
    rating7: fact.ratings >= 70,
    rating8: fact.ratings >= 80,
    year: fact.years !== 0,
    genre: hasGenre,
    genreUnknown: item.genre !== undefined && !hasGenre,
  };
  for (const name of Object.keys(says) as (keyof FactCounts)[]) {
    if (says[name]) counts[name] += 1;
  }
}

/** `facts` in the order the titles were added, as `positions` counts them. */
export function packFacts(
  facts: readonly TitleFact[],
  positions: PackedRows['positions'],
): TitleFacts {
  const inRows = (list: keyof TitleFacts) => (_: unknown, row: number) =>
    facts[positions[row] as number]?.[list] ?? 0;
  const { length } = positions;
  return {
    ratings: Uint8Array.from({ length }, inRows('ratings')),
    years: Uint8Array.from({ length }, inRows('years')),
    languages: Uint8Array.from({ length }, inRows('languages')),
    genres: Uint16Array.from({ length }, inRows('genres')),
  };
}
