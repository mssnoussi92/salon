// One page of a category (CMP-05; ADR-0011 §7; DESIGN.md §12): the titles from `offset` on, in the
// provider's order, as `ItemSummary`. A category that the index doesn't have has no titles.
// Each title has this category first in its `categoryIds`, as in the provider's own list of it
// (`readCategoryIds`, core/sources/xtream/lists.ts): the device takes a title's language, and the
// films that Previous and Next walk, from the first. The file has the title's own order.
import type { CatalogueKind, ItemSummary, Result } from '@salon/core/domain';
import type { CategoryItemsPage } from '@salon/core/ports';
import type { TitlesIndex } from './index-file.ts';
import type { ReadProblem } from './types.ts';

export async function pageIn(
  { positionsIn, itemsAt }: Pick<TitlesIndex, 'positionsIn' | 'itemsAt'>,
  kind: CatalogueKind,
  categoryId: string,
  { offset, limit }: { readonly offset: number; readonly limit: number },
): Promise<Result<CategoryItemsPage, ReadProblem>> {
  const positions = positionsIn(kind, categoryId);
  const found = await itemsAt([...positions.subarray(offset, offset + limit)]);
  if (!found.ok) return found;
  const items = found.value.map((item): ItemSummary => {
    const others = item.categoryIds.filter((id) => id !== categoryId);
    return { ...item, categoryIds: [categoryId, ...others] };
  });
  return { ok: true, value: { items, total: positions.length } };
}
