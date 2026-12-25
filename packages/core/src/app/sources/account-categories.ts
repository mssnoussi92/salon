// The category lists of one kind, account by account, each judged by its own library's choices
// (CORE-19d, US-72; ADR-0020 §2.5, §4.3; ADR-0019 §2): what the rail of the providers' categories
// (./grouped-lists.ts) and Salon's own (../salon/rails.ts) are both made of, so that neither shows what
// the other hides. Main thread.
//
// - Each call is under a `lookup` hold, the account in use's too (on its open session that opens
//   nothing). The caller has the account's turn (./turns.ts).
// - What was read is kept, for the accounts that the caller keeps, with the category keys: each is made
//   the first time that somebody asks for it, once per list. Salon's rail asks for few of them.
import {
  categoryKeyOf,
  fail,
  MATCHING_RULES,
  type AccountId,
  type CatalogueKind,
  type Category,
  type CategoryMatchKey,
} from '../../domain/index.ts';
import type { Cached, LoadOpts } from '../../data/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import type { AccountCategories } from './grouping.ts';
import { lookUp } from './lookup.ts';
import { isSameList } from './same-list.ts';
import { categoriesShown, isAdult } from './shown.ts';
import type { GroupedListsDeps } from './types.ts';

/** An account's categories as last read. */
interface Memo {
  readonly list: Cached<Category[]>;
  /** The keys asked for so far, by category ID. */
  readonly keys: Map<string, CategoryMatchKey | null>;
}

export interface AccountCategoryLists {
  /**
   * Reads the account's list and its library's choices. Rejects with the call's failure; UNKNOWN for
   * an account that isn't saved.
   */
  read(id: AccountId, load: LoadOpts): Promise<Cached<Category[]>>;
  /** As last read; undefined before. */
  last(id: AccountId): Cached<Category[]> | undefined;
  /**
   * The same, by what its library shows now: a choice made since counts at once, with no request. The
   * same object as long as neither changed. The library's choices have to be `ready`.
   */
  judged(id: AccountId): AccountCategories | undefined;
  /** Forgets the lists of every other account. */
  keep(ids: readonly AccountId[]): void;
}

export function createAccountCategoryLists(
  kind: CatalogueKind,
  deps: Pick<GroupedListsDeps, 'pool' | 'data' | 'languages' | 'account' | 'rules'>,
): AccountCategoryLists {
  const { languages, account } = deps;
  const rules = deps.rules ?? MATCHING_RULES;
  const memos = new Map<AccountId, Memo>();
  const judgements = new Map<
    AccountId,
    { readonly of: Memo; readonly by: ContentLanguageState; readonly said: AccountCategories }
  >();

  /**
   * With the keys of the list before, when it is the same one. The list itself is always the new one:
   * what its names say (`Category.about`) may have come since with no tag that changed, and the keys
   * don't hold it.
   */
  function memoOf(id: AccountId, list: Cached<Category[]>): Memo {
    const memo = memos.get(id);
    const isSame = memo !== undefined && isSameList(memo.list, list);
    return { list, keys: isSame ? memo.keys : new Map<string, CategoryMatchKey | null>() };
  }

  function keyIn({ keys }: Memo, category: Category): CategoryMatchKey | null {
    let key = keys.get(category.id);
    if (key === undefined) {
      // An adult category matches only an adult one (§2.1), by its panel's flag or its name.
      key = categoryKeyOf({ ...category, adult: isAdult(category) }, rules);
      keys.set(category.id, key);
    }
    return key;
  }

  return {
    async read(id, load) {
      const libraryKey = account(id)?.libraryKey;
      if (libraryKey === undefined) throw fail('UNKNOWN', 'load-categories');
      const [list] = await Promise.all([
        lookUp(deps, id, 'load-categories', load.signal, (c) => c.categories(kind, load)),
        languages.of(libraryKey).ready(),
      ]);
      memos.set(id, memoOf(id, list));
      return list;
    },

    last: (id) => memos.get(id)?.list,

    judged(id) {
      const memo = memos.get(id);
      const libraryKey = account(id)?.libraryKey;
      if (memo === undefined || libraryKey === undefined) return undefined;
      const by = languages.of(libraryKey).state.get();
      const before = judgements.get(id);
      if (before?.of === memo && before.by === by && before.said.libraryKey === libraryKey) {
        return before.said;
      }
      const isShown = categoriesShown(by, kind, memo.list.data);
      const said: AccountCategories = {
        accountId: id,
        libraryKey,
        categories: memo.list.data.map((category) => ({
          category,
          get key() {
            return keyIn(memo, category);
          },
          visible: isShown(category),
        })),
      };
      judgements.set(id, { of: memo, by, said });
      return said;
    },

    keep(ids) {
      for (const id of memos.keys()) {
        if (ids.includes(id)) continue;
        memos.delete(id);
        judgements.delete(id);
      }
    },
  };
}
