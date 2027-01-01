// Where a title was made, as the numbers of an index file (CMP-08; US-74; ADR-0024 §6.1; DESIGN.md §5):
// two bytes a title, a bit for each group, then one for each place inside Arabic. fill-file.ts writes
// them: what the film database says, else what the names of the title's lists do.
import {
  ARAB_PLACES,
  ORIGIN_GROUPS,
  originAmong,
  originOfList,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type LangTag,
  type ListOrigin,
  type Origin,
} from '@salon/core/domain';
import { bitsOf } from './facts.ts';
import { MOST_NAME_LETTERS } from './list-facts.ts';

/** 0: nobody says it. The two orders are the file's layout (title-origins.test.ts). */
export const originBits = ({ groups, places }: Origin): number =>
  bitsOf(ORIGIN_GROUPS, groups) | (bitsOf(ARAB_PLACES, places) << ORIGIN_GROUPS.length);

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
) => Origin {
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
