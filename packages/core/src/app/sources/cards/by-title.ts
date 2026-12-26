// When stars and minutes go by title (CORE-20; DESIGN.md §11). In a file of its own: the app's first
// download asks it, and none of the libraries' rules.
import { derived, type ReadableStore } from '../../../ports/index.ts';
import type { AccountsView } from '../types.ts';

/**
 * Whether stars and minutes go by title (DESIGN.md §11): All accounts, and two or more saved, an ended
 * one included. `together` is false when one alone is left, as it is with one chosen.
 */
export const goesByTitle = (
  { view }: Pick<AccountsView, 'view'>,
  accounts: ReadableStore<readonly unknown[]>,
): ReadableStore<boolean> =>
  derived([view, accounts], ([chosen, saved]) => chosen === 'all' && saved.length >= 2);
