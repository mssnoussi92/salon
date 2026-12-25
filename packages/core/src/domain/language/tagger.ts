// The categories' language tags for the data worker (CORE-18c; 03 §3.4.3). Only the part of it that
// loads with the first category list may import this: it brings every rule along.
import { classifyCategory } from './classify.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import type { CategoryTagger, ContentLanguageRules } from './types.ts';

/** Reads the names with `rules`, which are there already. */
export function createCategoryTagger(
  rules: ContentLanguageRules = CONTENT_LANGUAGE_RULES,
): CategoryTagger {
  return {
    version: rules.dataVersion,
    load: () =>
      Promise.resolve((categories) =>
        categories.map((category) => ({
          ...category,
          langTags: classifyCategory(category.name, category.kind, rules).tags,
        })),
      ),
  };
}
