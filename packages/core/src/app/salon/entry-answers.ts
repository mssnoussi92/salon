// The accounts' indexes, asked about an entry of Salon's own list (US-72 PR 6; ADR-0024 §5.1, §6): who is
// asked, one index for accounts with the same lists, and a page of titles as the first of them has
// them. ./questions.ts has the request, ./entry-titles.ts what is made of the answers. Main thread.
//
// - **Accounts are asked as one** when they are on one server with equal categories, a list or an answer
//   that both gave was the same (./same-lists.ts), and the same is asked of both: two libraries may hide
//   different lists. Any of them that has an index answers for all; one that fails is followed by the next.
// - An account whose categories nobody has read isn't asked: nobody could say what it hides.
// - What comes is looked at again (`stillShown`): by the choices of that moment, and a title marked adult
//   is in the adult entry alone.
// - **An entry of the rail by where films were made** (US-74) is a question of its own, asked only while
//   the companion says `titleOrigins`, and only of the indexes that have something in it by what the rail
//   was told. What they answer says nothing here of whose lists are the same: two indexes of the same
//   lists differ while the film database has been through one alone.
import {
  fail,
  toAppError,
  type Account,
  type AccountId,
  type AppError,
  type GenreId,
  type SmartKind,
} from '../../domain/index.ts';
import type {
  CompanionClient,
  ReadableStore,
  TitlesPage,
  TitlesRequest,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { accountItemOf } from '../search/found.ts';
import { adultIn, isShown } from '../search/shown.ts';
import type { AccountIndexes, IndexRef } from '../search/types.ts';
import { isSameIndex, type AccountPage, type AskedAccount } from '../smart/account-titles.ts';
import { askedAccounts } from '../smart/household.ts';
import type { AsksPage } from '../smart/index-pages.ts';
import type { TitlesJoin } from '../smart/titles-join.ts';
import type { AccountItem, AccountsView, CategoryGroup, TitleKind } from '../sources/types.ts';
import { TOO_OFTEN } from './asked-often.ts';
import type { OriginRails } from './origins/types.ts';
import { requestByOrigin, requestOf, type EntryQuestion, type EntryRequest } from './questions.ts';
import type { ReadingDeps } from './reading.ts';
import type { SameLists } from './same-lists.ts';
import type { SalonEntry, SalonRails } from './types.ts';

export interface EntryAnswersDeps extends Pick<
  ReadingDeps,
  'account' | 'languages' | 'clock' | 'log'
> {
  readonly rails: Readonly<Record<TitleKind, Pick<SalonRails, 'categories' | 'placed'>>>;
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  readonly indexes: Pick<AccountIndexes, 'refOf'>;
  readonly capabilities: CompanionClient['capabilities'];
  readonly index: Pick<CompanionClient['index'], 'titles'>;
  /** It loads after the rest (../smart/titles-join.ts). */
  readonly join: TitlesJoin;
  /** What the rail by where films were made has learnt of the accounts (./origins). */
  readonly origins?: Readonly<
    Record<TitleKind, Pick<OriginRails, 'haveSameLists' | 'isSorted' | 'hasTitles'>>
  >;
}

export interface AsksWhat extends EntryQuestion {
  /** The entry's lists, or the row's. */
  readonly lists: CategoryGroup | null;
  /** Each first page also says how many titles each genre has: a year's, for the rows under it. */
  readonly countGenres?: true;
  /** An entry of the rail by where films were made. */
  readonly from?: SalonEntry['from'];
}

/** The genres that an index has titles of, for what was asked. */
export type CountedGenres = ReadonlySet<GenreId>;

/** Accounts that one index answers for. */
export interface AskedTogether {
  /** Whose copies the answers are; the others' stand behind them. */
  readonly first: AccountId;
  readonly all: readonly AccountId[];
  /** What is asked of each; null while a library's choices are being read. */
  readonly request: string | null;
}

export interface EntryAnswers {
  /** Salon's questions can be asked. */
  isThere(): boolean;
  /** A list or an answer that both gave was the same. */
  haveSameLists(kind: SmartKind, a: AccountId, b: AccountId): boolean;
  /**
   * Those that an index can answer for now, in the accounts' order. Not those that have nothing of it by
   * the rail's answers, unless they are among `already`; when nobody has, the first one says so.
   */
  whoIsAsked(what: AsksWhat, already?: readonly AskedTogether[]): readonly AskedTogether[];
  /** By the rail: an index has answered for them, and none has a title of it. */
  haveNothing(together: AskedTogether, what: AsksWhat): boolean;
  /** The index that would be asked; null: none can answer. */
  refOf(together: AskedTogether): IndexRef | null;
  /**
   * `counted`: for `countGenres`, what the first page says; null when none of these accounts' indexes
   * could, or when it didn't say.
   */
  of(
    together: AskedTogether,
    what: AsksWhat,
    counted?: (genres: CountedGenres | null) => void,
  ): AskedAccount;
}

export function createEntryAnswers(
  deps: EntryAnswersDeps,
  same: Readonly<Record<'lists' | 'answers', Readonly<Record<TitleKind, SameLists>>>>,
  answerMs: number,
): EntryAnswers {
  const { account, languages, rails, clock, log } = deps;
  const asked = askedAccounts(deps);
  /** The index of each account that answered 404. */
  const lacking = new Map<AccountId, IndexRef>();

  const isThere = (): boolean => deps.capabilities.get()?.features.salonTitles === true;

  function indexOf(id: AccountId): IndexRef | null {
    if (!isThere()) return null;
    const ref = deps.indexes.refOf(id);
    return ref !== null && isSameIndex(lacking.get(id), ref) ? null : ref;
  }

  const kindOf = ({ category }: EntryQuestion): SmartKind => category.kind as SmartKind;

  /** What is asked of the account by its library's choices of now, once they are read. */
  function requestFor({ id, libraryKey }: Account, what: AsksWhat): EntryRequest | null {
    const kind = kindOf(what);
    const rail = rails[kind];
    if (what.from !== undefined) {
      return requestByOrigin(kind, what.where ?? {}, what.from.order, {
        categories: rail.categories(id),
        choices: languages.of(libraryKey).state.get(),
      });
    }
    const own = (what.lists?.members ?? []).filter((one) => one.accountId === id && one.visible);
    return requestOf(what, {
      categories: rail.categories(id),
      choices: languages.of(libraryKey).state.get(),
      lists: own.map(({ category }) => category.id),
      placed: rail.placed(id),
    });
  }

  function haveSameLists(kind: SmartKind, a: AccountId, b: AccountId): boolean {
    const byLists = same.lists[kind].compare(a, b);
    if (byLists !== 'unknown') return byLists === 'same';
    return same.answers[kind].compare(a, b) === 'same';
  }

  function haveNothing({ all }: AskedTogether, what: AsksWhat): boolean {
    const { from, where, lists } = what;
    // The rail has one by the names of its lists when its index didn't answer the last time.
    const isNamed = lists?.members.some(({ accountId }) => all.includes(accountId)) === true;
    if (from === undefined || isNamed) return false;
    const rail = deps.origins?.[kindOf(what)];
    const said = all.map((id) => rail?.hasTitles(id, from.id, where ?? {}));
    return said.includes(false) && !said.includes(true);
  }

  return {
    isThere,
    haveSameLists,
    haveNothing,

    whoIsAsked(what, already = []) {
      const isByOrigin = what.from !== undefined;
      if (!isThere()) return [];
      if (isByOrigin && deps.capabilities.get()?.features.titleOrigins !== true) return [];
      const kind = kindOf(what);
      const areSame = (a: AccountId, b: AccountId): boolean =>
        haveSameLists(kind, a, b) ||
        (isByOrigin && deps.origins?.[kind].haveSameLists(a, b) === true);
      const all: { first: AccountId; all: AccountId[]; request: string | null }[] = [];
      for (const id of asked.get()) {
        const one = account(id);
        if (one === undefined || rails[kind].categories(id).length === 0) continue;
        if (!languages.of(one.libraryKey).state.get().loaded) {
          all.push({ first: id, all: [id], request: null });
          continue;
        }
        const wanted = requestFor(one, what);
        if (wanted === null) continue;
        const request = JSON.stringify(wanted);
        const known = all.find((other) => other.request === request && areSame(other.first, id));
        if (known === undefined) all.push({ first: id, all: [id], request });
        else known.all.push(id);
      }
      const able = all.filter((one) => one.all.some((id) => indexOf(id) !== null));
      const worth = able.filter(
        (one) => already.some(({ first }) => first === one.first) || !haveNothing(one, what),
      );
      return worth.length > 0 ? worth : able.slice(0, 1);
    },

    refOf({ all }) {
      const id = all.find((one) => indexOf(one) !== null);
      return id === undefined ? null : indexOf(id);
    },

    of({ first, all }, what, counted) {
      const kind = kindOf(what);
      const isAdultEntry = what.category.about === 'adult';
      /** Whose index gave the first page: the others may have been built at another time. */
      let giving: AccountId | undefined;
      const inOrder =
        what.from === undefined ? undefined : deps.join.createIndexPages(what.from.order === 'top');
      const isSorted = (id: AccountId): boolean => deps.origins?.[kind].isSorted(id) === true;
      /** One that the film database has been through answers better for all. */
      const inTurn =
        what.from === undefined
          ? all
          : [...all].sort((a, b) => Number(isSorted(b)) - Number(isSorted(a)));

      function stillShown(copies: readonly AccountItem[]): readonly AccountItem[] {
        const libraryKey = account(first)?.libraryKey;
        if (libraryKey === undefined) return [];
        const choices = languages.of(libraryKey);
        // While they are being read nobody knows.
        if (!choices.state.get().loaded) return [];
        choices.visibleCategories(kind, rails[kind].categories(first));
        return copies.filter(
          (copy) => (isAdultEntry || copy.item.adult !== true) && isShown(choices, kind, copy),
        );
      }

      /** One page, or its refusal once it has been silent for `answerMs`. */
      async function titlesOf(
        ref: IndexRef,
        asks: TitlesRequest,
        signal: AbortSignal,
      ): Promise<TitlesPage> {
        const stop = new AbortController();
        const abort = (): void => {
          stop.abort();
        };
        signal.addEventListener('abort', abort);
        const stopWaiting = clock.after(answerMs, abort);
        const silent = new Promise<never>((_, reject) => {
          stop.signal.addEventListener('abort', () => {
            reject(fail('COMPANION_UNAVAILABLE', 'search'));
          });
        });
        try {
          return await Promise.race([deps.index.titles(ref.indexId, asks, stop.signal), silent]);
        } finally {
          stopWaiting();
          signal.removeEventListener('abort', abort);
        }
      }

      /** Null: it answered 404. */
      async function ask(
        id: AccountId,
        ref: IndexRef,
        page: { readonly offset: number; readonly limit: number },
        signal: AbortSignal,
      ): Promise<AccountPage | null> {
        const one = account(id);
        const owner = account(first);
        if (one === undefined || owner === undefined) return null;
        await languages.of(one.libraryKey).ready();
        if (signal.aborted) throw fail('UNKNOWN', 'search');
        const request = requestFor(one, what);
        if (request === null) return { copies: [], given: 0, total: 0 };
        const from = {
          accountId: first,
          libraryKey: owner.libraryKey,
          sourceKey: owner.sourceKey,
          adultCategoryIds: adultIn(rails[kind].categories(first)),
        };
        try {
          if (inOrder !== undefined) {
            const asks: AsksPage = async (offset, limit) => {
              if (signal.aborted) throw fail('UNKNOWN', 'search');
              return titlesOf(ref, { ...request, offset, limit }, signal);
            };
            const { items, given, total } = await inOrder.next(page.offset, page.limit, asks);
            const made = items.map(({ item, value }) => ({
              copy: accountItemOf(from, item),
              value,
            }));
            const shown = new Set(stillShown(made.map(({ copy }) => copy)));
            const left = made.filter(({ copy }) => shown.has(copy));
            return {
              copies: left.map(({ copy }) => copy),
              values: left.map(({ value }) => value),
              ...{ given, total },
            };
          }
          const counts = page.offset === 0 && what.countGenres === true;
          const asks = { ...request, ...page, ...(counts ? { countGenres: true } : {}) };
          const { items, total, genres } = await titlesOf(ref, asks, signal);
          const hasNeighbour = asked
            .get()
            .some((other) => other !== id && account(other)?.sourceKey === one.sourceKey);
          if (page.offset === 0 && hasNeighbour) {
            // The number of them all tells more than a page does. Nothing found proves nothing.
            const count = { id: '', name: String(total) };
            const said = items.length === 0 ? [] : [...items, count];
            same.answers[kind].note(id, JSON.stringify(request), said);
          }
          if (counts) {
            const said = Object.entries(genres ?? {}).filter(([, count]) => count > 0);
            counted?.(genres === undefined ? null : new Set(said.map(([id]) => id as GenreId)));
          }
          const copies = items.map((item) => accountItemOf(from, item));
          return { copies: stillShown(copies), given: items.length, total };
        } catch (caught) {
          if (toAppError(caught, 'search').httpStatus !== 404) throw caught;
          lacking.set(id, ref);
          log.info('Salon’s titles: an index answers no filter');
          return null;
        }
      }

      return {
        stillShown,
        async page(offset, limit, signal) {
          let error: AppError | undefined;
          for (const id of offset === 0 || giving === undefined ? inTurn : [giving]) {
            const ref = indexOf(id);
            if (ref === null) continue;
            try {
              const page = await ask(id, ref, { offset, limit }, signal);
              if (page === null) continue;
              giving = id;
              return page;
            } catch (caught) {
              if (signal.aborted) throw caught;
              error = toAppError(caught, 'search');
              // It counts what the device asks, so the next one would be refused too.
              if (error.httpStatus === TOO_OFTEN) throw caught;
            }
          }
          if (offset === 0 && what.countGenres === true) counted?.(null);
          if (error !== undefined) throw fail(error.code, error.op);
          return null;
        },
      };
    },
  };
}
