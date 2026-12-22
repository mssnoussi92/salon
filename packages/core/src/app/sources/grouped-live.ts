// GroupedLive (CORE-19d; ADR-0020 §4; OD-14 item 4, OD-15 item 1): one Live TV over every taking-part
// account. The rail's entries, an entry's rows, "Hide this category", the favourites of every
// library and their stars, and now/next by account. Main thread. When it shows, and the setting,
// are ./grouped-live-setting.ts's.
//
// - What it reads (AGENTS.md rule 5): each taking-part account's live category list, and of an
//   opened entry its visible members' categories, one per account at a time, through the byte
//   guard; never another category, never `listAllItems`. Each call is under a `lookup` hold, the
//   account in use's too (on its open session that opens nothing).
// - At most as many accounts at once as the pool keeps lookup sessions (./turns.ts): four. A fifth
//   waits for one to answer or fail, so four that are down keep it waiting; never the account in use.
// - An account that fails is left out with a note; what is in so far goes to `onPartial` as each
//   account answers.
// - Who is shown, and in which order: AccountsView's taking-part accounts, the account in use first.
//   Each account's categories are judged by its own library's choices (./library-languages.ts,
//   ADR-0019 §2), and an adult item of a category that isn't goes with that library's adult switch
//   (US-49 AC1), as in every list.
// - Favourites are library records: one library read per server, no request, the rows merged by the
//   same rule (./library-favourites.ts; §4.7). They play from the first taking-part account on that
//   library, the account in use first (§10.4).
// - Now/next is the source's own account's, through AccountCatalogues (§4.8), in its turn too.
// - Category keys are memoised per account and `fetchedAt` (ADR-0020 §2.5), for the accounts that
//   take part.
// - Logs carry codes, ops and counts: never an AccountId, a nickname, a host or a name.
import {
  AppFailure,
  categoryKeyOf,
  fail,
  isCategoryVisible,
  MATCHING_RULES,
  matchOverrides,
  type AccountId,
  type AppError,
  type Category,
  type CategoryMatchKey,
  type Favourite,
  type ItemSummary,
  type LibraryKey,
  type LibrarySnapshot,
  type OperationId,
  type Programme,
} from '../../domain/index.ts';
import type { Cached, CatalogueRepository, LoadOpts, Revalidated } from '../../data/index.ts';
import { derived, type Unsubscribe } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import { adultCategoryRule, itemOfRecord, librarySnapshotOf } from '../library/snapshot.ts';
import {
  groupCategories,
  mergeSources,
  rowsOf,
  type AccountCategories,
  type MemberItems,
} from './grouping.ts';
import { createLibraryFavourites } from './library-favourites.ts';
import { POOL_LIMITS } from './limits.ts';
import { createTurns } from './turns.ts';
import type {
  ChannelSource,
  GroupedChange,
  GroupedChannel,
  GroupedLive,
  GroupedLiveDeps,
  GroupedLoadOpts,
  GroupNote,
  LiveGroupMember,
} from './types.ts';

/** The default adult rule until the household's keyword list exists (US-49): the root's own. */
const isAdult = adultCategoryRule();

/** What crosses to the data runtime: a callback (`onPartial`) can't. */
const loadOf = ({ priority, signal, forceRefresh }: LoadOpts): LoadOpts => ({
  ...(priority === undefined ? {} : { priority }),
  ...(signal === undefined ? {} : { signal }),
  ...(forceRefresh === undefined ? {} : { forceRefresh }),
});

/** A favourite as a row's source, played from `accountId`; none for a damaged record. */
function sourcesOfRecord(accountId: AccountId, record: Favourite): ChannelSource[] {
  const item = itemOfRecord(record);
  if (item === null) return [];
  const { libraryKey, itemKey, snapshot } = record;
  return [{ accountId, libraryKey, item, itemKey, langHint: snapshot.langTags ?? [] }];
}

/** What the library keeps of a source: its item, with its category's tags when it has any. */
const recordOf = ({ libraryKey, item, langHint }: ChannelSource): LibrarySnapshot =>
  librarySnapshotOf(libraryKey, item, langHint.length === 0 ? {} : { langTags: langHint });

/** One list of one account, to be read. */
interface Part<T> {
  readonly accountId: AccountId;
  load(): Promise<T>;
}

/** An account's live categories as last read. */
interface Memo {
  readonly list: Cached<Category[]>;
  readonly keys: ReadonlyMap<string, CategoryMatchKey | null>;
}

export function createGroupedLive(deps: GroupedLiveDeps): GroupedLive {
  const { pool, data, catalogues, view, languages, library, records, clock, log } = deps;
  const rules = deps.rules ?? MATCHING_RULES;

  // --- Reading ----------------------------------------------------------------------------------
  const memos = new Map<AccountId, Memo>();
  /** The last code logged for an account that was left out: once until it answers. */
  const logged = new Map<AccountId, AppError['code']>();
  /** Shared by `rail` and `channels`: an entry can open while the rail is still being read. */
  const turns = createTurns(POOL_LIMITS.maxLookupSessions, (id) =>
    deps.accounts.get().some((one) => one.isActive && one.id === id),
  );

  /** One call to an account's catalogue, under a `lookup` hold. */
  async function read<T>(
    id: AccountId,
    op: OperationId,
    signal: AbortSignal | undefined,
    call: (catalogue: CatalogueRepository) => Promise<T>,
  ): Promise<T> {
    for (let tries = 0; ; tries += 1) {
      if (signal?.aborted === true) throw fail('UNKNOWN', op);
      const hold = await pool.hold(id, 'lookup', op);
      try {
        return await call(data.catalogue(id));
      } catch (caught) {
        // Its session ended under the call: the account was replaced, or another service's lookup
        // needed the room (the pool's limit, §1.4; `turns` keeps this one's own calls within it).
        // Once more, on the session a new hold opens.
        if (tries > 0 || !hold.ended.aborted) throw caught;
      } finally {
        hold.release();
      }
    }
  }

  /**
   * Reads the parts, one of an account at a time and the accounts side by side, as many as `turns`
   * lets, and builds the answer from those that are in, in the order given: so far, then at the end.
   */
  async function gather<T, R>(
    op: OperationId,
    parts: readonly Part<T>[],
    o: GroupedLoadOpts<R>,
    build: (loaded: readonly T[], notes: readonly GroupNote[]) => R,
  ): Promise<R> {
    const loaded = new Map<Part<T>, T>();
    const failed = new Map<Part<T>, AppError>();
    const aborted = (): boolean => o.signal?.aborted === true;
    const accounts = [...new Set(parts.map((part) => part.accountId))];

    function soFar(): R {
      const notes = accounts.flatMap((accountId): GroupNote[] => {
        const part = parts.find((one) => one.accountId === accountId && failed.has(one));
        const error = part === undefined ? undefined : failed.get(part);
        return error === undefined ? [] : [{ accountId, error }];
      });
      return build(
        parts.flatMap((part) => (loaded.has(part) ? [loaded.get(part) as T] : [])),
        notes,
      );
    }

    async function lane(accountId: AccountId): Promise<void> {
      for (const part of parts) {
        if (part.accountId !== accountId) continue;
        if (aborted()) return;
        try {
          loaded.set(part, await part.load());
          logged.delete(accountId);
        } catch (caught) {
          if (aborted()) return;
          const error = failAs(caught, op).error;
          failed.set(part, error);
          if (logged.get(accountId) !== error.code) {
            logged.set(accountId, error.code);
            log.warn('grouped live: an account was left out', { code: error.code, op });
          }
        }
        if (!aborted() && loaded.size > 0 && loaded.size + failed.size < parts.length) {
          o.onPartial?.(soFar());
        }
      }
    }

    await Promise.all(accounts.map((id) => turns.run(id, o.signal, () => lane(id))));
    if (aborted()) throw fail('UNKNOWN', op);
    const first = parts.map((part) => failed.get(part)).find((error) => error !== undefined);
    if (loaded.size === 0 && first !== undefined) throw new AppFailure(first);
    return soFar();
  }

  /** The account's category list with its keys, computed once per list. */
  function memoOf(id: AccountId, list: Cached<Category[]>): Memo {
    const memo = memos.get(id);
    if (memo !== undefined && memo.list.fetchedAt === list.fetchedAt) return memo;
    const keys = new Map(
      list.data.map((category) => [
        category.id,
        // An adult category matches only an adult one (§2.1), by its panel's flag or by its name.
        categoryKeyOf({ ...category, adult: isAdult(category) }, rules),
      ]),
    );
    const next: Memo = { list, keys };
    memos.set(id, next);
    return next;
  }

  /** One account's live categories, judged by its own library's choices. */
  async function categoriesOf(id: AccountId, load: LoadOpts): Promise<AccountCategories> {
    const libraryKey = deps.account(id)?.libraryKey;
    if (libraryKey === undefined) throw fail('UNKNOWN', 'load-categories');
    const [answer] = await Promise.all([
      read(id, 'load-categories', load.signal, (c) => c.categories('live', load)),
      languages.of(libraryKey).ready(),
    ]);
    const { list, keys } = memoOf(id, answer);
    // Read without `visibleCategories`: two accounts on one server share these choices, and the
    // service remembers only the last list it was given.
    const { selection, showAdult, overrides } = languages.of(libraryKey).state.get();
    const matched = matchOverrides(list.data, overrides.live);
    return {
      accountId: id,
      libraryKey,
      categories: list.data.map((category) => ({
        category,
        key: keys.get(category.id) ?? null,
        visible: isCategoryVisible(
          { adult: isAdult(category), langTags: category.langTags },
          selection,
          matched.get(category.id)?.visibility,
          showAdult,
        ),
      })),
    };
  }

  /**
   * A member's channels as its lists show them (US-49 AC1): in an adult category each is marked
   * adult; elsewhere the ones the panel marks adult hide with that library's adult categories.
   */
  function shownIn(member: LiveGroupMember, items: readonly ItemSummary[]): readonly ItemSummary[] {
    if (isAdult(member.category)) {
      return items.map((item) => (item.adult === true ? item : { ...item, adult: true }));
    }
    if (languages.of(member.libraryKey).state.get().showAdult) return items;
    return items.filter((item) => item.adult !== true);
  }

  // --- Favourites -------------------------------------------------------------------------------
  const favourites = createLibraryFavourites({ library, records, languages, clock, log });
  const isFavourite = ({ libraryKey, itemKey }: ChannelSource): boolean =>
    favourites.has(libraryKey, itemKey);
  const starred = derived(
    [favourites.stars],
    () =>
      ({ sources }: GroupedChannel): boolean =>
        sources.some(isFavourite),
  );

  /** The libraries of the accounts that take part, each with the account its records play from. */
  function libraries(): readonly (readonly [LibraryKey, AccountId])[] {
    const firsts = new Map<LibraryKey, AccountId>();
    for (const id of view.takingPart.get()) {
      const libraryKey = deps.account(id)?.libraryKey;
      if (libraryKey !== undefined && !firsts.has(libraryKey)) firsts.set(libraryKey, id);
    }
    return [...firsts];
  }

  // --- Changes ----------------------------------------------------------------------------------
  const listeners = new Set<{ readonly run: (change: GroupedChange) => void }>();
  const following = new Map<AccountId, Unsubscribe>();
  let stops: readonly Unsubscribe[] = [];
  let hiding = 0;
  /** Stars being written: their changes are said once, at the end. */
  let starring = 0;
  let favouritesMoved = false;
  let shownBefore = '';

  function notify(change: GroupedChange): void {
    // One that an earlier listener of this change removed isn't called (ports/store.ts).
    for (const listener of [...listeners]) if (listeners.has(listener)) listener.run(change);
  }

  function revalidated(accountId: AccountId, { ref, changed }: Revalidated): void {
    if (!changed) return;
    if (ref.store === 'categories' && ref.kind === 'live') notify({ what: 'rail' });
    if (ref.store === 'items' && ref.kind === 'live') {
      notify({ what: 'channels', accountId, categoryId: ref.categoryId });
    }
  }

  function favouritesChanged(): void {
    if (starring > 0) favouritesMoved = true;
    else notify({ what: 'favourites' });
  }

  /** Who takes part, in order, and on which server: what the rail is made of. */
  const shown = (): string =>
    view.takingPart
      .get()
      .map((id) => `${id} ${deps.account(id)?.sourceKey ?? ''}`)
      .join('|');

  /** Follows the lists of the accounts that take part, while someone listens. */
  function follow(): void {
    const ids = listeners.size === 0 ? [] : view.takingPart.get();
    for (const [id, stop] of following) {
      if (ids.includes(id)) continue;
      stop();
      following.delete(id);
    }
    for (const id of ids) {
      if (following.has(id)) continue;
      following.set(
        id,
        data.catalogue(id).onRevalidated((event) => revalidated(id, event)),
      );
    }
  }

  function start(): void {
    shownBefore = shown();
    stops = [
      deps.accounts.subscribe(() => {
        const now = shown();
        if (now === shownBefore) return;
        shownBefore = now;
        follow();
        notify({ what: 'rail' });
      }),
      languages.onChanged(() => {
        if (hiding === 0) notify({ what: 'rail' });
      }),
      favourites.onChanged(favouritesChanged),
    ];
    follow();
  }

  function stop(): void {
    for (const each of stops) each();
    stops = [];
    follow();
  }

  return {
    rail(o = {}) {
      const load = loadOf(o);
      const ids = view.takingPart.get();
      for (const id of memos.keys()) if (!ids.includes(id)) memos.delete(id);
      const parts = ids.map((accountId): Part<AccountCategories> => ({
        accountId,
        load: () => categoriesOf(accountId, load),
      }));
      return gather('load-categories', parts, o, (loaded, notes) => ({
        groups: groupCategories(loaded),
        notes,
      }));
    },

    channels(group, o = {}) {
      const load = loadOf({ priority: 'visible', ...o });
      const parts = group.members
        .filter((member) => member.visible)
        .map((member): Part<MemberItems> => ({
          accountId: member.accountId,
          async load() {
            const { accountId, libraryKey, category } = member;
            const [items] = await Promise.all([
              read(accountId, 'load-category', load.signal, (c) =>
                c.items('live', category.id, load),
              ),
              languages.of(libraryKey).ready(),
              favourites.ready(libraryKey),
            ]);
            return { member, items: shownIn(member, items.data) };
          },
        }));
      return gather('load-category', parts, o, (loaded, notes) => ({
        rows: rowsOf(loaded, rules),
        notes,
      }));
    },

    async favourites() {
      const sources = await Promise.all(
        libraries().map(async ([libraryKey, accountId]) => {
          const list = await favourites.live(libraryKey);
          return list.flatMap((record) => sourcesOfRecord(accountId, record));
        }),
      );
      return mergeSources(sources.flat(), rules);
    },

    starred,

    async setFavourite(row, on) {
      const [first] = row.sources;
      const failed: unknown[] = [];
      starring += 1;
      try {
        if (!on) {
          await Promise.all(row.sources.map(({ libraryKey }) => favourites.ready(libraryKey)));
        }
        // Two accounts on one server have one record between them.
        const starredKeys = new Map(
          row.sources.filter(isFavourite).map((source) => [source.itemKey, source]),
        );
        await Promise.all(
          (on ? [first] : [...starredKeys.values()]).map((source) =>
            favourites.set(recordOf(source), on).catch((caught: unknown) => failed.push(caught)),
          ),
        );
      } finally {
        starring -= 1;
        if (starring === 0 && favouritesMoved) {
          favouritesMoved = false;
          notify({ what: 'favourites' });
        }
      }
      if (failed.length > 0) throw failAs(failed[0], 'save-library');
    },

    async nowNext(accountId, channels, o = {}) {
      let answer: ReadonlyMap<string, readonly Programme[]> | undefined;
      await turns.run(accountId, o.signal, async () => {
        answer = await catalogues.of(accountId).nowNext(channels, o);
      });
      // Aborted before its turn.
      if (answer === undefined) throw fail('UNKNOWN', 'load-epg');
      return answer;
    },

    async hide(group) {
      const written = new Set<string>();
      hiding += 1;
      try {
        for (const { accountId, libraryKey, category, visible } of group.members) {
          const at = `${libraryKey} ${category.id}`;
          if (!visible || written.has(at)) continue;
          written.add(at);
          const choices = languages.of(libraryKey);
          // An override is matched by name in the last list the service was given (ADR-0019 §3).
          const memo = memos.get(accountId);
          if (memo !== undefined) choices.visibleCategories('live', memo.list.data);
          await choices.setOverride('live', category, 'hide');
        }
      } finally {
        hiding -= 1;
        notify({ what: 'rail' });
      }
    },

    onChanged(listener) {
      const entry = { run: listener };
      listeners.add(entry);
      if (listeners.size === 1) start();
      return () => {
        if (listeners.delete(entry) && listeners.size === 0) stop();
      };
    },

    dispose() {
      listeners.clear();
      stop();
      favourites.dispose();
    },
  };
}
