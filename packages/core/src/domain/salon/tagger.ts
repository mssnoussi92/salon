// The tags and the reading of a category list for the data worker (US-72 PR 2a; ADR-0024 §3). Only the
// part of it that loads with the first category list may import this: it brings every rule along.
import type { CategoryTagger } from '../language/types.ts';
import { readName } from './read.ts';
import { CATEGORY_RULES_VERSION } from './version.ts';

/** `createCategoryTagger`, and what each name says besides (`Category.about`), read once for both. */
export function createCategoryReader(): CategoryTagger {
  return {
    version: CATEGORY_RULES_VERSION,
    load: () =>
      Promise.resolve((categories) =>
        categories.map((category) => {
          const { langTags, reading } = readName(category.name, category.kind);
          // The words stay out: `matched` and `unread` are the count's. A row that the reader gains is
          // named here too (tagger.test.ts misses it).
          const { groups, themes, years, countries } = reading;
          return { ...category, langTags, about: { groups, themes, years, countries } };
        }),
      ),
  };
}
