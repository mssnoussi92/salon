// The categories a filter leaves out, in one account (US-64; DESIGN.md §2), pure. The filter has
// names, because an ID means something in one account only. A name is compared as grouped lists
// compare categories (`categoryKeyOf`, ADR-0020 §2.1): `FR | Concerts` leaves out `French Concerts` of
// another account too, and an account added later is covered.
import type { Category } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { categoryKeyOf } from '../matching/category-key.ts';
import { MATCHING_RULES } from '../matching/rules.ts';
import type { MatchingRules } from '../matching/types.ts';

/** The IDs to add to the hidden ones of a request, in the order of `categories`: all of one kind. */
export function categoriesLeftOut(
  categories: readonly Category[],
  leaveOut: readonly string[] = [],
  rules: MatchingRules = MATCHING_RULES,
): readonly string[] {
  if (leaveOut.length === 0) return [];
  const names = new Set(leaveOut);
  const isNamed = (category: Category): boolean => {
    if (names.has(category.name)) return true;
    const key = categoryKeyOf(category, rules);
    // A name with no word of its own groups with nothing: only the very same name leaves it out.
    return (
      key !== null &&
      leaveOut.some((name) => {
        const { tags } = classifyCategory(name, category.kind, rules.language);
        return categoryKeyOf({ ...category, name, langTags: tags }, rules) === key;
      })
    );
  };
  return categories.filter(isNamed).map(({ id }) => id);
}
