// What a library's choices show of an account's lists (ADR-0019 §2, ADR-0020 §4.3; US-49 AC1,
// US-63): one rule for the lists of several accounts and for the finder, so that a copy of a hidden
// category is no source either (CORE-20). Read without `visibleCategories`: two accounts on one
// server share these choices, and the service remembers only the last list it was given.
import {
  isCategoryVisible,
  matchOverrides,
  type CatalogueKind,
  type Category,
  type ItemSummary,
} from '../../domain/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { adultCategoryRule } from '../library/snapshot.ts';

const adultRule = adultCategoryRule();
const judged = new WeakMap<Category, boolean>();

/**
 * The default adult rule until the household's keyword list exists (US-49): the root's own. Each
 * category is looked at once: a rail of 22 accounts asks for 1,800, several times over.
 */
export function isAdult(category: Category): boolean {
  let answer = judged.get(category);
  if (answer === undefined) {
    answer = adultRule(category);
    judged.set(category, answer);
  }
  return answer;
}

/** Which of an account's `categories` its library's choices show. */
export function categoriesShown(
  { selection, showAdult, overrides }: ContentLanguageState,
  kind: CatalogueKind,
  categories: readonly Category[],
): (category: Category) => boolean {
  const matched = matchOverrides(categories, overrides[kind]);
  return (category) =>
    isCategoryVisible(
      { adult: isAdult(category), langTags: category.langTags },
      selection,
      matched.get(category.id)?.visibility,
      showAdult,
    );
}

/**
 * A category's items as its library's lists show them (US-49 AC1): in an adult category each is
 * marked adult; elsewhere the ones the panel marks adult hide with the adult categories.
 */
export function itemsShown(
  { showAdult }: ContentLanguageState,
  category: Category,
  items: readonly ItemSummary[],
): readonly ItemSummary[] {
  if (isAdult(category)) {
    return items.map((item) => (item.adult === true ? item : { ...item, adult: true }));
  }
  return showAdult ? items : items.filter((item) => item.adult !== true);
}
