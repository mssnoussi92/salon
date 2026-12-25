// What an account's category keys are worth keeping for (CORE-19c, CORE-19d): the list they were made
// of. The answer of a provider has its time, but the tags of a list may come after it, when the rules
// that give them are late (core/data/tag-rules.ts), and a key holds the tags.
import type { Cached } from '../../data/index.ts';
import type { Category } from '../../domain/index.ts';

type CategoryList = Pick<Cached<Category[]>, 'data' | 'fetchedAt'>;

/**
 * The same answer, with the same tags, so the same keys. What the names say besides
 * (`Category.about`) may still have come since: whoever keeps the list with its keys takes the new one.
 */
export const isSameList = (a: CategoryList, b: CategoryList): boolean =>
  a.fetchedAt === b.fetchedAt &&
  a.data.length === b.data.length &&
  a.data.every(({ langTags }, at) => langTags.join() === b.data[at]?.langTags.join());
