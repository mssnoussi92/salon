// The SourceFinder (CORE-19c, CORE-21; ADR-0020 §1.3, §1.5, §2.4, §2.5): for the item the person chose (a
// channel, a film or an episode), its copies in the household's other saved accounts, each with
// how sure it is. Main thread, over the compact items the data runtime returns anyway.
//
// - Who is looked at (§1.5, OD-15 item 3): every saved account in saved order but the origin's and
//   `exclude`. One whose last status is expired, banned or disabled, or whose countdown ran out, is
//   `skipped`; `unknown` is looked at (OD-10). No secrets (STORAGE_LOST from the pool): `skipped`,
//   logged once per page.
// - The bound (§2.4, non-negotiable 5): per account, under a `lookup` hold, its category list of
//   the kind; for a film, a series or an episode, one question to its index on the home server
//   (by-title.ts, CORE-21). An index that is up to date has answered for the whole account. Without
//   its answer, or when an old one knows no copy: at most `maxCategoriesPerAccount` categories whose
//   key equals one of the origin's categories' keys, one at a time, through the byte guard. For an
//   episode, then the best matched series' detail and the episode at the same season and number,
//   never by its title. Never another category, never `listAllItems`, never a build (OD-23, OD-27).
// - Nothing found, and no index that is up to date has said so with a whole answer: `partly`, because
//   the account may have a copy all the same. A channel's lookup says nothing of the kind.
// - What the account's library hides (US-63; its adult switch, US-49) is no source: a category it
//   hides isn't read, whatever the view (CORE-20).
// - A film or a series that its raw name doesn't match is read as the cards read it, by the title
//   the lists show: `Larkhollow [FR] (2021)` is `Larkhollow (2021)` (CORE-20). What the raw name
//   matches keeps its level.
// - The origin's side: its account's category list of the kind (and for an episode its series'
//   detail), cached by the screen it came from, under a `lookup` hold too; read once per run, and
//   only when an account needs a lookup.
// - `first` (automatic): one account after another, stopping at the first with an exact candidate;
//   the accounts it never reached stay `waiting`. `all` (Ask me, the list): `parallelAccounts` at
//   a time, and every account gets its row. The accounts on a server that has just refused the item
//   (`refused`) come after the others.
// - The memory (§2.5): found, not found and too large, per account and origin, in memory only (never
//   IndexedDB): at most `maxResults`, the oldest dropped first, for `resultTtlMs`, unless a
//   `changed` revalidation of that account's lists of the kind comes first, its library's choices
//   change, or (no sure copy found) it has another index now. Nothing found although it had an index,
//   and not for sure: not kept, so the next lookup asks it again. `forget` drops an account's.
//   Category keys are memoised per account, kind and `fetchedAt`.
// - An account that didn't answer, or refused (`SILENT_CODES`), isn't asked again for `silentMs` by a
//   lookup that nobody asked for (`skipSilent`): its row is that failure. An answer, or a newer check
//   that says Active, ends it.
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
} from '../../domain/index.ts';
import type { Cached, LoadOpts, Revalidated } from '../../data/index.ts';
import { writable, type RequestPriority, type Unsubscribe } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import { matchesByTitle, ranked, type Match, type OriginFacts } from './by-title.ts';
import { episodeItem } from './episode-item.ts';
import { FINDER_LIMITS, SILENT_CODES } from './limits.ts';
import { linked } from './linked.ts';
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
  readonly fetchedAt: number;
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
  /** Accounts whose missing secrets were logged in this page. */
  const noSecretsLogged = new Set<AccountId>();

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
    const status = accounts.get().find((view) => view.id === id)?.status;
    const isBack = status?.state === 'active' && status.checkedAt > silence.checkedAt;
    if (!isBack && clock.monotonic() < silence.until) return silence.error;
    silences.delete(id);
    return undefined;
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
      memory.clear();
      keyMemo.clear();
      for (const stop of watching.values()) stop();
      watching.clear();
      return;
    }
    silences.delete(accountId);
    dropWhere((entry) => entry.target === accountId || entry.origin === accountId);
    for (const at of [...keyMemo.keys()]) if (at.startsWith(`${accountId}|`)) keyMemo.delete(at);
    watching.get(accountId)?.();
    watching.delete(accountId);
  }

  /** The category keys of a list, computed once per account, kind and `fetchedAt`. */
  function keysOf(
    id: AccountId,
    kind: CatalogueKind,
    list: Cached<Category[]>,
  ): ReadonlyMap<string, CategoryMatchKey | null> {
    const at = `${id}|${kind}`;
    const memo = keyMemo.get(at);
    if (memo !== undefined && memo.fetchedAt === list.fetchedAt) return memo.keys;
    const keys = new Map(
      list.data.map((category) => [category.id, categoryKeyOf(category, rules)]),
    );
    keyMemo.set(at, { fetchedAt: list.fetchedAt, keys });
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
    const priority: RequestPriority = o.priority ?? 'user';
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
    const load: LoadOpts = signal === undefined ? { priority } : { priority, signal };
    const aborted = (): boolean => signal?.aborted === true;
    let originRead: Promise<OriginFacts> | undefined;
    let fromMemory = 0;
    let byIndex = 0;

    /** `isWhole`: the whole account was looked at. */
    const missing = (accountId: AccountId, isWhole: boolean): Answer =>
      isWhole || kind === 'live'
        ? { state: 'not-found', accountId }
        : { state: 'not-found', accountId, partly: true };

    function show(row: AccountSearch): AccountSearch {
      results.update((list) => list.map((old) => (old.accountId === row.accountId ? row : old)));
      return row;
    }

    /** The categories named as the origin's are, under the bound. */
    async function byCategories(
      id: AccountId,
      wanted: OriginFacts,
      list: Cached<Category[]>,
      choices: ContentLanguageState | null,
      opts: LoadOpts & { readonly signal: AbortSignal },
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
          items = await data.catalogue(id).items(kind, category.id, opts);
        } catch (caught) {
          if (
            opts.signal.aborted ||
            toAppError(caught, 'load-category').code !== 'CATEGORY_TOO_LARGE'
          ) {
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

    /** The account's index, then its categories, under the bound; throws an account's failure. */
    async function search(
      id: AccountId,
      wanted: OriginFacts,
      choices: ContentLanguageState | null,
      within: AbortSignal,
    ): Promise<Answer> {
      const opts = { priority, signal: within };
      const list = await data.catalogue(id).categories(kind, opts);
      const account = deps.account(id);
      if (account === undefined) throw fail('UNKNOWN', 'load-categories');

      let found: readonly Match[] | null = null;
      let isWhole = false;
      const ref = kind === 'live' ? null : (deps.index?.refOf(id) ?? null);
      // Nobody can say what to leave out before the library's choices are read: its index isn't asked.
      if (deps.index !== undefined && ref !== null && choices !== null) {
        const isAlike = ({ categoryIds }: ItemSummary): boolean =>
          categoryIds.some((categoryId) => {
            const key = keysOf(id, kind, list).get(categoryId);
            return key !== undefined && key !== null && wanted.keys.has(key);
          });
        const question = { index: deps.index, account, kind, wanted, choices, rules, isAlike };
        const answer = await matchesByTitle({
          ...question,
          categories: list.data,
          signal: within,
        });
        if (within.aborted) throw fail('UNKNOWN', 'search');
        if (answer !== null) {
          byIndex += 1;
          found = answer.matches;
          const age = Math.abs(clock.now() - ref.builtAt);
          isWhole = answer.isAll && age <= SEARCH_LIMITS.indexMaxAgeMs;
        }
      }
      if (found === null || (found.length === 0 && !isWhole)) {
        const read = await byCategories(id, wanted, list, choices, opts);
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
          : await episodeCandidates(id, best[0], origin.episode, libraryKey, opts);
      // An episode is looked for in the best series only: another one that matches may have it.
      return candidates.length === 0
        ? missing(id, isWhole && best.length < 2)
        : { state: 'found', accountId: id, candidates };
    }

    /** The best matched series' detail (one request, cached 24 h), and the episode at its place. */
    async function episodeCandidates(
      id: AccountId,
      series: Match | undefined,
      place: NonNullable<FindOrigin['episode']>,
      libraryKey: LibraryKey,
      opts: LoadOpts,
    ): Promise<SourceCandidate[]> {
      if (series === undefined) return [];
      const detail = await data.catalogue(id).seriesDetail(series.item.id, opts);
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
      choices: ContentLanguageState | null,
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
        const within = linked([signal, hold.ended]);
        try {
          if (aborted()) throw fail('UNKNOWN', 'load-categories');
          watch(id);
          return await search(id, wanted, choices, within.signal);
        } catch (caught) {
          if (aborted() || !hold.ended.aborted || tries > 0) throw caught;
          // Removed or replaced under the lookup: its results go; a removed one then fails UNKNOWN.
          forget(id);
        } finally {
          within.unlink();
          hold.release();
        }
      }
    }

    async function look(id: AccountId): Promise<AccountSearch> {
      const key = `${id}|${originKey}`;
      const known = recall(key);
      if (known !== undefined) {
        fromMemory += 1;
        return show(known.answer);
      }
      if (aborted()) return waiting(id);
      const silence = o.skipSilent === true ? silenceOf(id) : undefined;
      if (silence !== undefined) return show({ state: 'failed', accountId: id, error: silence });
      show({ state: 'looking', accountId: id });
      /** The account itself is asked: until then a failure is the origin's. */
      let isAsked = false;
      try {
        originRead ??= readOrigin(origin, kind, load);
        const wanted = await originRead;
        const index = indexOf(id, kind);
        // Nothing to look for: no title word, or no keyed category and no index to ask.
        if (wanted.facts === null || (wanted.keys.size === 0 && index === '')) {
          return show(missing(id, false));
        }
        const library = choicesOf(id);
        if (library !== null) await library.ready();
        const choices = library?.state.get() ?? null;
        isAsked = true;
        const answer = await lookIn(id, wanted, choices);
        if (aborted()) return show(waiting(id));
        silences.delete(id);
        // It has an index that didn't answer, or that is old: worth asking again the next time.
        const isUnsure = index !== '' && answer.state === 'not-found' && answer.partly === true;
        if (answer.state !== 'skipped' && !isUnsure) {
          remember(key, {
            target: id,
            origin: origin.accountId,
            kind,
            answer,
            choices,
            index,
            at: clock.monotonic(),
          });
        }
        return show(answer);
      } catch (caught) {
        if (aborted()) return show(waiting(id));
        const error = toAppError(caught, 'load-categories');
        log.warn('finder: lookup failed', { kind, code: error.code, op: error.op });
        if (isAsked && SILENT_CODES.includes(error.code)) {
          const view = accounts.get().find((one) => one.id === id);
          const until = clock.monotonic() + limits.silentMs;
          silences.set(id, { error, until, checkedAt: view?.status.checkedAt ?? 0 });
        }
        return show({ state: 'failed', accountId: id, error });
      }
    }

    async function run(): Promise<void> {
      const serverOf = (id: AccountId): LibraryKey | undefined => deps.account(id)?.libraryKey;
      const refused = new Set((o.refused ?? []).map(serverOf));
      const ids = rows.filter((row) => row.state === 'waiting').map((row) => row.accountId);
      const isLast = (id: AccountId): boolean => refused.has(serverOf(id));
      const queue = [...ids.filter((id) => !isLast(id)), ...ids.filter(isLast)];
      if (mode === 'first') {
        for (const id of queue) {
          if (aborted()) return;
          const row = await look(id);
          if (row.state === 'found' && row.candidates[0]?.level === 'exact') return;
        }
        return;
      }
      const lane = async (): Promise<void> => {
        for (let id = queue.shift(); id !== undefined && !aborted(); id = queue.shift()) {
          await look(id);
        }
      };
      const lanes = Math.max(1, Math.min(limits.parallelAccounts, queue.length));
      await Promise.all(Array.from({ length: lanes }, lane));
    }

    function finish(): readonly AccountSearch[] {
      const final = results.get();
      if (aborted()) {
        log.debug('finder: lookup aborted', { mode, kind });
        return final;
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
      });
      return final;
    }

    return { results, done: run().then(finish, finish) };
  }

  return { find, forget };
}
