// What an account's library shows of the titles that its index gives, and its turn to be read (CORE-16;
// DESIGN.md §7): the same for Search and for a smart category (US-64; ../smart/DESIGN.md §5).
import { fail, type AccountId, type CatalogueKind, type Category } from '../../domain/index.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import type { AccountItem, LibraryChoices, Turns } from '../sources/types.ts';

/** The app's own rule, until the household has a keyword list (US-49). */
const isAdult = adultCategoryRule();

/** The adult categories of a list, found in their names: once a list, because that takes time on a TV. */
export const adultIn = (list: readonly Category[] = []): ReadonlySet<string> =>
  new Set(list.filter(isAdult).map(({ id }) => id));

/** The rule of every list, on a title found (US-37 AC6). */
export const isShown = (
  choices: LibraryChoices,
  kind: CatalogueKind,
  { item, langHint }: AccountItem,
): boolean => choices.isItemVisible(kind, { ...item, langTags: langHint });

/** What `work` gives in the account's turn. */
export async function inTurn<T>(
  turns: Turns,
  id: AccountId,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  const given: T[] = [];
  await turns.run(id, signal, async () => {
    given.push(await work());
  });
  if (given.length === 0) throw fail('UNKNOWN', 'search');
  return given[0] as T;
}
