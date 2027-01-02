// What an index file holds (CMP-03a; ADR-0011 §1, §7), format 2. `<indexId>.rows` is:
//   1. one line of JSON, the header: read alone, it answers `GET /index/<id>`;
//   2. the matcher's prepared rows (US-38), as numbers: what a search reads, loaded without making
//      a single row, which is why an index takes 20 MB and not 125 (DESIGN.md §7);
//   3. the facts of the titles, as numbers in the order of those rows (US-64; facts.ts): what a smart
//      category asks. Format 1 is the same file without them;
//   4. the items, 500 to a block: only the blocks of the titles found are opened.
// 2 to 4 are gzip members, their sizes in the header: `tail -n +2 <file> | zcat` reads them all.
//
// No credential is in it: the source drops an image address that holds one, and build.ts leaves out
// a title that does. No host either: `hostHider`.
import {
  CONTENT_LANGUAGE_RULES,
  GENRE_RULES,
  splitSourceKey,
  THEME_RULES,
  TITLE_RULES,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type SourceKey,
} from '@salon/core/domain';
import { SOURCE_HOST } from '@salon/core/search';
import type { IndexFile, RuleVersions } from './types.ts';

/**
 * Raise it when the layout changes, or the way a name is cut into words: a file of another format is
 * removed, and built again.
 */
export const FILE_FORMAT = 2;
/**
 * The one before, of which there are files on the server: it has the same words and the same layout,
 * and no facts. So it goes on answering the search and the pages until the next build, which its
 * rules make due at once (rules.ts), and only a smart category finds no index there (`/titles`).
 *
 * That is true of these two formats, and of no other pair: when FILE_FORMAT goes up because the words
 * or the layout changed, this one goes (F7).
 */
export const FORMAT_WITHOUT_FACTS = 1;
/**
 * Today's rules, written in each file. One made by others still answers, with its titles as they
 * were, and counts as out of date when a device asks for a build (rules.ts).
 */
export const RULES: RuleVersions = {
  titles: TITLE_RULES.dataVersion,
  languages: CONTENT_LANGUAGE_RULES.dataVersion,
  genres: GENRE_RULES.dataVersion,
  themes: THEME_RULES.dataVersion,
};
/**
 * Lists beside the facts, in the same order, for the film database (CMP-06). None is one of
 * `FACT_LISTS`, which every file must have, and which an open index keeps in memory.
 *
 * `NUMBERS`: a title's number in TMDB as the provider gives it, four bytes; 0: none. In a file without
 * the list, one made before, nobody knows them until the account's next build.
 */
export const NUMBERS = 'tmdbIds';
/** Which facts of a title are TMDB's, one byte (fill-file.ts). There when some are. */
export const FILLED = 'tmdbFilled';
/**
 * Two more, of two bytes, once fill-file.ts has gone over the file (CMP-08; ADR-0024 §6.1). `ORIGINS`:
 * where a title was made (title-origins.ts); a file that has it says so of all its titles. `SCORES`:
 * the weighted rating, in hundredths (tmdb/score.ts); 0: none.
 */
export const ORIGINS = 'origins';
export const SCORES = 'scores';
/**
 * And two of four bytes, from the same step (UI-23; title-film.ts). No open index keeps them: they are
 * read when asked for. `FILMS`: TMDB's number of the film or the series that the title was found as, where
 * `NUMBERS` has the provider's, which may be wrong; 0: nobody is sure. `IDS`: `idHash` of the provider's
 * ID, to find one title without reading them all.
 */
export const FILMS = 'films';
export const IDS = 'ids';
/** Also a device's page of a category (`CMP-05`): one or two blocks where its titles stand together. */
export const ITEMS_PER_BLOCK = 500;

export interface FileHeader extends IndexFile {
  readonly format: typeof FILE_FORMAT | typeof FORMAT_WITHOUT_FACTS;
  /** In the provider's order, kind by kind, with their language tags (ADR-0019 §1). */
  readonly categories: readonly (Category & { readonly items: number })[];
  /** The sizes in bytes of what follows, in its order (index-file.ts). */
  readonly matcher: readonly number[];
  /**
   * The lists of facts by name, in the file's order: all of `FACT_LISTS`, then the film database's
   * (`NUMBERS`, `FILLED`, `ORIGINS`, `SCORES`, `FILMS`, `IDS`). One with another name is a later
   * build's, and is passed over. Absent from format 1.
   */
  readonly facts?: Readonly<Record<string, number>>;
  readonly items: readonly number[];
}

/** One item as a JSON array: a line of a block. Its place in the file is the matcher's position. */
export type ItemRow = readonly [
  kind: CatalogueKind,
  id: string,
  name: string,
  /** null: the same as the name. */
  title: string | null,
  categoryIds: readonly string[],
  year: number | null,
  rating: number | null,
  addedAt: number | null,
  image: string | null,
  adult: boolean | null,
  container: string | null,
  num: number | null,
  epgChannelId: string | null,
  archiveDays: number | null,
];

export function rowOf(kind: CatalogueKind, item: ItemSummary): ItemRow {
  return [
    kind,
    item.id,
    item.name,
    item.title === item.name ? null : item.title,
    item.categoryIds,
    item.year ?? null,
    item.rating ?? null,
    item.addedAt ?? null,
    item.image ?? null,
    item.adult ?? null,
    item.container ?? null,
    item.num ?? null,
    item.epgChannelId ?? null,
    item.archiveDays ?? null,
  ];
}

export function itemOf(row: ItemRow): ItemSummary {
  const [kind, id, name, title, categoryIds, year, rating, addedAt, image, ...rest] = row;
  const [adult, container, num, epgChannelId, archiveDays] = rest;
  return {
    kind,
    id,
    name,
    title: title ?? name,
    categoryIds,
    ...(year === null ? {} : { year }),
    ...(rating === null ? {} : { rating }),
    ...(addedAt === null ? {} : { addedAt }),
    ...(image === null ? {} : { image }),
    ...(adult === null ? {} : { adult }),
    ...(container === null ? {} : { container }),
    ...(num === null ? {} : { num }),
    ...(epgChannelId === null ? {} : { epgChannelId }),
    ...(archiveDays === null ? {} : { archiveDays }),
  };
}

/**
 * Many panels serve their logos and posters themselves, so their items hold the account's host. The
 * function given puts `SOURCE_HOST` in its place, wherever it stands in a text: alone, after a name
 * (`img.`), or inside another address, where it is percent-encoded, once or more
 * (`r?url=http%3A%2F%2F…`). A device that didn't put its own host back would show no picture and ask
 * nobody: names under `.invalid` never resolve (RFC 2606).
 */
export function hostHider(sourceKey: SourceKey): (text: string) => string {
  const host = splitSourceKey(sourceKey)?.host;
  if (host === undefined) throw new RangeError('hostHider: not a source key');
  const literal = host.replace(/[.[\]]/g, '\\$&');
  // Not the end of a longer name. The `F` of `%2F` and of `%252F` is a separator's, not a name's.
  const before = '(?<=^|[^a-z0-9-]|%(?:25)*[0-9a-f]{2})';
  const whole = new RegExp(`${before}${literal}(?![a-z0-9-]|\\.[a-z0-9])`, 'gi');
  return (text) => text.replace(whole, SOURCE_HOST);
}

/** The item as a file may hold it. The matcher's words are made from this one, not from the given. */
export function withoutHost(item: ItemSummary, hide: (text: string) => string): ItemSummary {
  const { name, title, image, epgChannelId } = item;
  return {
    ...item,
    name: hide(name),
    title: hide(title),
    ...(image === undefined ? {} : { image: hide(image) }),
    ...(epgChannelId === undefined ? {} : { epgChannelId: hide(epgChannelId) }),
  };
}
