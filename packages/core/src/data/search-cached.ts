// The search among the categories a device has cached (CORE-16, core/app/search/DESIGN.md §9; PRD
// US-37 AC5, AC8, US-38 AC9; ADR-0011 §3; 03 §4.4), for an account whose index the companion can't
// search. One per data runtime, for all its sessions. The matcher is core/search's, the companion's
// too, so an account's results don't change when its index comes: there are only more.
//
// - Nothing is downloaded, and a category that was searched doesn't count as opened.
// - Rows are made once, `itemsPerPart` at a time. Everything takes turns, whoever asks: before each
//   one the worker does what else has arrived, and finishes the reads it has begun (`after`).
// - The last opened categories come first, `maxItems` items of them for all the accounts together.
//   A category that is loaded again is prepared again: its content hash says so.
// - What was prepared stays for the next text, also when the call that asked for it was aborted, and
//   goes `keepMs` after the last call.
// Logs carry counts and times: never a query, a title or a category.
import {
  AppFailure,
  cleanTitle,
  fail,
  foldWords,
  LANG_TAGS,
  toAppError,
  type AccountId,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type LangTag,
} from '../domain/index.ts';
import type { Clock, Logger, SearchHit, SearchRequest, SearchResults } from '../ports/index.ts';
import { createSearchEngine, searchRowOf, type SearchEngine } from '../search/index.ts';
import type { UsageRecord } from './catalogue-cache.ts';

export const CACHED_SEARCH = {
  itemsPerPart: 500,
  maxItems: 20_000,
  keepMs: 60_000,
  /**
   * The words of a query after these are left out, as the companion's route leaves them out
   * (`SEARCH_LIMITS.words` of core/schemas, which would bring Valibot into the worker).
   */
  maxWords: 16,
  /** A search over many parts lets the worker do something else after this long. */
  sliceMs: 100,
} as const;

/** A category whose items are cached. */
type CachedCategory = Pick<UsageRecord, 'kind' | 'id' | 'hash' | 'lastUsedAt'>;

interface CachedItems {
  readonly items: readonly ItemSummary[];
  /** Present when they were stored by older title rules: gives some of them today's titles. */
  readonly titled?: (some: ItemSummary[]) => ItemSummary[];
}

/** What the search reads of one session's cache (catalogue-repository.ts). */
export interface SearchableCache {
  lists(): Promise<readonly CachedCategory[]>;
  /** undefined: no longer there, or it can't be read. */
  items(kind: CatalogueKind, categoryId: string): Promise<CachedItems | undefined>;
  /** The kind's category list; empty when none is cached. */
  categories(kind: CatalogueKind): Promise<readonly Category[]>;
}

interface SearchedAccount {
  readonly accountId: AccountId;
  readonly cache: SearchableCache;
}

export interface CachedSearch {
  /** Rejects with an AppFailure, op `search`; an abort ends it before its next turn. */
  search(
    account: SearchedAccount,
    request: SearchRequest,
    signal?: AbortSignal,
  ): Promise<SearchResults>;
  /** The search takes no turn until this read is over and has been answered. */
  after(reading: Promise<unknown>): void;
  /** Lets go of an account that is closed or whose cache was cleared; without an ID, of them all. */
  forget(accountId?: AccountId): void;
}

export interface CachedSearchDeps {
  readonly clock: Clock;
  readonly log: Logger;
}

/** Items with their rows, ready to be searched. */
interface Part {
  readonly kind: CatalogueKind;
  readonly items: readonly ItemSummary[];
  readonly search: SearchEngine;
}

interface Prepared extends CachedCategory {
  readonly accountId: AccountId;
  lastUsedAt: number;
  /** The items searched, known also after they were let go. */
  readonly count: number;
  /** undefined: let go, for want of room. */
  held: Held | undefined;
}

interface Held extends Pick<CachedItems, 'titled'> {
  readonly parts: Part[];
  /** Those without a row yet. */
  readonly waiting: ItemSummary[];
}

interface Found {
  readonly item: ItemSummary;
  readonly rank: number;
}

/** What a call still has to prepare, and the rows it has made. */
interface Todo {
  lists: CachedCategory[];
  made: number;
}

const noop = (): void => undefined;

const newestFirst = (a: CachedCategory, b: CachedCategory): number => b.lastUsedAt - a.lastUsedAt;

const keyOf = (accountId: AccountId, { kind, id }: CachedCategory): string =>
  `${accountId}|${kind}|${id}`;

/** The query without the words past the limit: ranks compare only between answers to the same ones. */
function firstWords(q: string): string {
  const words = foldWords(q);
  const { maxWords } = CACHED_SEARCH;
  return words.length > maxWords ? words.slice(0, maxWords).join(' ') : q;
}

/** The best matches first, an item of several categories once. */
function best(found: Found[], limit: number): Found[] {
  const seen = new Set<string>();
  return found
    .sort((a, b) => a.rank - b.rank || (b.item.addedAt ?? 0) - (a.item.addedAt ?? 0))
    .filter(({ item: { id } }) => {
      const isNew = seen.size < limit && !seen.has(id);
      if (isNew) seen.add(id);
      return isNew;
    });
}

/** The tags of its categories, and those a film's or a series' clean title took off, as in a list. */
function tagsOf(item: ItemSummary, byCategory: ReadonlyMap<string, readonly LangTag[]>): LangTag[] {
  const { kind, name, title, year, categoryIds } = item;
  const isRaw = kind === 'live' || name === title;
  const tags = new Set(isRaw ? [] : cleanTitle(name, year).langTags);
  for (const id of categoryIds) for (const tag of byCategory.get(id) ?? []) tags.add(tag);
  return LANG_TAGS.filter((tag) => tags.has(tag));
}

export function createCachedSearch({ clock, log }: CachedSearchDeps): CachedSearch {
  const prepared = new Map<string, Prepared>();
  const reads = new Set<Promise<void>>();
  let lastTurn: Promise<unknown> = Promise.resolve();
  let calls = 0;
  let stopLettingGo = noop;

  const pause = (): Promise<void> => new Promise((resolve) => void clock.after(0, resolve));

  /** Runs `work` after the turns before it, once the worker has done what else has arrived. */
  function turn<T>(signal: AbortSignal | undefined, work: () => T | Promise<T>): Promise<T> {
    const throwIfAborted = (): void => {
      if (signal?.aborted === true) throw fail('UNKNOWN', 'search');
    };
    const mine = lastTurn.then(async () => {
      throwIfAborted();
      await pause();
      while (reads.size > 0) {
        await Promise.all(reads);
        // Its answer leaves first.
        await pause();
      }
      throwIfAborted();
      return work();
    });
    lastTurn = mine.then(noop, noop);
    return mine;
  }

  /**
   * The account's cached categories, the last opened first. What was prepared of one that is gone, or
   * has changed since, goes.
   */
  async function listsOf(
    { accountId, cache }: SearchedAccount,
    kinds: SearchRequest['kinds'],
  ): Promise<CachedCategory[]> {
    const lists = await cache.lists();
    const now = new Map(lists.map((list) => [keyOf(accountId, list), list]));
    for (const [key, category] of prepared) {
      if (category.accountId !== accountId) continue;
      const list = now.get(key);
      if (list?.hash === category.hash) category.lastUsedAt = list.lastUsedAt;
      else prepared.delete(key);
    }
    return lists.filter(({ kind }) => kinds.includes(kind)).sort(newestFirst);
  }

  /** Whether the categories opened since this one leave room for it. */
  function hasRoom(key: string, { lastUsedAt }: CachedCategory): boolean {
    let items = prepared.get(key)?.count ?? 1;
    for (const [other, category] of prepared) {
      if (other !== key && category.lastUsedAt >= lastUsedAt) items += category.count;
    }
    return items <= CACHED_SEARCH.maxItems;
  }

  /** Lets go of the categories opened longest ago, past the limit. False when `added` is one. */
  function makeRoom(added: Prepared): boolean {
    let items = 0;
    for (const category of [...prepared.values()].sort(newestFirst)) {
      items += category.count;
      if (items > CACHED_SEARCH.maxItems) category.held = undefined;
    }
    return added.held !== undefined;
  }

  /**
   * Makes the rows of the next items, `itemsPerPart` at most, and takes the categories that have all
   * theirs off `todo.lists`. False when nothing is left to do: what is still listed has no room.
   */
  async function prepareMore({ accountId, cache }: SearchedAccount, todo: Todo): Promise<boolean> {
    const { lists } = todo;
    const { itemsPerPart, maxItems } = CACHED_SEARCH;
    let made = 0;
    for (let list = lists[0]; list !== undefined; list = lists[0]) {
      const key = keyOf(accountId, list);
      let held = prepared.get(key)?.held;
      if (held === undefined) {
        if (!hasRoom(key, list)) return false;
        const from = await cache.items(list.kind, list.id);
        if (from !== undefined) {
          const { items, ...rest } = from;
          const waiting = items.slice(0, maxItems);
          const { length: count } = waiting;
          const category: Prepared = { ...list, accountId, count, held: undefined };
          held = category.held = { ...rest, waiting, parts: [] };
          prepared.set(key, category);
          if (!makeRoom(category)) return false;
          // Reading a large one took about as long as a part.
          if (count > itemsPerPart) return true;
        }
      }
      while (held !== undefined && held.waiting.length > 0) {
        if (made > 0 && made + held.waiting.length > itemsPerPart) return true;
        const stored = held.waiting.splice(0, itemsPerPart);
        const items = held.titled?.(stored) ?? stored;
        const { kind } = list;
        const search = createSearchEngine(items.map((item) => searchRowOf(kind, item)));
        held.parts.push({ kind, items, search });
        made += items.length;
        todo.made += items.length;
      }
      lists.shift();
    }
    return false;
  }

  async function answer(
    account: SearchedAccount,
    request: SearchRequest,
    signal: AbortSignal | undefined,
  ): Promise<SearchResults> {
    const { kinds, limitPerKind } = request;
    const start = clock.monotonic();
    const todo: Todo = { lists: [], made: 0 };
    let isMore = await turn(signal, async () => {
      todo.lists = await listsOf(account, kinds);
      return prepareMore(account, todo);
    });
    while (isMore) isMore = await turn(signal, () => prepareMore(account, todo));
    if (todo.made > 0) {
      const ms = Math.round(clock.monotonic() - start);
      log.info('search: cached categories prepared', {
        ms,
        items: todo.made,
        left: todo.lists.length,
      });
    }

    const own = [...prepared.values()].filter(
      ({ accountId, kind }) => accountId === account.accountId && kinds.includes(kind),
    );
    const parts = own.sort(newestFirst).flatMap(({ held }) => held?.parts ?? []);
    const found: Record<CatalogueKind, Found[]> = { live: [], movie: [], series: [] };
    const q = firstWords(request.q);
    let next = foldWords(q).length === 0 ? parts.length : 0;
    while (next < parts.length) {
      await turn(signal, () => {
        const end = clock.monotonic() + CACHED_SEARCH.sliceMs;
        do {
          const { kind, items, search } = parts[next] as Part;
          for (const { at, rank } of search({ ...request, q, kinds: [kind] })[kind] ?? []) {
            found[kind].push({ item: items[at] as ItemSummary, rank });
          }
          next += 1;
        } while (next < parts.length && clock.monotonic() < end);
      });
    }

    const groups: Partial<Record<CatalogueKind, SearchHit[]>> = {};
    for (const kind of kinds) {
      const hits = best(found[kind], limitPerKind);
      const categories = hits.length === 0 ? [] : await account.cache.categories(kind);
      const tags = new Map(categories.map(({ id, langTags }) => [id, langTags]));
      groups[kind] = hits.map(({ item, rank }) => ({
        ...item,
        langTags: tagsOf(item, tags),
        rank,
      }));
    }
    return { scope: 'cached-only', groups };
  }

  return {
    async search(account, request, signal) {
      calls += 1;
      stopLettingGo();
      try {
        return await answer(account, request, signal);
      } catch (caught) {
        throw new AppFailure({ ...toAppError(caught, 'search'), op: 'search' });
      } finally {
        calls -= 1;
        if (calls === 0) {
          stopLettingGo = clock.after(CACHED_SEARCH.keepMs, () => prepared.clear());
        }
      }
    },

    after(reading) {
      const over = reading.then(noop, noop);
      reads.add(over);
      void over.then(() => reads.delete(over));
    },

    forget(accountId) {
      for (const [key, category] of prepared) {
        if (accountId === undefined || category.accountId === accountId) prepared.delete(key);
      }
    },
  };
}
