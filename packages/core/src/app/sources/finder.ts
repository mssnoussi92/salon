// The SourceFinder (CORE-19c, CORE-21, CORE-21c; ADR-0020 §1.3, §1.5, §2.4, §2.5): for the item the
// person chose (a channel, a film or an episode), its copies in the household's other saved accounts,
// each with how sure it is. Main thread, over the compact items the data runtime returns anyway.
//
// - Who is looked at (§1.5, OD-15 item 3): every saved account in saved order but the origin's and
//   `exclude`. One whose last status is expired, banned or disabled, or whose countdown ran out, is
//   `skipped`; `unknown` is looked at (OD-10). No secrets (STORAGE_LOST from the pool): `skipped`,
//   logged once per page.
// - The bound (§2.4, non-negotiable 5): one question to the index that the home server has of each account
//   (by-title.ts, CORE-21, CORE-21c for a channel), all of them before any provider. One that is up to
//   date and knows no copy has answered for its whole account. The others are looked in under a `lookup`
//   hold: their category list of the kind and, without an index's answer or when one that is old or was
//   cut knows no copy (of a channel, no sure one: its name is short, and many begin with it), at most
//   `maxCategoriesPerAccount` categories whose key equals one of the origin's categories' keys, one at a
//   time, through the byte guard. For an episode, then the best matched series' detail and the episode
//   at the same season and number, never by its title. Never another category, never `listAllItems`,
//   never a build (OD-23, OD-27).
// - One look for an origin, whoever asks for it (CORE-21b): the list that a person opens while a
//   failure's look goes on shows what that one has found and what comes, and the other way round. An
//   account is asked for all who wait for it, and given up when nobody does any more.
// - Who answers, and when (CORE-21b): `servers` servers side by side for the whole finder, one account
//   at a time on each (server-lanes.ts), those whose index has the film first, the ones on a server
//   that has just refused it (`refused`), or that didn't answer the last time, last. Every request is
//   sent once and has `answerMs` to begin to be answered, from when it is really sent (the data
//   runtime counts); then it has a list's usual time, so a slow account comes late, not never. A saved
//   list that is old is asked for again first. An account that keeps others waiting has `lateMs` to
//   begin and `answerMs` in all, then is asked once more after them, whatever the others on its server
//   do: nobody is called silent for them. Those on a server that let a whole turn go by come last.
// - Beside a picture, `serversBesidePicture`. When something starts, what goes on is given up, and
//   asked again once it plays or has failed; a list opened during a start goes on beside it.
// - In one failure (`FindOpts.failure`) an account has its `lateMs`, in one turn or in several that were
//   cut, then its turns come after the others', until one of `answerMs` goes by whole: it isn't asked
//   again. One that is cut ends nothing, so an account that is slow to begin isn't lost by a start.
// - An index and saved lists know the films of an account that is dead too. So in a lookup that nobody
//   asked for (`skipSilent`), a copy counts once its account has answered within `freshMs`.
// - Nothing found, and no index that is up to date has said so with a whole answer: `partly`, because
//   the account may have a copy all the same.
// - What the account's library hides (US-63; its adult switch, US-49) is no source: a category it
//   hides isn't read, whatever the view (CORE-20).
// - A film or a series that its raw name doesn't match is read as the cards read it, by the title
//   the lists show: `Larkhollow [FR] (2021)` is `Larkhollow (2021)` (CORE-20). What the raw name
//   matches keeps its level.
// - The origin's side: its account's category list of the kind (and for an episode its series'
//   detail), cached by the screen it came from, under a `lookup` hold too; read once per run, and
//   only when an account needs a lookup. When it doesn't come, the title's own name says what to look for.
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
  channelFactsOf,
  fail,
  foldWords,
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
import { NO_ANSWER, type Cached, type LoadOpts, type Revalidated } from '../../data/index.ts';
import {
  writable,
  type PlaybackState,
  type RequestPriority,
  type Unsubscribe,
} from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { AccountView } from '../accounts/types.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import {
  askIndex as askTitles,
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
import { createServerLanes, type LaneJob } from './server-lanes.ts';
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
  TitleIndex,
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

/** What a look looks in an account with, read before anything is asked of it. */
interface Terms {
  readonly choices: ContentLanguageState | null;
  readonly index: string;
}

/**
 * What a failure remembers of an account that was asked and hasn't answered (`FindOpts.failure`).
 * `waitedMs`: how long it was waited for; from `lateMs` on its turn comes after the others'. `error`: a
 * whole turn went by, it isn't asked again; `at` in monotonic ms.
 */
type Note = { readonly waitedMs: number } | { readonly error: AppError; readonly at: number };

/** One lookup as it was asked for: its accounts and its rows. Several may wait for the same look. */
interface Caller {
  readonly o: FindOpts;
  /** A copy counts once its account has answered (`FindOpts.skipSilent`). */
  readonly needsProof: boolean;
  /** The accounts it waits for. */
  readonly open: Set<AccountId>;
  /** Copies that are known, whose accounts have to answer before they count. */
  readonly unproven: Map<AccountId, Answer>;
  readonly notes: Map<AccountId, Note>;
  /** Something else starts, since it came. */
  isHeldBack: boolean;
  show(row: AccountSearch): void;
}

/** One account of a look, in the queue or in its turn. */
interface Job extends LaneJob {
  readonly id: AccountId;
  /** What is known of it already: it only has to answer. */
  known: Answer | undefined;
  /** Ends its turn; null: it waits for one. */
  stop: AbortController | null;
  /** How long it has to begin to answer. */
  waitMs: number;
  /** Its turn's start, monotonic ms. */
  since: number;
  /** Stops the time after which its turn goes to those that wait. */
  letGo: Unsubscribe | null;
}

/** What goes on for one origin, for all who wait for it. */
interface Look {
  /** Starts, or joins, the lookup of the accounts it waits for. */
  join(caller: Caller): Promise<void>;
  /** What only this one waited for is given up. */
  leave(caller: Caller): void;
  /** What was said here of an account that has had its turn. */
  answerOf(id: AccountId): AccountSearch | undefined;
  /** Something starts: nothing is asked for those who came before; false: it plays, or failed. */
  holdBack(isHeldBack: boolean): void;
  /** The indexes that have answered. */
  indexes(): number;
}

const writtenOf = ({ name, title }: ItemSummary): readonly string[] =>
  foldWords(`${name} ${title}`);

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
  /** By origin (`originKeyOf`): those that go on. */
  const looks = new Map<string, Look>();
  const failures = new WeakMap<object, Map<AccountId, Note>>();
  /** What the looks go on beside, followed while there is one. */
  let beside: 'start' | 'picture' | null = null;
  let unfollow: Unsubscribe | null = null;
  const lanes = createServerLanes(() =>
    beside === null ? limits.servers : limits.serversBesidePicture,
  );

  const serverOf = (id: AccountId): SourceKey | undefined => deps.account(id)?.sourceKey;
  const viewOf = (id: AccountId): AccountView | undefined =>
    accounts.get().find((view) => view.id === id);

  /** What the account's library shows. */
  const choicesOf = (id: AccountId): ReturnType<NonNullable<typeof deps.choices>> => {
    const libraryKey = deps.account(id)?.libraryKey;
    return libraryKey === undefined ? null : (deps.choices?.(libraryKey) ?? null);
  };

  /** The index the account would be asked in, as one word; '': it has none. */
  function indexOf(id: AccountId): string {
    const ref = deps.index?.refOf(id) ?? null;
    return ref === null ? '' : `${ref.indexId}|${String(ref.builtAt)}`;
  }

  function recall(key: string): Remembered | undefined {
    const entry = memory.get(key);
    if (entry === undefined) return undefined;
    const { target, answer, choices, index, at } = entry;
    if (
      clock.monotonic() - at < limits.resultTtlMs &&
      choices === (choicesOf(target)?.state.get() ?? null) &&
      (isSure(answer) || index === indexOf(target))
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

  /** What a channel says beside its key, by its name and its lists; a film needs none of it. */
  const channelOf = (item: ItemSummary, lists: readonly Category[]): OriginFacts['channel'] =>
    item.kind === 'live'
      ? channelFactsOf(
          item.name,
          lists.map(({ name }) => name),
          rules,
        )
      : null;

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
        if (item === undefined) {
          return {
            keys: new Set(),
            facts: null,
            title: null,
            channel: null,
            written: [],
            adult: false,
          };
        }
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
        channel: channelOf(item, own),
        written: writtenOf(item),
        adult: item.adult === true || own.some(isAdult),
      };
    } finally {
      hold.release();
    }
  }

  /** The one look for an origin, whoever asks for it: a failure, and the list that a person opens. */
  function openLook(origin: FindOrigin, originKey: string, priority: RequestPriority): Look {
    const kind = kindOf(origin);
    const callers = new Set<Caller>();
    /** Nobody looks any more. */
    const over = new AbortController();
    const isOver = (): boolean => over.signal.aborted;
    const jobs = new Map<AccountId, Job>();
    /** What was said of each account, once. */
    const answers = new Map<AccountId, AccountSearch>();
    const terms = new Map<AccountId, Terms>();
    let facts: Promise<OriginFacts> | null = null;
    const indexAsked = new Map<AccountId, Promise<void>>();
    /** What the indexes answered, and whether they are up to date. */
    const titles = new Map<AccountId, TitleHits & { readonly isNew: boolean }>();
    let byIndex = 0;
    /** Accounts that have answered here, from the network. */
    const answered = new Set<AccountId>();
    const silent = new Map<AccountId, Silence>();
    /** Servers here one of whose accounts was slow or cut off, and one of whose let a whole turn go by. */
    const slowOnes = new Set<SourceKey | undefined>();
    const silentOnes = new Set<SourceKey | undefined>();

    const waitingFor = (id: AccountId): readonly Caller[] =>
      [...callers].filter(({ open }) => open.has(id));

    /** `isWhole`: the whole account was looked at. */
    const missing = (accountId: AccountId, isWhole: boolean): Answer =>
      isWhole ? { state: 'not-found', accountId } : { state: 'not-found', accountId, partly: true };

    /** To those that wait for the account; to all but `except`. */
    function tell(row: AccountSearch, except: (caller: Caller) => boolean = () => false): void {
      for (const caller of waitingFor(row.accountId)) if (!except(caller)) caller.show(row);
    }

    function settle(row: AccountSearch): void {
      answers.set(row.accountId, row);
      tell(row);
    }

    function keep(id: AccountId, answer: Answer): void {
      const { choices, index } = terms.get(id) ?? { choices: null, index: '' };
      // It has an index that didn't answer, or that is old: worth asking again the next time.
      if (index !== '' && answer.state === 'not-found' && answer.partly === true) return;
      const at = clock.monotonic();
      const entry = { target: id, origin: origin.accountId, kind, answer, choices, index, at };
      remember(`${id}|${originKey}`, entry);
    }

    function goneQuiet(id: AccountId): void {
      late.add(id);
      heard.delete(id);
      slowOnes.add(serverOf(id));
    }

    /** How long the caller's failure has waited for the account, in vain. */
    function waitedOf({ notes }: Caller, id: AccountId): number {
      const it = notes.get(id);
      return it !== undefined && 'waitedMs' in it ? it.waitedMs : 0;
    }

    /** For the failures that this look is for. */
    function note(id: AccountId, what: Note): void {
      for (const { notes } of waitingFor(id)) notes.set(id, what);
    }

    function failed(id: AccountId, error: AppError): void {
      if (SILENT_CODES.includes(error.code)) {
        note(id, { error, at: clock.monotonic() });
        const isGone = error.code === 'PROVIDER_UNREACHABLE';
        // One that has answered here isn't silent: one of its lists is.
        if (!isGone || !answered.has(id)) {
          if (isGone) goneQuiet(id);
          // One that is refused, or cut off, says nothing of its server: only no answer at all does.
          if (error.details === NO_ANSWER) silentOnes.add(serverOf(id));
          const until = clock.monotonic() + limits.silentMs;
          const silence = { error, until, checkedAt: viewOf(id)?.status.checkedAt ?? 0 };
          silent.set(id, silence);
          silences.set(id, silence);
        }
      }
      settle({ state: 'failed', accountId: id, error });
    }

    /** One answer of an account, once, and what it says of the account. */
    async function ask<T>(
      job: Job,
      within: AbortSignal,
      read: (o: LoadOpts) => Promise<Cached<T>>,
      forceRefresh: boolean,
    ): Promise<Cached<T>> {
      const { id } = job;
      const answer = await read({
        priority,
        signal: within,
        answerWithinMs: answered.has(id) ? limits.answerMs : job.waitMs,
        ...(forceRefresh ? { forceRefresh } : {}),
      });
      const age = Math.abs(clock.now() - answer.fetchedAt);
      if (answer.origin === 'network') {
        answered.add(id);
        silences.delete(id);
        late.delete(id);
        heard.set(id, clock.monotonic());
      } else if (age < limits.freshMs && !silences.has(id)) {
        heard.set(id, clock.monotonic() - age);
      }
      return answer;
    }

    /** A list of the account. An old one is asked for again: nothing is refreshed behind a look. */
    async function listOf<T>(
      job: Job,
      op: OperationId,
      within: AbortSignal,
      read: (o: LoadOpts) => Promise<Cached<T>>,
    ): Promise<Cached<T>> {
      const saved = await ask(job, within, read, false);
      if (!saved.stale) return saved;
      try {
        return await ask(job, within, read, true);
      } catch (caught) {
        if (toAppError(caught, op).code === 'CATEGORY_TOO_LARGE') return saved;
        throw caught;
      }
    }

    /** The categories named as the origin's are, under the bound. */
    async function byCategories(
      job: Job,
      wanted: OriginFacts,
      list: Cached<Category[]>,
      choices: ContentLanguageState | null,
      within: AbortSignal,
    ): Promise<readonly Match[] | 'too-large'> {
      const { id } = job;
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
          items = await listOf(job, 'load-category', within, (q) =>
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
        const lists = { isAlike: () => true, namesOf: () => [category.name] };
        for (const match of ranked(wanted, shown, tagsOf, rules, lists)) {
          if (!found.some(({ item }) => item.id === match.item.id)) found.push(match);
        }
      }
      return found;
    }

    /** What the index said, else its categories, under the bound; throws an account's failure. */
    async function search(job: Job, wanted: OriginFacts, within: AbortSignal): Promise<Answer> {
      const { id } = job;
      const list = await listOf(job, 'load-categories', within, (q) =>
        data.catalogue(id).categories(kind, q),
      );
      const account = deps.account(id);
      if (account === undefined) throw fail('UNKNOWN', 'load-categories');
      const choices = terms.get(id)?.choices ?? null;

      const isAlike = ({ categoryIds }: ItemSummary): boolean =>
        categoryIds.some((categoryId) => {
          const key = keysOf(id, kind, list).get(categoryId);
          return key !== undefined && key !== null && wanted.keys.has(key);
        });
      let found: readonly Match[] | null = null;
      let isWhole = false;
      const known = titles.get(id);
      if (known !== undefined && choices !== null) {
        const question = { account, kind, wanted, choices, rules };
        const answer = matchesIn(question, known, list.data, isAlike);
        found = answer.matches;
        isWhole = answer.isAll && known.isNew;
      }
      const isEnough = (matches: readonly Match[]): boolean =>
        kind === 'live' ? matches.some(({ level }) => level === 'exact') : matches.length > 0;
      if (found === null || !(isWhole || isEnough(found))) {
        const known = found ?? [];
        const read = await byCategories(job, wanted, list, choices, within);
        if (read === 'too-large' && known.length === 0)
          return { state: 'too-large', accountId: id };
        const more = read === 'too-large' ? [] : read;
        const ids = new Set(more.map(({ item }) => item.id));
        found = [...more, ...known.filter(({ item }) => !ids.has(item.id))];
      }

      const { libraryKey } = account;
      // Best level first, then the order they came in, across both categories (a stable sort).
      const sorted = [...found].sort((a, b) => levelOf(a) - levelOf(b));
      // Those of a list of the same name all stay, as before the indexes were asked.
      const best =
        kind === 'live'
          ? sorted.filter((match, at) => at < limits.maxChannelCopies || isAlike(match.item))
          : sorted;
      const candidates =
        origin.episode === undefined
          ? best.map((match): SourceCandidate => ({
              accountId: id,
              item: match.item,
              itemKey: itemKeyOf(libraryKey, match.item.kind, match.item.id),
              level: match.level,
              langHint: match.langHint,
            }))
          : await episodeCandidates(job, best[0], origin.episode, libraryKey, within);
      // An episode is looked for in the best series only: another one that matches may have it.
      if (candidates.length === 0) return missing(id, isWhole && best.length < 2);
      return { state: 'found', accountId: id, candidates };
    }

    /** The best matched series' detail (one request, cached 24 h), and the episode at its place. */
    async function episodeCandidates(
      job: Job,
      series: Match | undefined,
      place: NonNullable<FindOrigin['episode']>,
      libraryKey: LibraryKey,
      within: AbortSignal,
    ): Promise<SourceCandidate[]> {
      if (series === undefined) return [];
      const { id } = job;
      const detail = await listOf(job, 'load-detail', within, (q) =>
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

    /**
     * What is known of the account says nothing of today: for a lookup that nobody asked for, it has to
     * have answered. The others see its copies at once.
     */
    async function prove(job: Job, known: Answer, within: AbortSignal): Promise<void> {
      const { id } = job;
      if (known.state !== 'found' || isAlive(id)) return;
      job.known = known;
      tell(known, ({ needsProof }) => needsProof);
      if (waitingFor(id).length === 0) return;
      await ask(job, within, (q) => data.catalogue(id).categories(kind, q), true);
    }

    /** One account, under its own `lookup` hold; a session dropped under it is held again once. */
    async function lookIn(
      job: Job,
      wanted: OriginFacts,
      stop: AbortSignal,
    ): Promise<Answer | NoSecrets> {
      const { id } = job;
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
        const within = linked([stop, hold.ended]);
        try {
          if (within.signal.aborted) throw fail('UNKNOWN', 'load-categories');
          watch(id);
          let answer = job.known;
          if (answer === undefined) {
            answer = await search(job, wanted, within.signal);
            keep(id, answer);
          }
          await prove(job, answer, within.signal);
          return answer;
        } catch (caught) {
          if (stop.aborted || !hold.ended.aborted || tries > 0) throw caught;
          // Removed or replaced under the lookup: its results go; a removed one then fails UNKNOWN.
          forget(id);
          job.known = undefined;
        } finally {
          within.unlink();
          hold.release();
        }
      }
    }

    /** Its turn ends here, answered or not. */
    function stopJob(job: Job): void {
      lanes.drop(job);
      job.stop?.abort();
      job.stop = null;
    }

    /** Its turn ends here, and it gets another one. */
    function putBack(job: Job): void {
      stopJob(job);
      tell(waiting(job.id));
      lanes.add(job);
    }

    /** An account's turn. Whoever stops it says what becomes of it. */
    async function look(job: Job, wanted: OriginFacts): Promise<void> {
      const { id } = job;
      const end = (row: AccountSearch): void => {
        jobs.delete(id);
        settle(row);
      };
      const level = titles.get(id)?.level ?? null;
      if (level === null && wanted.keys.size === 0 && job.known === undefined) {
        // Nothing to look for in its categories.
        end(missing(id, false));
        return;
      }
      const stop = new AbortController();
      job.stop = stop;
      job.waitMs = !job.isLater && lanes.isAwaited(job) ? limits.lateMs : limits.answerMs;
      job.since = clock.monotonic();
      tell({ state: 'looking', accountId: id });
      // One that has begun to answer may take its time: then too the others go first, and nothing is said
      // of it. Later when nobody waited: by then one that doesn't answer has had its time, and is out.
      const isPressed = job.waitMs === limits.lateMs;
      job.letGo = clock.after(limits.answerMs + (isPressed ? 0 : limits.lateMs), () => {
        if (job.isLater || !lanes.isAwaited(job)) return;
        job.isLater = true;
        putBack(job);
      });
      try {
        const answer = await lookIn(job, wanted, stop.signal);
        if (!stop.signal.aborted) end(answer);
      } catch (caught) {
        if (stop.signal.aborted) return;
        job.stop = null;
        const error = toAppError(caught, 'load-categories');
        const isLeft = job.waitMs === limits.lateMs && error.details === NO_ANSWER;
        if (isLeft && !answered.has(id)) {
          job.isLater = true;
          goneQuiet(id);
          note(id, { waitedMs: limits.lateMs });
          tell(waiting(id));
          lanes.add(job);
          return;
        }
        log.warn('finder: lookup failed', { kind, code: error.code, op: error.op });
        jobs.delete(id);
        failed(id, error);
      } finally {
        job.letGo?.();
        job.letGo = null;
      }
    }

    /** What to look for. Without its account's lists, what the film's own name says. */
    async function wantedOf(isIndexed: boolean): Promise<OriginFacts> {
      const ms = isIndexed ? limits.lateMs : limits.answerMs;
      const isNamed = origin.episode === undefined && (isIndexed || kind !== 'live');
      try {
        const read = (signal: AbortSignal): Promise<OriginFacts> =>
          readOrigin(origin, kind, { priority, signal, answerWithinMs: ms });
        // Its own name does as well: its list isn't waited for, whatever keeps it.
        return await (isNamed
          ? inTime(ms, 'load-categories', over.signal, read)
          : read(over.signal));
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
          channel: channelOf(item, []),
          written: writtenOf(item),
          adult: item.adult === true,
        };
      }
    }

    async function askIndex(id: AccountId, index: TitleIndex, wanted: OriginFacts): Promise<void> {
      const [ref, account, choices] = [index.refOf(id), deps.account(id), terms.get(id)?.choices];
      // Nobody can say what to leave out before the library's choices are read.
      if (ref === null || ref === undefined || account === undefined || !choices) return;
      const question = { account, kind, wanted, choices, rules };
      const hits = await askTitles(question, index, over.signal);
      if (hits === null || isOver()) return;
      byIndex += 1;
      const isNew = Math.abs(clock.now() - ref.builtAt) <= SEARCH_LIMITS.indexMaxAgeMs;
      titles.set(id, { ...hits, isNew });
      const job = jobs.get(id);
      if (answers.has(id) || (job?.stop ?? null) !== null) return;
      if (!isNew || hits.isCut || hits.level !== null) return;
      // It has answered for its account, whose provider isn't asked.
      if (job !== undefined) lanes.drop(job);
      jobs.delete(id);
      const none = missing(id, true);
      keep(id, none);
      settle(none);
    }

    /** The accounts' indexes, together; the providers don't wait for a home server that hangs. */
    async function askIndexes(ids: readonly AccountId[], wanted: OriginFacts): Promise<void> {
      const { index } = deps;
      if (index === undefined) return;
      const asked = ids.map((id) => {
        const its = indexAsked.get(id) ?? askIndex(id, index, wanted);
        indexAsked.set(id, its);
        return its;
      });
      let stop = (): void => undefined;
      const patience = new Promise<void>((resolve) => {
        stop = clock.after(limits.indexMs, resolve);
      });
      await Promise.race([Promise.all(asked), patience]);
      stop();
    }

    /** The smaller goes first: another server, one that answers, then what its index says. */
    function rankOf({ id, known }: Job): number {
      const server = serverOf(id);
      const isRefused = [...callers].some(({ o }) =>
        (o.refused ?? []).some((one) => serverOf(one) === server),
      );
      const isDoubtful =
        late.has(id) || slowOnes.has(server) || (viewOf(id)?.checkError ?? null) !== null;
      const level = known === undefined ? titles.get(id)?.level : 'exact';
      const byName =
        level === undefined ? 1 : level === null ? 4 : [0, 2, 3][MATCH_LEVELS.indexOf(level)];
      // After all the others: a server that is off would keep them waiting, 6 s an account.
      const isSilent = silentOnes.has(server);
      return (isSilent ? 40 : 0) + (isRefused ? 20 : 0) + (isDoubtful ? 10 : 0) + (byName ?? 4);
    }

    /** The account gets a turn, or has one already. */
    function want(id: AccountId, caller: Caller, wanted: OriginFacts): void {
      const before = jobs.get(id);
      if (before !== undefined) {
        if ((before.stop ?? null) !== null) caller.show({ state: 'looking', accountId: id });
        return;
      }
      const job: Job = {
        id,
        server: serverOf(id),
        known: caller.unproven.get(id),
        // It let a request of this failure go unanswered: its turn comes after the others'.
        isLater: waitedOf(caller, id) >= limits.lateMs,
        stop: null,
        waitMs: limits.answerMs,
        since: 0,
        letGo: null,
        rank: () => rankOf(job),
        isHeldBack: () => waitingFor(id).every(({ isHeldBack }) => isHeldBack),
        run: () => look(job, wanted),
      };
      jobs.set(id, job);
      lanes.add(job);
    }

    function close(): void {
      over.abort();
      looks.delete(originKey);
      if (looks.size === 0) {
        unfollow?.();
        unfollow = null;
      }
      // What was learnt of the accounts lasts from the end of the look: it may have been a long one.
      const now = clock.monotonic();
      for (const id of answered) {
        if (heard.has(id) && answers.get(id)?.state !== 'failed') heard.set(id, now);
      }
      for (const [id, silence] of silent) {
        if (silences.get(id) === silence) {
          silences.set(id, { ...silence, until: now + limits.silentMs });
        }
      }
    }

    return {
      answerOf: (id) => answers.get(id),
      indexes: () => byIndex,

      async join(caller) {
        callers.add(caller);
        const ids = [...caller.open];
        await Promise.all(
          ids.map(async (id) => {
            if (terms.has(id)) return;
            const library = choicesOf(id);
            if (library !== null) await library.ready();
            terms.set(id, { choices: library?.state.get() ?? null, index: indexOf(id) });
          }),
        );
        if (caller.open.size === 0) return;
        let wanted: OriginFacts;
        try {
          facts ??= wantedOf([...terms.values()].some(({ index }) => index !== ''));
          wanted = await facts;
        } catch (caught) {
          if (caller.open.size === 0) return;
          const error = toAppError(caught, 'load-categories');
          log.warn('finder: lookup failed', { kind, code: error.code, op: error.op });
          for (const accountId of ids) caller.show({ state: 'failed', accountId, error });
          return;
        }
        if (wanted.facts === null) {
          for (const id of ids) caller.show(missing(id, false));
          return;
        }
        await askIndexes(
          ids.filter((id) => !caller.unproven.has(id)),
          wanted,
        );
        for (const id of ids) if (caller.open.has(id)) want(id, caller, wanted);
        lanes.pump();
      },

      leave(caller) {
        for (const id of caller.open) {
          const job = jobs.get(id);
          if (job === undefined || job.stop === null) continue;
          caller.show(waiting(id));
          if (answered.has(id)) continue;
          // A turn that is cut counts for as long as it was, and ends nothing: the account may have been
          // about to answer. Only a whole one is the last; the tries of a failure bound the others.
          const waitedMs = waitedOf(caller, id) + clock.monotonic() - job.since;
          caller.notes.set(id, { waitedMs });
        }
        callers.delete(caller);
        for (const job of [...jobs.values()]) {
          if (waitingFor(job.id).length > 0) continue;
          jobs.delete(job.id);
          stopJob(job);
        }
        if (callers.size === 0) close();
      },

      holdBack(isHeldBack) {
        for (const caller of callers) caller.isHeldBack = isHeldBack;
        if (!isHeldBack) return;
        for (const job of jobs.values()) {
          if (job.stop !== null) putBack(job);
        }
      },
    };
  }

  /** A start has the line for itself: what was being asked is given up, and asked again after it. */
  function follow(s: PlaybackState['s']): void {
    const next = s === 'starting' ? 'start' : s === 'idle' || s === 'failed' ? null : 'picture';
    if (next === beside) return;
    const isStart = next === 'start';
    const wasStart = beside === 'start';
    beside = next;
    if (isStart || wasStart) for (const look of looks.values()) look.holdBack(isStart);
    lanes.pump();
  }

  /** The look for this origin: the one that goes on, or a new one. */
  function lookFor(origin: FindOrigin, originKey: string, priority: RequestPriority): Look {
    const running = looks.get(originKey);
    if (running !== undefined) return running;
    const look = openLook(origin, originKey, priority);
    if (looks.size === 0 && deps.playback !== undefined) {
      beside = null;
      follow(deps.playback.get().s);
      unfollow = deps.playback.subscribe(({ s }) => follow(s));
    }
    looks.set(originKey, look);
    return look;
  }

  function find(origin: FindOrigin, o: FindOpts): FindRun {
    const { mode, signal, failure } = o;
    const startedAt = clock.monotonic();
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
    const refused = new Set((o.refused ?? []).map(serverOf));
    const notes = (failure && failures.get(failure)) ?? new Map<AccountId, Note>();
    if (failure !== undefined) failures.set(failure, notes);

    let look: Look | null = null;
    let fromMemory = 0;
    let stopTimer = (): void => undefined;
    let isTimed = false;
    let isEnded = false;
    let resolve: (rows: readonly AccountSearch[]) => void = () => undefined;
    const done = new Promise<readonly AccountSearch[]>((end) => {
      resolve = end;
    });

    const caller: Caller = {
      o,
      needsProof: o.skipSilent === true,
      open: new Set(rows.filter((row) => row.state === 'waiting').map((row) => row.accountId)),
      unproven: new Map(),
      notes,
      isHeldBack: false,
      show(row) {
        results.update((list) => list.map((old) => (old.accountId === row.accountId ? row : old)));
        if (isEnded || row.state === 'waiting' || row.state === 'looking') return;
        caller.open.delete(row.accountId);
        if (caller.open.size === 0) end();
        else if (mode === 'first' && !isTimed && row.state === 'found' && isSure(row)) {
          isTimed = true;
          stopTimer = clock.after(limits.betterMs, end);
        }
      },
    };

    /** Everybody has answered, or this caller has enough. */
    function end(): void {
      if (isEnded) return;
      isEnded = true;
      stopTimer();
      signal?.removeEventListener('abort', end);
      look?.leave(caller);
      caller.open.clear();
      report();
      resolve(results.get());
    }

    function report(): void {
      if (signal?.aborted === true) {
        log.debug('finder: lookup aborted', { mode, kind });
        return;
      }
      const final = results.get();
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
        byIndex: look?.indexes() ?? 0,
        tookMs: Math.round(clock.monotonic() - startedAt),
      });
    }

    /** What is known of the account, or its silence: it isn't looked in. */
    function knownOf(id: AccountId): AccountSearch | undefined {
      const error = caller.needsProof ? (silenceOf(id) ?? noteOf(id)) : undefined;
      if (error !== undefined) return { state: 'failed', accountId: id, error };
      const here = looks.get(originKey)?.answerOf(id);
      const entry = here === undefined ? recall(`${id}|${originKey}`) : undefined;
      const row = here ?? entry?.answer;
      if (row?.state === 'found' && caller.needsProof && !isAlive(id)) {
        caller.unproven.set(id, row);
        return undefined;
      }
      if (entry !== undefined) fromMemory += 1;
      return row;
    }

    /** It didn't answer earlier in this failure, nor since. */
    function noteOf(id: AccountId): AppError | undefined {
      const note = notes.get(id);
      if (note === undefined || 'waitedMs' in note) return undefined;
      return (heard.get(id) ?? -1) > note.at ? undefined : note.error;
    }

    function start(): void {
      const known = [...caller.open].map(knownOf);
      for (const row of known) if (row !== undefined) caller.show(row);
      // A sure copy that is known, on another server than the one that failed: nothing to wait for.
      const isGood = (row: AccountSearch): boolean =>
        row.state === 'found' && isSure(row) && !refused.has(serverOf(row.accountId));
      if (caller.open.size === 0 || (mode === 'first' && results.get().some(isGood))) end();
      if (isEnded) return;
      look = lookFor(origin, originKey, o.priority ?? 'visible');
      void look.join(caller);
    }

    if (signal?.aborted === true) end();
    else {
      signal?.addEventListener('abort', end, { once: true });
      start();
    }
    return { results, done };
  }

  return { find, forget };
}
