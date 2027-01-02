// What one account answers to a filter (US-64; DESIGN.md §5, §6): its index's titles, a page at a
// time, without what its own library hides. Main thread.
//
// - One request names one index. The household's choices go with it as category IDs, and what comes
//   back is looked at again by the rule of every list.
// - A 404 is this index's answer to filters: none here, or a file of format 1, which still answers the
//   search. So it is remembered here and nowhere else, and that index isn't asked again.
// - Logs carry a code at most: no filter, no name, whose index it was never (rule 12).
import {
  categoriesLeftOut,
  fail,
  toAppError,
  whereOf,
  type Account,
  type AccountId,
  type Category,
  type SmartFilter,
} from '../../domain/index.ts';
import type { TitlesRequest } from '../../ports/index.ts';
import { accountItemOf } from '../search/found.ts';
import { adultIn, inTurn, isShown } from '../search/shown.ts';
import type { IndexRef } from '../search/types.ts';
import type { AccountItem, LibraryChoices } from '../sources/types.ts';
import type { SmartTitlesDeps } from './types.ts';

export interface AccountPage {
  /** Newest added first, those that the library shows. */
  readonly copies: readonly AccountItem[];
  /** How many the index gave, the hidden ones too: the next page starts after them. */
  readonly given: number;
  /** All that the index has for the filter. */
  readonly total: number;
  /**
   * What puts each of `copies` in order instead of its day, the largest first and none larger after a
   * smaller one: in memory only, and no screen shows it (ADR-0024 §9). Absent: the day.
   */
  readonly values?: readonly number[];
}

/** One account, asked one filter by what its library shows now. */
export interface AskedAccount {
  /**
   * Null: it has no index that can answer. Rejects with the AppFailure of what couldn't be read: its
   * category list, because nobody could say what it hides, or the page.
   */
  page(offset: number, limit: number, signal: AbortSignal): Promise<AccountPage | null>;
  /** Of titles it gave before, those that its library shows now. */
  stillShown(copies: readonly AccountItem[]): readonly AccountItem[];
}

export interface AccountTitles {
  /** There is a companion that has the route. */
  isThere(): boolean;
  /** The index that can be asked; null: none, or one that has no filters. */
  refOf(id: AccountId): IndexRef | null;
  /** It has an index, for the search alone. */
  lacksFilters(id: AccountId): boolean;
  of(account: Account, filter: SmartFilter): AskedAccount;
  dispose(): void;
}

export const isSameIndex = (a: IndexRef | null | undefined, b: IndexRef | null): boolean =>
  a?.indexId === b?.indexId && a?.builtAt === b?.builtAt;

/** The year by the home server's clock, which goes on from when it was first heard here. */
export function createServerYear({
  capabilities,
  clock,
}: Pick<SmartTitlesDeps, 'capabilities' | 'clock'>) {
  let told: { readonly time: number; readonly at: number } | undefined;
  const listen = (said = capabilities.get()): void => {
    if (said !== null) told = { time: said.serverTime, at: clock.monotonic() };
  };
  listen();
  const stop = capabilities.subscribe(listen);
  const now = (): number =>
    told === undefined ? clock.now() : told.time + clock.monotonic() - told.at;
  return { get: () => new Date(now()).getFullYear(), stop };
}

export function createAccountTitles(deps: SmartTitlesDeps): AccountTitles {
  const { languages, catalogues, turns, indexes, capabilities, log } = deps;
  const year = createServerYear(deps);
  /** The index of each account that answered 404 to a filter. */
  const lacking = new Map<AccountId, IndexRef>();

  const isThere = (): boolean => capabilities.get()?.features.titles === true;
  const lacksFilters = (id: AccountId): boolean =>
    lacking.has(id) && isSameIndex(lacking.get(id), indexes.refOf(id));
  const refOf = (id: AccountId): IndexRef | null =>
    isThere() && !lacksFilters(id) ? indexes.refOf(id) : null;

  function of(account: Account, filter: SmartFilter): AskedAccount {
    const { id, libraryKey, sourceKey } = account;
    const { kind, leaveOut } = filter;
    const where = whereOf(filter, year.get());
    let list: readonly Category[] | undefined;
    let from: Parameters<typeof accountItemOf>[0] | undefined;
    let asked: Omit<TitlesRequest, 'offset' | 'limit'> | undefined;

    /**
     * Its library's choices, which judge as in the last list they were given: two accounts of one
     * server share them, and each has a list of its own.
     */
    function choicesNow(): LibraryChoices {
      const choices = languages.of(libraryKey);
      if (list !== undefined) choices.visibleCategories(kind, list);
      return choices;
    }

    /** Read once. The choices stay as they are meanwhile: a change of them is another question. */
    async function requestOf(signal: AbortSignal) {
      if (asked !== undefined && from !== undefined) return { asked, from };
      const categories = await inTurn(turns, id, signal, async () => {
        const [read] = await Promise.all([
          catalogues.of(id).categories(kind, { signal }),
          languages.of(libraryKey).ready(),
        ]);
        return read.data;
      });
      list = categories;
      const choices = languages.of(libraryKey);
      const visible = new Set(choices.visibleCategories(kind, categories));
      const left = new Set(categoriesLeftOut(categories, leaveOut));
      asked = {
        ...{ kind, where },
        excludeCategoryIds: categories
          .filter((one) => !visible.has(one) || left.has(one.id))
          .map((one) => one.id),
        includeAdultItems: choices.state.get().showAdult,
      };
      from = { accountId: id, libraryKey, sourceKey, adultCategoryIds: adultIn(categories) };
      return { asked, from };
    }

    function stillShown(copies: readonly AccountItem[]): readonly AccountItem[] {
      const choices = choicesNow();
      return copies.filter((copy) => isShown(choices, kind, copy));
    }

    return {
      stillShown,
      async page(offset, limit, signal) {
        if (refOf(id) === null) return null;
        const question = await requestOf(signal);
        if (signal.aborted) throw fail('UNKNOWN', 'search');
        const ref = refOf(id);
        if (ref === null) return null;
        try {
          const { items, total } = await deps.titles(
            ref.indexId,
            { ...question.asked, offset, limit },
            signal,
          );
          const copies = items.map((item) => accountItemOf(question.from, item));
          return { copies: stillShown(copies), given: items.length, total };
        } catch (caught) {
          if (toAppError(caught, 'search').httpStatus !== 404) throw caught;
          lacking.set(id, ref);
          log.info('smart: an index answers no filter');
          return null;
        }
      },
    };
  }

  return { isThere, refOf, lacksFilters, of, dispose: year.stop };
}
