// The tags and the reading of a category list for the data worker (US-72 PR 2a; ADR-0024 §3). Only the
// part of it that loads with the first category list may import this: it brings every rule along.
import type { Category } from '../catalogue.ts';
import type { CategoryTagger } from '../language/types.ts';
import { readName } from './read.ts';
import { CATEGORY_RULES_VERSION } from './version.ts';

type Said = Required<Pick<Category, 'langTags' | 'about'>>;

/** `createCategoryTagger`, and what each name says besides (`Category.about`), read once for both. */
export function createCategoryReader(): CategoryTagger {
  return {
    version: CATEGORY_RULES_VERSION,
    load: () => {
      /** Accounts of one server have the same names: the second one's are read already. */
      const known = new Map<string, Said>();
      const read = ({ kind, name }: Category): Said => {
        const key = `${kind}/${name}`;
        let said = known.get(key);
        if (said === undefined) {
          const { langTags, reading } = readName(name, kind);
          // The words stay out: `matched` and `unread` are the count's. A row that the reader gains is
          // named here too (tagger.test.ts misses it).
          const { groups, themes, years, countries, platforms, foreign } = reading;
          const about = { groups, themes, years, countries, platforms };
          said = { langTags, about: foreign === undefined ? about : { ...about, foreign } };
          known.set(key, said);
        }
        return said;
      };
      return Promise.resolve((categories) =>
        categories.map((category) => ({ ...category, ...read(category) })),
      );
    },
  };
}
