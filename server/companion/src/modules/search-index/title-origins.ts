// Where a title was made, as the numbers of an index file (CMP-08; US-74; ADR-0024 §6.1; DESIGN.md §5):
// two bytes a title, a bit for each group, then one for each place inside Arabic. fill-file.ts writes
// them: what the film database says, else what the names of the title's lists do. An open file that
// doesn't have them yet gets the second here, for the rail of films and series.
import {
  ARAB_PLACES,
  LANG_TAGS,
  ORIGIN_GROUPS,
  originAmong,
  originOfList,
  type ArabRegion,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type LangTag,
  type ListOrigin,
  type Origin,
  type TitleOrigin,
} from '@salon/core/domain';
import type { PackedRows } from '@salon/core/search';
import { bitsOf, someOf, type TitleFacts } from './facts.ts';
import { MOST_NAME_LETTERS } from './list-facts.ts';

/** 0: nobody says it. The two orders are the file's layout (title-origins.test.ts). */
export const originBits = ({ groups, places }: Origin): number =>
  bitsOf(ORIGIN_GROUPS, groups) | (bitsOf(ARAB_PLACES, places) << ORIGIN_GROUPS.length);

/** All the groups. */
const GROUPS = (1 << ORIGIN_GROUPS.length) - 1;

/** Is a title of these bits in one of `origins`, and in one of `regions`? Absent: whatever it is. */
export function originFilter(
  origins: readonly TitleOrigin[] | undefined,
  regions: readonly ArabRegion[] | undefined,
): (bits: number) => boolean {
  const groups = origins === undefined ? GROUPS : bitsOf<TitleOrigin>(ORIGIN_GROUPS, origins);
  const isUnsaidToo = origins === undefined || origins.includes('unsaid');
  const places =
    regions === undefined ? 0 : bitsOf<string>(ARAB_PLACES, regions) << ORIGIN_GROUPS.length;
  return (bits) =>
    ((bits & groups) !== 0 || (isUnsaidToo && (bits & GROUPS) === 0)) &&
    (regions === undefined || (bits & places) !== 0);
}

/** Two numbers a title, in the order of the matcher's rows: what the rail of films and series asks. */
export interface RailFacts {
  /** Has the film database been through? Else both are of the lists' names: no title has a score. */
  readonly isSorted: boolean;
  /** `originBits`. */
  readonly origins: Uint16Array;
  /** Hundredths; 0: none. */
  readonly scores: Uint16Array;
}

/**
 * Gives what the names of a title's lists say among these categories (`originAmong`). Each name is
 * read once, when a title of its list comes, as in `listFactsAmong`. `tags`: the title's own too.
 */
export function listOriginsAmong(
  categories: readonly Pick<Category, 'kind' | 'id' | 'name'>[],
): (
  kind: CatalogueKind,
  item: Pick<ItemSummary, 'categoryIds'>,
  tags: readonly LangTag[],
) => ListOrigin {
  const keyOf = (kind: CatalogueKind, id: string): string => `${kind}:${id}`;
  const names = new Map(categories.map(({ kind, id, name }) => [keyOf(kind, id), name]));
  const read = new Map<string, ListOrigin>();
  const originIn = (kind: CatalogueKind, id: string): ListOrigin | undefined => {
    const key = keyOf(kind, id);
    const name = names.get(key);
    let origin = read.get(key);
    if (origin === undefined && name !== undefined) {
      origin = originOfList(name.slice(0, MOST_NAME_LETTERS), kind);
      read.set(key, origin);
    }
    return origin;
  };
  return (kind, { categoryIds }, tags) =>
    originAmong(
      categoryIds.flatMap((id) => originIn(kind, id) ?? []),
      tags,
    );
}

/**
 * The same of a file without the two lists, one that a build has just made: what fill-file.ts writes for
 * a title that the film database doesn't know. One answer for all the titles that are in the same lists
 * and have the same languages: there are a few thousand such, and 100,000 titles.
 */
export function railByNames(
  categories: readonly Pick<Category, 'kind' | 'id' | 'name'>[],
  { places, placeOf, ranges }: Pick<PackedRows, 'places' | 'placeOf' | 'ranges'>,
  { languages }: Pick<TitleFacts, 'languages'>,
): RailFacts {
  const origins = new Uint16Array(placeOf.length);
  const originOf = listOriginsAmong(categories);
  const known = new Map<number, number>();
  for (const kind of ['movie', 'series'] as const) {
    const [from, to] = ranges[kind];
    for (let row = from; row < to; row += 1) {
      const at = placeOf[row] as number;
      const tags = languages[row] as number;
      const key = at * 256 + tags;
      let bits = known.get(key);
      if (bits === undefined) {
        const { categoryIds } = places[at] as PackedRows['places'][number];
        bits = originBits(originOf(kind, { categoryIds }, someOf(LANG_TAGS, tags)));
        known.set(key, bits);
      }
      origins[row] = bits;
    }
  }
  return { isSorted: false, origins, scores: new Uint16Array(placeOf.length) };
}
