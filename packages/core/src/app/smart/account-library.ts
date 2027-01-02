// What one account's library shows, for a question to its index (US-64, US-75): its category list, without
// which nobody can say what it hides, and the household's choices. Main thread.
import type { Account, Category, SmartKind } from '../../domain/index.ts';
import { adultIn, inTurn, isShown } from '../search/shown.ts';
import type { AnsweringAccount } from '../search/found.ts';
import type { AccountItem, LibraryChoices } from '../sources/types.ts';
import type { SmartTitlesDeps } from './types.ts';

export interface LibraryRead {
  readonly categories: readonly Category[];
  /** What a title of its index becomes an item with. */
  readonly from: AnsweringAccount;
}

export interface AccountLibrary {
  /** Once, in the account's turn. Rejects with the AppFailure of what couldn't be read. */
  read(signal: AbortSignal): Promise<LibraryRead>;
  /**
   * Its choices, which judge as in the last list they were given: two accounts of one server share them,
   * and each has a list of its own.
   */
  choices(): LibraryChoices;
  /** Of these titles, those that it shows now. */
  stillShown(copies: readonly AccountItem[]): readonly AccountItem[];
}

export function createAccountLibrary(
  { languages, catalogues, turns }: Pick<SmartTitlesDeps, 'languages' | 'catalogues' | 'turns'>,
  { id, libraryKey, sourceKey }: Pick<Account, 'id' | 'libraryKey' | 'sourceKey'>,
  kind: SmartKind,
): AccountLibrary {
  let known: LibraryRead | undefined;

  function choices(): LibraryChoices {
    const all = languages.of(libraryKey);
    if (known !== undefined) all.visibleCategories(kind, known.categories);
    return all;
  }

  return {
    choices,
    async read(signal) {
      if (known !== undefined) return known;
      const categories = await inTurn(turns, id, signal, async () => {
        const [read] = await Promise.all([
          catalogues.of(id).categories(kind, { signal }),
          languages.of(libraryKey).ready(),
        ]);
        return read.data;
      });
      const from = { accountId: id, libraryKey, sourceKey, adultCategoryIds: adultIn(categories) };
      known = { categories, from };
      return known;
    },
    stillShown(copies) {
      const now = choices();
      return copies.filter((copy) => isShown(now, kind, copy));
    },
  };
}
