// One page of a category (CMP-05; ADR-0011 §7; DESIGN.md §12): the titles from `offset` on, in the
// provider's order, as `ItemSummary`. A category that the index doesn't have has no titles.
import type { CatalogueKind, Result } from '@salon/core/domain';
import type { CategoryItemsPage } from '@salon/core/ports';
import type { OpenIndex } from './index-file.ts';
import type { FileProblem } from './types.ts';

export async function pageIn(
  { positionsIn, itemsAt }: Pick<OpenIndex, 'positionsIn' | 'itemsAt'>,
  kind: CatalogueKind,
  categoryId: string,
  { offset, limit }: { readonly offset: number; readonly limit: number },
): Promise<Result<CategoryItemsPage, FileProblem>> {
  const positions = positionsIn(kind, categoryId);
  const items = await itemsAt([...positions.subarray(offset, offset + limit)]);
  return items.ok ? { ok: true, value: { items: items.value, total: positions.length } } : items;
}
