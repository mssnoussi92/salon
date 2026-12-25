// The SourceFinder (CORE-19c, CORE-21; ADR-0020 §1.3, §1.5, §2.4, §2.5): for the item the person chose (a
// channel, a film or an episode), its copies in the household's other saved accounts, each with
// how sure it is. Main thread, over the compact items the data runtime returns anyway.
//
// - Who is looked at (§1.5, OD-15 item 3): every saved account in saved order but the origin's and
//   `exclude`. One whose last status is expired, banned or disabled, or whose countdown ran out, is
//   `skipped`; `unknown` is looked at (OD-10). No secrets (STORAGE_LOST from the pool): `skipped`,
//   logged once per page.
// - The bound (§2.4, non-negotiable 5): for a film, a series or an episode, one question to the index
//   that the home server has of each account (by-title.ts, CORE-21), all of them before any provider.
//   One that is up to date and knows no copy has answered for its whole account. The others are looked
//   in under a `lookup` hold: their category list of the kind and, without an index's answer or when an
//   old one knows no copy, at most `maxCategoriesPerAccount` categories whose key equals one of the
//   origin's categories' keys, one at a time, through the byte guard. For an episode, then the best
//   matched series' detail and the episode at the same season and number, never by its title. Never
//   another category, never `listAllItems`, never a build (OD-23, OD-27).
// - Who answers, and when (CORE-21b): `servers` servers side by side, one account at a time on each
//   (server-lanes.ts), those whose index has the film first, the ones on a server that has just refused
//   it (`refused`), or that didn't answer the last time, last. Every request is sent once and waits
//   `answerMs`; a saved list that is old is asked for again first. An account that keeps others waiting
//   for `lateMs` is left, and asked once more after them. Two silent accounts, and nobody else on their
//   server answered: the server is down, its other accounts aren't asked.
// - An index and saved lists know the films of an account that is dead too. So in a lookup that nobody
//   asked for (`skipSilent`), a copy counts once its account has answered within `freshMs`.
// - Nothing found, and no index that is up to date has said so with a whole answer: `partly`, because
//   the account may have a copy all the same. So always for a channel, which asks no index.
// - What the account's library hides (US-63; its adult switch, US-49) is no source: a category it
//   hides isn't read, whatever the view (CORE-20).
// - A film or a series that its raw name doesn't match is read as the cards read it, by the title
//   the lists show: `Larkhollow [FR] (2021)` is `Larkhollow (2021)` (CORE-20). What the raw name
//   matches keeps its level.
// - The origin's side: its account's category list of the kind (and for an episode its series'
//   detail), cached by the screen it came from, under a `lookup` hold too; read once per run, and
//   only when an account needs a lookup. When it doesn't come, the film's own name says what to look for.
// - `first` (automatic) ends `betterMs` after the first exact candidate, so that a better one may come,
//   or at once when that one was known already; the accounts it never reached stay `waiting`. `all` (Ask
//   me, the list): every account gets its row.
// - The memory (§2.5): found, not found and too large, per account and origin, in memory only (never
//   IndexedDB): at most `maxResults`, the oldest dropped first, for `resultTtlMs`, unless a
//   `changed` revalidation of that account's lists of the kind comes first, its library's choices
//   change, or (no sure copy found) it has another index now. Nothing found although it had an index,
//   and not for sure: not kept, so the next lookup asks it again. `forget` drops an account's.
//   Category keys are memoised per account, kind and list.
// - An account that didn't answer, or refused (`SILENT_CODES`), isn't asked again for `silentMs` by a
//   lookup that nobody asked for (`skipSilent`), counted from the end of the one that asked it: its row
//   is that failure. An answer, or a newer check that says Active, ends it.
// - The signal (a zap, Back, a newer play) aborts every request of the run and nothing is asked
//   after it; the rows still looking go back to `waiting`; `done` never rejects.
// - Logs carry kinds, modes, counts and codes: never an AccountId, a nickname, a host or a name.
import {
  categoryKeyOf,
  fail,
  itemFactsOf,
  itemKeyOf,
  MATCH_LEVELS,
  MATCHING_RULES,
  titleFactsOf,
  toAppError,
  type AccountId,
  type AppError,
  type CatalogueKind,
  type Category,
  type CategoryMatchKey,
  type ItemSummary,
  type LibraryKey,
  type OperationId,
  type SourceKey,
} from '../../domain/index.ts';
import type { Cached, LoadOpts, Revalidated } from '../../data/index.ts';
import { writable, type Unsubscribe } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { AccountView } from '../accounts/types.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import {
  askIndex,
  matchesIn,
  ranked,
  type Match,
  type OriginFacts,
  type TitleHits,
} from './by-title.ts';
import { episodeItem } from './episode-item.ts';
import { FINDER_LIMITS, SILENT_CODES } from './limits.ts';
import { linked } from './linked.ts';
import { isSameList } from './same-list.ts';
import { inServerLanes } from './server-lanes.ts';
import { categoriesShown, isAdult, itemsShown } from './shown.ts';
import { outOf } from './taking-part.ts';
import type {
  AccountSearch,
  FindOpts,
  FindOrigin,
  FindRun,
  SessionHold,
  SourceCandidate,
  SourceFinder,
  SourceFinderDeps,
} from './types.ts';

/** An answer the memory keeps: what the account holds, as far as the bound lets it see. */
type Answer = Extract<AccountSearch, { readonly state: 'found' | 'not-found' | 'too-large' }>;
type NoSecrets = Extract<AccountSearch, { readonly state: 'skipped' }>;

interface Remembered {
  /** The account looked in. */
  readonly target: AccountId;
  /** The origin's account. */
  readonly origin: AccountId;
  /** The lists it read (an episode's: the series lists). */
  readonly kind: CatalogueKind;
  readonly answer: Answer;
  /** The choices it was looked in with: other ones, and it is looked in again. */
  readonly choices: ContentLanguageState | null;
  /** The index the account had (`indexOf`). */
  readonly index: string;
  /** Monotonic ms. */
  readonly at: number;
}

/** An account that didn't answer, or refused. */
interface Silence {
  readonly error: AppError;
  /** Monotonic ms. */
  readonly until: number;
  /** The account's last answered check then: a newer one that says Active ends it. */
  readonly checkedAt: number;
}

/** One account's category keys of one kind, as last read. */
interface KeyMemo {
  readonly list: Cached<Category[]>;
  readonly keys: ReadonlyMap<string, CategoryMatchKey | null>;
}

const waiting = (accountId: AccountId): AccountSearch => ({ state: 'waiting', accountId });

/** An episode is looked for in the series lists. */
const kindOf = (origin: FindOrigin): CatalogueKind =>
  origin.item.kind === 'episode' ? 'series' : origin.item.kind;

/** The memory's key of an origin: its account, its item and, for an episode, its place. */
function originKeyOf({ accountId, item, episode }: FindOrigin): string {
  const place =
    episode === undefined
      ? ''
      : `|${episode.seriesId}|${String(episode.season)}|${String(episode.number)}`;
  return `${accountId}|${item.kind}|${item.id}${place}`;
}

/** What a run looks in an account with, read before anything is asked of it. */
interface Terms {
  readonly choices: ContentLanguageState | null;
  readonly index: string;
}

const levelOf = (match: Match): number => MATCH_LEVELS.indexOf(match.level);

/** The best copy of the account is the origin's for sure: another index finds no better one. */
const isSure = (answer: Answer): boolean =>
  answer.state === 'found' && answer.candidates[0]?.level === 'exact';

export function createSourceFinder(deps: SourceFinderDeps): SourceFinder {
  const { pool, data, accounts, clock, log } = deps;
  const limits = { ...FINDER_LIMITS, ...deps.limits };
  const rules = deps.rules ?? MATCHING_RULES;
  /** By account looked in and origin; the Map's order is the age order. */
  const memory = new Map<string, Remembered>();
  /** By account and kind. */
  const keyMemo = new Map<string, KeyMemo>();
  const watching = new Map<AccountId, Unsubscribe>();
  const silences = new Map<AccountId, Silence>();
  /** When an account last answered, monotonic ms. */
  const heard = new Map<AccountId, number>();
  /** Those that didn't answer, or kept the others waiting, the last time: they go last. */
  const late = new Set<AccountId>();
  /** Accounts whose missing secrets were logged in this page. */
  const noSecretsLogged = new Set<AccountId>();

  const serverOf = (id: AccountId): SourceKey | undefined => deps.account(id)?.sourceKey;
  const viewOf = (id: AccountId): AccountView | undefined =>
    accounts.get().find((view) => view.id === id);

  /** What the account's library shows. */
  const choicesOf = (id: AccountId): ReturnType<NonNullable<typeof deps.choices>> => {
    const libraryKey = deps.account(id)?.libraryKey;
    return libraryKey === undefined ? null : (deps.choices?.(libraryKey) ?? null);
  };

  /** The index the account would be asked in, as one word; '': it has none, or a channel is wanted. */
  function indexOf(id: AccountId, kind: CatalogueKind): string {
    const ref = kind === 'live' ? null : (deps.index?.refOf(id) ?? null);
    return ref === null ? '' : `${ref.indexId}|${String(ref.builtAt)}`;
  }

  function recall(key: string): Remembered | undefined {
    const entry = memory.get(key);
    if (entry === undefined) return undefined;
    const { target, kind, answer, choices, index, at } = entry;
    if (
      clock.monotonic() - at < limits.resultTtlMs &&
      choices === (choicesOf(target)?.state.get() ?? null) &&
      (isSure(answer) || index === indexOf(target, kind))
    ) {
      return entry;
    }
    memory.delete(key);
    return undefined;
  }

  /** The failure of an account that is left alone for now, else undefined. */
  function silenceOf(id: AccountId): AppError | undefined {
    const silence = silences.get(id);
    if (silence === undefined) return undefined;
    const status = viewOf(id)?.status;
    const isBack = status?.state === 'active' && status.checkedAt > silence.checkedAt;
    if (!isBack && clock.monotonic() < silence.until) return silence.error;
    silences.delete(id);
    return undefined;
  }

  const isAlive = (id: AccountId): boolean => {
    const at = heard.get(id);
    return at !== undefined && clock.monotonic() - at < limits.freshMs;
  };

  /** `read`'s answer, within `ms`: past them its account doesn't answer. */
  async function inTime<T>(
    ms: number,
    op: OperationId,
    within: AbortSignal,
    read: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const limit = new AbortController();
    const cancel = clock.after(ms, () => limit.abort());
    const both = linked([within, limit.signal]);
    try {
      return await read(both.signal);
    } catch (caught) {
      if (limit.signal.aborted && !within.aborted) throw fail('PROVIDER_UNREACHABLE', op);
      throw caught;
    } finally {
      cancel();
      both.unlink();
    }
  }

  function remember(key: string, entry: Remembered): void {
    memory.delete(key);
    memory.set(key, entry);
    for (const oldest of memory.keys()) {
      if (memory.size <= limits.maxResults) return;
      memory.delete(oldest);
    }
  }

  function dropWhere(gone: (entry: Remembered) => boolean): void {
    for (const [key, entry] of memory) if (gone(entry)) memory.delete(key);
  }

  /** A `changed` revalidation of an account's lists of a kind: its results of that kind go. */
  function revalidated(id: AccountId, { ref, changed }: Revalidated): void {
    if (!changed) return;
    const kind =
      ref.store === 'categories' || ref.store === 'items'
        ? ref.kind
        : ref.store === 'series-detail'
          ? 'series'
          : null;
    if (kind === null) return;
    dropWhere((entry) => entry.kind === kind && (entry.target === id || entry.origin === id));
  }

  /** Listens to the account's revalidations again: its session may have opened anew. */
  function watch(id: AccountId): void {
    watching.get(id)?.();
    watching.set(
      id,
      data.catalogue(id).onRevalidated((event) => revalidated(id, event)),
    );
  }

  function forget(accountId?: AccountId): void {
    if (accountId === undefined) {
      silences.clear();
      heard.clear();
      late.clear();
      memory.clear();
      keyMemo.clear();
      for (const stop of watching.values()) stop();
      watching.clear();
      return;
    }
    silences.delete(accountId);
    heard.delete(accountId);
    late.delete(accountId);
    dropWhere((entry) => entry.target === accountId || entry.origin === accountId);
    for (const at of [...keyMemo.keys()]) if (at.startsWith(`${accountId}|`)) keyMemo.delete(at);
    watching.get(accountId)?.();
    watching.delete(accountId);
  }

  /** The category keys of a list, computed once per account, kind and list. */
  function keysOf(
    id: AccountId,
    kind: CatalogueKind,
    list: Cached<Category[]>,
  ): ReadonlyMap<string, CategoryMatchKey | null> {
    const at = `${id}|${kind}`;
    const memo = keyMemo.get(at);
    if (memo !== undefined && isSameList(memo.list, list)) return memo.keys;
    const keys = new Map(
      list.data.map((category) => [category.id, categoryKeyOf(category, rules)]),
    );
    keyMemo.set(at, { list, keys });
    return keys;
  }

  /** The origin's keys and facts, from its account's cached lists (and its series' detail). */
  async function readOrigin(
    origin: FindOrigin,
    kind: CatalogueKind,
    load: LoadOpts,
  ): Promise<OriginFacts> {
    const hold = await pool.hold(origin.accountId, 'lookup', 'load-categories');
    try {
      watch(origin.accountId);
      const catalogue = data.catalogue(origin.accountId);
      let item: ItemSummary | undefined = origin.item;
      if (origin.episode !== undefined) {
        item = (await catalogue.seriesDetail(origin.episode.seriesId, load)).data.summary;
        if (item === undefined) return { keys: new Set(), facts: null, title: null, adult: false };
        if (item.categoryIds.length === 0) item = { ...item, categoryIds: origin.item.categoryIds };
      }
      const list = await catalogue.categories(kind, load);
      const keys = keysOf(origin.accountId, kind, list);
      const own: Category[] = [];
      for (const id of item.categoryIds) {
        const category = list.data.find((candidate) => candidate.id === id);
        if (category !== undefined) own.push(category);
      }
      const originKeys = new Set<CategoryMatchKey>();
      for (const category of own) {
        const key = keys.get(category.id);
        if (key !== undefined && key !== null) originKeys.add(key);
      }
      const tags = own[0]?.langTags ?? [];
      return {
        keys: originKeys,
        facts: itemFactsOf(item, tags, rules),
        title: kind === 'live' ? null : titleFactsOf(item, tags, rules),
        adult: item.adult === true || own.some(isAdult),
      };
    } finally {
      hold.release();
    }
  }

  function find(origin: FindOrigin, o: FindOpts): FindRun {
    const { mode, signal } = o;
    const startedAt = clock.monotonic();
    const load: LoadOpts = { priority: o.priority ?? 'visible', answerWithinMs: limits.answerMs };
    const kind = kindOf(origin);
    const originKey = originKeyOf(origin);
    const exclude = o.exclude ?? [];
    const rows = [...accounts.get()]
      .sort((a, b) => a.order - b.order)
      .filter((view) => view.id !== origin.accountId && !exclude.includes(view.id))
      .map((view): AccountSearch => {
        const why = outOf(view);
        return why === null ? waiting(view.id) : { state: 'skipped', accountId: view.id, why };
      });
    const results = writable<readonly AccountSearch[]>(rows);

    /** `first`: what it found is good enough. */
    const enough = new AbortController();
    const over = linked([signal, enough.signal]);
    const isOver = (): boolean => over.signal.aborted;
    let stopTimer = (): void => undefined;
    let isTimed = false;

    const refused = new Set((o.refused ?? []).map(serverOf));
    const terms = new Map<AccountId, Terms>();
    /** What the indexes answered, and whether they are up to date. */
    const titles = new Map<AccountId, TitleHits & { readonly isNew: boolean }>();
    /** Copies from the memory, whose accounts have to answer before they count. */
    const unproven = new Map<AccountId, Answer>();
    /** Accounts that have answered here, from the network. */
    const answered = new Set<AccountId>();
    /** Accounts whose turn came here. */
    const taken = new Set<AccountId>();
    /** Accounts whose index has said, before their turn, that they have no copy. */
    const settled = new Set<AccountId>();
    const silent = new Map<AccountId, Silence>();
    /** By server: who was silent here, and whether one of them was given all its time. */
    const quiet = new Map<
      SourceKey | undefined,
      { readonly ids: ReadonlySet<AccountId>; readonly isSure: boolean }
    >();
    let fromMemory = 0;
    let byIndex = 0;

    /** `isWhole`: the whole account was looked at. */
    const missing = (accountId: AccountId, isWhole: boolean): Answer =>
      isWhole ? { state: 'not-found', accountId } : { state: 'not-found', accountId, partly: true };

    function show(row: AccountSearch): void {
      results.update((list) => list.map((old) => (old.accountId === row.accountId ? row : old)));
      if (mode !== 'first' || isTimed || row.state !== 'found' || !isSure(row)) return;
      isTimed = true;
      stopTimer = clock.after(limits.betterMs, () => enough.abort());
    }

    function keep(id: AccountId, answer: Answer): void {
      const { choices, index } = terms.get(id) ?? { choices: null, index: '' };
      // It has an index that didn't answer, or that is old: worth asking again the next time.
      if (index !== '' && answer.state === 'not-found' && answer.partly === true) return;
      const at = clock.monotonic();
      const entry = { target: id, origin: origin.accountId, kind, answer, choices, index, at };
      remember(`${id}|${originKey}`, entry);
    }

    function goneQuiet(id: AccountId, isSure: boolean): void {
      late.add(id);
      heard.delete(id);
      const before = quiet.get(serverOf(id));
      quiet.set(serverOf(id), {
        ids: new Set([...(before?.ids ?? []), id]),
        isSure: isSure || before?.isSure === true,
      });
    }

    const isDown = (server: SourceKey | undefined): boolean => {
      const on = quiet.get(server);
      if (on === undefined || !on.isSure || on.ids.size < 2) return false;
      return ![...answered].some((id) => serverOf(id) === server);
    };

    function failed(id: AccountId, error: AppError): void {
      if (SILENT_CODES.includes(error.code)) {
        if (error.code === 'PROVIDER_UNREACHABLE') goneQuiet(id, true);
        const until = clock.monotonic() + limits.silentMs;
        const silence = { error, until, checkedAt: viewOf(id)?.status.checkedAt ?? 0 };
        silent.set(id, silence);
        silences.set(id, silence);
      }
      show({ state: 'failed', accountId: id, error });
    }

    /** One answer of an account, once, and what it says of the account. */
    async function ask<T>(
      id: AccountId,
      op: OperationId,
      within: AbortSignal,
      read: (o: LoadOpts) => Promise<Cached<T>>,
      forceRefresh: boolean,
    ): Promise<Cached<T>> {
      const answer = await inTime(limits.answerMs, op, within, (limited) =>
        read({ ...load, signal: limited, ...(forceRefresh ? { forceRefresh } : {}) }),
      );
      const age = Math.abs(clock.now() - answer.fetchedAt);
      if (answer.origin === 'network') {
        answered.add(id);
        late.delete(id);
        heard.set(id, clock.monotonic());
      } else if (age < limits.freshMs && !silences.has(id)) {
        heard.set(id, clock.monotonic() - age);
      }
      return answer;
    }

    /** A list of the account. An old one is asked for again: nothing is refreshed behind a look. */
    async function listOf<T>(
      id: AccountId,
      op: OperationId,
      within: AbortSignal,
      read: (o: LoadOpts) => Promise<Cached<T>>,
    ): Promise<Cached<T>> {
      const saved = await ask(id, op, within, read, false);
      if (!saved.stale) return saved;
      try {
        return await ask(id, op, within, read, true);
      } catch (caught) {
        if (toAppError(caught, op).code === 'CATEGORY_TOO_LARGE') return saved;
        throw caught;
      }
    }

    /** What is known of the account says nothing of today: it has to have answered. */
    async function prove(id: AccountId, within: AbortSignal): Promise<void> {
      if (o.skipSilent !== true || isAlive(id)) return;
      await ask(id, 'load-categories', within, (q) => data.catalogue(id).categories(kind, q), true);
    }

    /** The categories named as the origin's are, under the bound. */
    async function byCategories(
      id: AccountId,
      wanted: OriginFacts,
      list: Cached<Category[]>,
      choices: ContentLanguageState | null,
      within: AbortSignal,
    ): Promise<readonly Match[] | 'too-large'> {
      if (wanted.keys.size === 0) return [];
      const keyOf = keysOf(id, kind, list);
      const isShown = choices === null ? null : categoriesShown(choices, kind, list.data);
      const matching = list.data
        .filter((category) => {
          const key = keyOf.get(category.id);
          if (key === undefined || key === null || !wanted.keys.has(key)) return false;
          return isShown === null || isShown(category);
        })
        .slice(0, limits.maxCategoriesPerAccount);

      const found: Match[] = [];
      for (const category of matching) {
        let items: Cached<ItemSummary[]>;
        try {
          items = await listOf(id, 'load-category', within, (q) =>
            data.catalogue(id).items(kind, category.id, q),
          );
        } catch (caught) {
          if (within.aborted || toAppError(caught, 'load-category').code !== 'CATEGORY_TOO_LARGE') {
            throw caught;
          }
          // Its next category is not tried; copies already found are still worth playing.
          if (found.length === 0) return 'too-large';
          break;
        }
        const shown = choices === null ? items.data : itemsShown(choices, category, items.data);
        const tagsOf = (): Category['langTags'] => category.langTags;
        for (const match of ranked(wanted, shown, tagsOf, rules, () => true)) {
          if (!found.some(({ item }) => item.id === match.item.id)) found.push(match);
        }
      }
      return found;
    }

    /** What the index said, else its categories, under the bound; throws an account's failure. */
    async function search(
      id: AccountId,
      wanted: OriginFacts,
      within: AbortSignal,
    ): Promise<Answer> {
      const list = await listOf(id, 'load-categories', within, (q) =>
        data.catalogue(id).categories(kind, q),
      );
      const account = deps.account(id);
      if (account === undefined) throw fail('UNKNOWN', 'load-categories');
      const choices = terms.get(id)?.choices ?? null;

      let found: readonly Match[] | null = null;
      let isWhole = false;
      const known = titles.get(id);
      if (known !== undefined && choices !== null) {
        const isAlike = ({ categoryIds }: ItemSummary): boolean =>
          categoryIds.some((categoryId) => {
            const key = keysOf(id, kind, list).get(categoryId);
            return key !== undefined && key !== null && wanted.keys.has(key);
          });
        const question = { account, kind, wanted, choices, rules };
        const answer = matchesIn(question, known, list.data, isAlike);
        found = answer.matches;
        isWhole = answer.isAll && known.isNew;
      }
      if (found === null || (found.length === 0 && !isWhole)) {
        const read = await byCategories(id, wanted, list, choices, within);
        if (read === 'too-large') return { state: 'too-large', accountId: id };
        found = read;
      }

      const { libraryKey } = account;
      // Best level first, then the order they came in, across both categories (a stable sort).
      const best = [...found].sort((a, b) => levelOf(a) - levelOf(b));
      const candidates =
        origin.episode === undefined
          ? best.map((match): SourceCandidate => ({
              accountId: id,
              item: match.item,
              itemKey: itemKeyOf(libraryKey, match.item.kind, match.item.id),
              level: match.level,
              langHint: match.langHint,
            }))
          : await episodeCandidates(id, best[0], origin.episode, libraryKey, within);
      // An episode is looked for in the best series only: another one that matches may have it.
      if (candidates.length === 0) return missing(id, isWhole && best.length < 2);
      await prove(id, within);
      return { state: 'found', accountId: id, candidates };
    }

    /** The best matched series' detail (one request, cached 24 h), and the episode at its place. */
    async function episodeCandidates(
      id: AccountId,
      series: Match | undefined,
      place: NonNullable<FindOrigin['episode']>,
      libraryKey: LibraryKey,
      within: AbortSignal,
    ): Promise<SourceCandidate[]> {
      if (series === undefined) return [];
      const detail = await listOf(id, 'load-detail', within, (q) =>
        data.catalogue(id).seriesDetail(series.item.id, q),
      );
      const episode = detail.data.episodes.find(
        (candidate) => candidate.season === place.season && candidate.number === place.number,
      );
      if (episode === undefined) return [];
      return [
        {
          accountId: id,
          item: episodeItem(series.item, episode),
          itemKey: itemKeyOf(libraryKey, 'episode', episode.id),
          level: series.level,
          langHint: series.langHint,
          seriesId: series.item.id,
        },
      ];
    }

    /** One account, under its own `lookup` hold; a session dropped under it is held again once. */
    async function lookIn(
      id: AccountId,
      wanted: OriginFacts,
      aside: AbortSignal,
    ): Promise<Answer | NoSecrets> {
      for (let tries = 0; ; tries += 1) {
        let hold: SessionHold;
        try {
          hold = await pool.hold(id, 'lookup', 'load-categories');
        } catch (caught) {
          const failure = failAs(caught, 'load-categories');
          if (failure.error.code !== 'STORAGE_LOST') throw failure;
          if (!noSecretsLogged.has(id)) {
            noSecretsLogged.add(id);
            log.warn('finder: an account has no secrets', { code: 'STORAGE_LOST' });
          }
          return { state: 'skipped', accountId: id, why: 'no-secrets' };
        }
        const within = linked([over.signal, aside, hold.ended]);
        try {
          if (within.signal.aborted) throw fail('UNKNOWN', 'load-categories');
          watch(id);
          const known = unproven.get(id);
          if (known === undefined) return await search(id, wanted, within.signal);
          await prove(id, within.signal);
          return known;
        } catch (caught) {
          if (isOver() || aside.aborted || !hold.ended.aborted || tries > 0) throw caught;
          // Removed or replaced under the lookup: its results go; a removed one then fails UNKNOWN.
          forget(id);
          unproven.delete(id);
        } finally {
          within.unlink();
          hold.release();
        }
      }
    }

    async function look(
      id: AccountId,
      wanted: OriginFacts,
      isAwaited: () => boolean,
    ): Promise<'done' | 'later'> {
      if (settled.has(id)) return 'done';
      taken.add(id);
      if (isDown(serverOf(id))) {
        failed(id, fail('PROVIDER_UNREACHABLE', 'load-categories').error);
        return 'done';
      }
      const level = titles.get(id)?.level ?? null;
      if (level === null && wanted.keys.size === 0 && !unproven.has(id)) {
        // Nothing to look for in its categories.
        show(missing(id, false));
        return 'done';
      }
      show({ state: 'looking', accountId: id });
      const aside = new AbortController();
      const cancel = clock.after(limits.lateMs, () => {
        if (!answered.has(id) && isAwaited()) aside.abort();
      });
      try {
        const answer = await lookIn(id, wanted, aside.signal);
        if (isOver()) {
          show(waiting(id));
          return 'done';
        }
        silences.delete(id);
        if (answer.state !== 'skipped') keep(id, answer);
        show(answer);
      } catch (caught) {
        const error = toAppError(caught, 'load-categories');
        if (isOver() || aside.signal.aborted) {
          show(waiting(id));
          if (isOver()) return 'done';
          goneQuiet(id, false);
          return 'later';
        }
        log.warn('finder: lookup failed', { kind, code: error.code, op: error.op });
        failed(id, error);
      } finally {
        cancel();
      }
      return 'done';
    }

    /** What the memory says of the account, or its silence; false: it has to be looked in. */
    function isKnown(id: AccountId): boolean {
      const silence = o.skipSilent === true ? silenceOf(id) : undefined;
      if (silence !== undefined) {
        show({ state: 'failed', accountId: id, error: silence });
        return true;
      }
      const entry = recall(`${id}|${originKey}`);
      if (entry === undefined) return false;
      const { answer } = entry;
      if (answer.state === 'found' && o.skipSilent === true && !isAlive(id)) {
        unproven.set(id, answer);
        return false;
      }
      fromMemory += 1;
      show(answer);
      return true;
    }

    /** What to look for. Without its account's lists, what the film's own name says. */
    async function wantedOf(isIndexed: boolean): Promise<OriginFacts> {
      const ms = isIndexed ? limits.lateMs : limits.answerMs;
      try {
        return await inTime(ms, 'load-categories', over.signal, (limited) =>
          readOrigin(origin, kind, { ...load, signal: limited }),
        );
      } catch (caught) {
        const { item, episode } = origin;
        if (isOver() || episode !== undefined) throw caught;
        log.warn('finder: the list of what failed was not read', {
          code: toAppError(caught, 'load-categories').code,
        });
        return {
          keys: new Set(),
          facts: itemFactsOf(item, [], rules),
          title: kind === 'live' ? null : titleFactsOf(item, [], rules),
          adult: item.adult === true,
        };
      }
    }

    /** Every account's index, together; the providers don't wait for a home server that hangs. */
    async function askIndexes(ids: readonly AccountId[], wanted: OriginFacts): Promise<void> {
      const { index } = deps;
      if (index === undefined || kind === 'live') return;
      const answers = ids.map(async (id) => {
        const [ref, account, choices] = [index.refOf(id), deps.account(id), terms.get(id)?.choices];
        // Nobody can say what to leave out before the library's choices are read.
        if (ref === null || ref === undefined || account === undefined || !choices) return;
        const question = { account, kind, wanted, choices, rules };
        const hits = await askIndex(question, index, over.signal);
        if (hits === null || isOver()) return;
        byIndex += 1;
        const isNew = Math.abs(clock.now() - ref.builtAt) <= SEARCH_LIMITS.indexMaxAgeMs;
        titles.set(id, { ...hits, isNew });
        if (taken.has(id) || !isNew || hits.isCut || hits.level !== null) return;
        settled.add(id);
        const none = missing(id, true);
        keep(id, none);
        show(none);
      });
      let stop = (): void => undefined;
      const patience = new Promise<void>((resolve) => {
        stop = clock.after(limits.indexMs, resolve);
      });
      await Promise.race([Promise.all(answers), patience]);
      stop();
    }

    /** The smaller goes first: another server, one that answers, then what its index says. */
    function rankOf(id: AccountId): number {
      const server = serverOf(id);
      const isDoubtful =
        late.has(id) || quiet.has(server) || (viewOf(id)?.checkError ?? null) !== null;
      const level = unproven.has(id) ? 'exact' : titles.get(id)?.level;
      const byName =
        level === undefined ? 1 : level === null ? 4 : [0, 2, 3][MATCH_LEVELS.indexOf(level)];
      return (refused.has(server) ? 20 : 0) + (isDoubtful ? 10 : 0) + (byName ?? 4);
    }

    async function run(): Promise<void> {
      const waitingIds = rows.filter((row) => row.state === 'waiting').map((row) => row.accountId);
      const ids = waitingIds.filter((id) => !isKnown(id));
      // A sure copy that is known, on another server than the one that failed: nothing to wait for.
      const isGood = (row: AccountSearch): boolean =>
        row.state === 'found' && isSure(row) && !refused.has(serverOf(row.accountId));
      if (mode === 'first' && results.get().some(isGood)) return;
      if (ids.length === 0 || isOver()) return;

      await Promise.all(
        ids.map(async (id) => {
          const library = choicesOf(id);
          if (library !== null) await library.ready();
          terms.set(id, { choices: library?.state.get() ?? null, index: indexOf(id, kind) });
        }),
      );
      let wanted: OriginFacts;
      try {
        wanted = await wantedOf([...terms.values()].some(({ index }) => index !== ''));
      } catch (caught) {
        if (isOver()) return;
        const error = toAppError(caught, 'load-categories');
        log.warn('finder: lookup failed', { kind, code: error.code, op: error.op });
        for (const accountId of ids) show({ state: 'failed', accountId, error });
        return;
      }
      if (wanted.facts === null) {
        for (const id of ids) show(missing(id, false));
        return;
      }
      await askIndexes(
        ids.filter((id) => !unproven.has(id)),
        wanted,
      );
      const lanes = o.playing === true ? limits.serversBesidePicture : limits.servers;
      const lookAt = (id: AccountId, isAwaited: () => boolean) => look(id, wanted, isAwaited);
      await inServerLanes({ ids, lanes, serverOf, rank: rankOf, isOver, look: lookAt });
    }

    function finish(): readonly AccountSearch[] {
      stopTimer();
      over.unlink();
      const final = results.get();
      if (signal?.aborted === true) {
        log.debug('finder: lookup aborted', { mode, kind });
        return final;
      }
      // What was learnt of the accounts lasts from the end of the look: it may have been a long one.
      const now = clock.monotonic();
      for (const id of answered) if (heard.has(id)) heard.set(id, now);
      for (const [id, silence] of silent) {
        if (silences.get(id) === silence)
          silences.set(id, { ...silence, until: now + limits.silentMs });
      }
      const count = (state: AccountSearch['state']): number =>
        final.filter((row) => row.state === state).length;
      log.info('finder: lookup done', {
        mode,
        kind,
        found: count('found'),
        notFound: count('not-found'),
        partly: final.filter((row) => row.state === 'not-found' && row.partly === true).length,
        tooLarge: count('too-large'),
        failed: count('failed'),
        skipped: count('skipped'),
        remembered: fromMemory,
        byIndex,
        tookMs: Math.round(now - startedAt),
      });
      return final;
    }

    return { results, done: run().then(finish, finish) };
  }

  return { find, forget };
}
