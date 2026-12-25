// The categories a filter leaves out, in one account (US-64; DESIGN.md §2), pure. The filter has
// names, because an ID means something in one account only. A name is compared as grouped lists
// compare categories (`categoryKeyOf`, ADR-0020 §2.1): `FR | Concerts` leaves out `French Concerts` of
// another account too, and an account added later is covered.
import type { Category } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { categoryKeyOf } from '../matching/category-key.ts';
import { MATCHING_RULES } from '../matching/all-rules.ts';
import type { MatchingRules } from '../matching/types.ts';

/** The IDs to add to the hidden ones of a request, in the order of `categories`: all of one kind. */
export function categoriesLeftOut(
  categories: readonly Category[],
  leaveOut: readonly string[] = [],
  rules: MatchingRules = MATCHING_RULES,
): readonly string[] {
  const [first] = categories;
  if (first === undefined || leaveOut.length === 0) return [];
  const { kind } = first;
  const names = new Set(leaveOut);
  // Reading a name is the long part: each once, whatever the number of categories. A category that
  // its provider marks as adult has a key of its own, and a name leaves out that one too.
  const keys = new Set(
    leaveOut.flatMap((name) => {
      const langTags = classifyCategory(name, kind, rules.language).tags;
      return [false, true].map((adult) => categoryKeyOf({ kind, name, adult, langTags }, rules));
    }),
  );
  // A name with no word of its own groups with nothing: only the very same name leaves it out.
  keys.delete(null);
  return categories
    .filter((category) => names.has(category.name) || keys.has(categoryKeyOf(category, rules)))
    .map(({ id }) => id);
}
