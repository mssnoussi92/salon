// What a smart category asks about a title, as numbers beside the matcher's rows (US-64's DESIGN pull
// request; core/app/smart/DESIGN.md §3): 5 bytes a title. The items have the rating and the year too,
// but in compressed blocks that a question about a whole catalogue would all have to open; the
// languages and the genres stand nowhere else.
//
// Not in the file yet: DESIGN.md §12's PR 1 writes these four lists, each a gzip member named in the
// header, with the file's format 2.
import {
  cleanTitle,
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
 * format (PR 1's test F7 holds them).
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

/** The same of one title, while an index is built. */
export type TitleFact = Readonly<Record<keyof TitleFacts, number>>;

/** `ItemSummary.genre`, before the contract has it (DESIGN.md §11): as the provider's list writes it. */
export type ListedTitle = ItemSummary & { readonly genre?: string };

/** `readYear` (core/sources/xtream) gives 1900 to 2100: one byte has room to 2154. */
const YEAR_BEFORE = 1899;
export const yearByte = (year: number | undefined): number =>
  year === undefined ? 0 : Math.min(255, Math.max(1, year - YEAR_BEFORE));

/** One bit for each of `all` that is in `some`. */
export const bitsOf = <T>(all: readonly T[], some: readonly T[]): number =>
  all.reduce((bits, one, at) => (some.includes(one) ? bits | (1 << at) : bits), 0);

/** The languages are a hit's (search.ts): its categories' tags, and those its name says. */
export function factOf(
  item: ListedTitle,
  tagsOf: (categoryId: string) => readonly LangTag[],
): TitleFact {
  const { name, title, year, rating, genre, categoryIds } = item;
  const own = name === title ? [] : cleanTitle(name, year).langTags;
  return {
    ratings: ratingTenths(rating),
    years: yearByte(year),
    languages: bitsOf(LANG_TAGS, [...own, ...categoryIds.flatMap(tagsOf)]),
    genres: bitsOf(GENRE_IDS, genresOf(genre)),
  };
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
