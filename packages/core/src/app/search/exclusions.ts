// What a household doesn't want to see, as a search request says it (CORE-16; DESIGN.md §7; US-37
// AC6; ADR-0011 §2; ADR-0019 §2), pure. The rule itself is the lists' own (`LibraryChoices`): it is
// asked, never written again here.
import { CATALOGUE_KINDS, type CatalogueKind, type Category } from '../../domain/index.ts';
import type { SearchRequest } from '../../ports/index.ts';

/** An account's category lists; a kind that couldn't be read is absent. */
export type CategoryLists = Readonly<Partial<Record<CatalogueKind, readonly Category[]>>>;

/**
 * The kinds to ask an account for, and their categories to leave out. A kind whose list couldn't be
 * read is not asked for: nobody could say what to leave out, adult categories first.
 */
export function exclusionsOf(
  lists: CategoryLists,
  isVisible: (kind: CatalogueKind, category: Category) => boolean,
): Pick<SearchRequest, 'kinds' | 'excludeCategoryIds'> {
  const kinds: CatalogueKind[] = [];
  const excludeCategoryIds: Partial<Record<CatalogueKind, readonly string[]>> = {};
  for (const kind of CATALOGUE_KINDS) {
    const list = lists[kind];
    if (list === undefined) continue;
    kinds.push(kind);
    const hidden = list.filter((category) => !isVisible(kind, category)).map(({ id }) => id);
    if (hidden.length > 0) excludeCategoryIds[kind] = hidden;
  }
  return { kinds, excludeCategoryIds };
}
