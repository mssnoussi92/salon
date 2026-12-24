// One account's answer to a search (CORE-16; DESIGN.md §2 step 6, §7 to §9; US-37 AC5 to AC8): its
// index, or its opened categories, without what its own library hides. One for a visit: the accounts'
// category lists are read once, when Search opens, under the turns they share with the other lists.
import {
  appError,
  AppFailure,
  CATALOGUE_KINDS,
  fail,
  toAppError,
  type Account,
  type AccountId,
  type AppError,
  type CatalogueKind,
  type Category,
} from '../../domain/index.ts';
import type { SearchRequest, SearchResults } from '../../ports/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import { lookUp } from '../sources/lookup.ts';
import type { AccountItem, LibraryChoices, Turns } from '../sources/types.ts';
import { exclusionsOf, type CategoryLists } from './exclusions.ts';
import { foundItemOf, type FoundItem } from './found.ts';
import type { IndexSearch } from './index-search.ts';
import type { SearchLimits, SearchServiceDeps } from './types.ts';

/** An account searched, and the kinds it is asked for. */
export interface Searched {
  readonly account: Account;
  readonly kinds: readonly CatalogueKind[];
}

export type AccountAnswer = Readonly<Record<CatalogueKind, readonly FoundItem[]>>;

export interface AccountSearch {
  /** Rejects with the AppFailure of what couldn't be read; with UNKNOWN when aborted. */
  ask(who: Searched, q: string, signal: AbortSignal): Promise<AccountAnswer>;
  /**
   * Of titles found before, maybe in another visit, those it would still give: its own, of a kind it
   * is asked for, that its library shows. Before its lists are read, its library says what it can.
   */
  stillShown(
    who: Searched,
    kind: CatalogueKind,
    found: readonly AccountItem[],
  ): readonly AccountItem[];
  /** It had no index the last time it was asked: worth asking again once it has one. */
  wantsIndex(id: AccountId): boolean;
  /** Reads its lists, and prepares its opened categories if they are what will answer (§9). */
  prepare(who: Searched, signal: AbortSignal): Promise<void>;
  /** The person asks again: a list that couldn't be read is read again at once. */
  retry(): void;
  /** Who is searched has changed: all the lists are read again. */
  forget(): void;
}

/** The app's own rule, until the household has a keyword list (US-49). */
const isAdult = adultCategoryRule();

/** An account's category lists. */
interface Lists {
  readonly lists: CategoryLists;
  /** Its adult categories: found in their names, once, because that takes time on a TV. */
  readonly adult: Readonly<Record<CatalogueKind, ReadonlySet<string>>>;
  /** The first of the lists that couldn't be read. */
  readonly error?: AppError;
}

/** What its library shows of them, as long as its choices are these. */
interface Judged {
  readonly lists: Lists;
  readonly choices: ContentLanguageState;
  readonly request: Omit<SearchRequest, 'q'>;
}

const adultIn = (list: readonly Category[] = []): ReadonlySet<string> =>
  new Set(list.filter(isAdult).map(({ id }) => id));

interface Reading {
  readonly lists: Promise<Lists>;
  /** When to read them again (`Clock.monotonic`): never, unless one of them failed. */
  again: number;
}

/** The rule of every list, on a title found (US-37 AC6). */
const isShown = (
  choices: LibraryChoices,
  kind: CatalogueKind,
  { item, langHint }: AccountItem,
): boolean => choices.isItemVisible(kind, { ...item, langTags: langHint });

/** What `work` gives in the account's turn. */
async function inTurn<T>(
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

export function createAccountSearch(
  deps: SearchServiceDeps,
  limits: SearchLimits,
  index: IndexSearch,
  visit: AbortSignal,
): AccountSearch {
  const { languages, catalogues, turns, clock } = deps;
  const readings = new Map<AccountId, Reading>();
  const judged = new Map<AccountId, Judged>();
  const wanting = new Set<AccountId>();
  /** The last list each library's choices were given, by library and kind. */
  const given = new Map<string, readonly Category[]>();

  async function readLists({ account: { id, libraryKey }, kinds }: Searched): Promise<Lists> {
    const lists: Partial<Record<CatalogueKind, readonly Category[]>> = {};
    let error: AppError | undefined;
    await inTurn(turns, id, visit, () =>
      Promise.all([
        languages.of(libraryKey).ready(),
        ...kinds.map(async (kind) => {
          try {
            lists[kind] = (await catalogues.of(id).categories(kind, { signal: visit })).data;
          } catch (caught) {
            error ??= toAppError(caught, 'search');
          }
        }),
      ]),
    );
    const { live, movie, series } = lists;
    const adult = { live: adultIn(live), movie: adultIn(movie), series: adultIn(series) };
    return { lists, adult, ...(error === undefined ? {} : { error }) };
  }

  /** Once for a visit. After a failure, again for a text asked later: a provider may be back. */
  function listsOf(who: Searched): Promise<Lists> {
    const { id } = who.account;
    const before = readings.get(id);
    if (before !== undefined && clock.monotonic() < before.again) return before.lists;
    const reading: Reading = { lists: readLists(who), again: Infinity };
    readings.set(id, reading);
    const failed = (): void => {
      reading.again = clock.monotonic() + limits.companionAwayMs;
    };
    reading.lists.then(({ error }) => {
      if (error !== undefined) failed();
    }, failed);
    return reading.lists;
  }

  /**
   * The choices of an account's library, which judge as in the last list of a kind they were given.
   * Two accounts on one server share them, and each one's titles are judged by its own list.
   */
  function choicesFor({ libraryKey }: Account, { lists }: Lists): LibraryChoices {
    const choices = languages.of(libraryKey);
    for (const kind of CATALOGUE_KINDS) {
      const list = lists[kind];
      const at = `${libraryKey} ${kind}`;
      if (list === undefined || given.get(at) === list) continue;
      given.set(at, list);
      choices.visibleCategories(kind, list);
    }
    return choices;
  }

  function requestOf(account: Account, lists: Lists): Judged['request'] {
    const choices = choicesFor(account, lists);
    const state = choices.state.get();
    const before = judged.get(account.id);
    if (before?.lists === lists && before.choices === state) return before.request;
    const request = {
      ...exclusionsOf(lists.lists, (kind, category) => choices.isVisible(kind, category)),
      includeAdultItems: state.showAdult,
      limitPerKind: limits.perKind,
    };
    judged.set(account.id, { lists, choices: state, request });
    return request;
  }

  const searchDevice = (
    id: AccountId,
    request: SearchRequest,
    signal: AbortSignal,
  ): Promise<SearchResults> =>
    inTurn(turns, id, signal, () =>
      lookUp(deps, id, 'search', signal, (catalogue) => {
        if (catalogue.searchCached === undefined) throw fail('UNKNOWN', 'search');
        return catalogue.searchCached(request, { signal });
      }),
    );

  /** The titles found, as its lists show them. */
  function foundIn(account: Account, read: Lists, { groups }: SearchResults): AccountAnswer {
    const { id: accountId, libraryKey, sourceKey } = account;
    const choices = choicesFor(account, read);
    const ofKind = (kind: CatalogueKind): FoundItem[] => {
      if (read.lists[kind] === undefined) return [];
      const from = { accountId, libraryKey, sourceKey, adultCategoryIds: read.adult[kind] };
      return (groups[kind] ?? [])
        .map((hit) => foundItemOf(from, hit))
        .filter(({ source }) => isShown(choices, kind, source));
    };
    return { live: ofKind('live'), movie: ofKind('movie'), series: ofKind('series') };
  }

  return {
    async ask(who, q, signal) {
      const { account } = who;
      const { id } = account;
      const read = await listsOf(who);
      if (signal.aborted) throw fail('UNKNOWN', 'search');
      const request = { q, ...requestOf(account, read) };
      if (request.kinds.length === 0) {
        throw new AppFailure(read.error ?? appError('UNKNOWN', 'search'));
      }
      const answer = await index.search(id, request, signal);
      if (answer === 'no-index') wanting.add(id);
      else wanting.delete(id);
      const results = typeof answer === 'string' ? await searchDevice(id, request, signal) : answer;
      return foundIn(account, read, results);
    },

    stillShown({ account, kinds }, kind, found) {
      const { id, libraryKey } = account;
      if (!kinds.includes(kind)) return [];
      // An account replaced by one of another server keeps its ID, and none of its titles.
      const own = found.filter((one) => one.accountId === id && one.libraryKey === libraryKey);
      if (own.length === 0) return own;
      const read = judged.get(id)?.lists;
      const choices = read === undefined ? languages.of(libraryKey) : choicesFor(account, read);
      return own.filter((one) => isShown(choices, kind, one));
    },

    wantsIndex: (id) => wanting.has(id),

    async prepare(who, signal) {
      const { account } = who;
      const request = { q: '', ...requestOf(account, await listsOf(who)) };
      if (index.has(account.id) || request.kinds.length === 0) return;
      await searchDevice(account.id, request, signal);
    },

    retry() {
      for (const [id, { again }] of readings) if (again !== Infinity) readings.delete(id);
    },

    forget() {
      readings.clear();
      given.clear();
    },
  };
}
