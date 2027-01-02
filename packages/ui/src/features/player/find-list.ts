// The list of a channel that was resumed without one (US-16, US-20; the owner's remark of 2 January 2027):
// what Up, Down, CH±, the swipe and the channel list walk, found while the channel plays. A chunk of its
// own, asked for only then. In this order, the first that has the channel:
// 1. the list it was watched from: a category of Salon's, of every account's, or its provider's;
// 2. the favourites, when it is one of two or more: Home gives them, nothing is read;
// 3. the category where Live TV would show it: Salon's own that holds its list (US-72), or the
//    accounts' together, as the household chose (../live/which-list.ts);
// 4. its provider's category, which the device may have kept when the server is silent.
// One category at a time (AGENTS.md rule 5). Beside a picture Salon's reader takes one list of each
// server by itself: the channel's own is asked first, so the channel is in, and its neighbours with it.
// Another account may come first in the channel's row: the entry is the source that plays, so Up then
// Down comes back to it. 1 and 3 have FIND_WITHIN_MS in all. Items and keys only, never a stream URL
// (AGENTS.md rule 12); nothing is logged.
import type {
  CatalogueService,
  CategoryGroup,
  ContentLanguageService,
  GroupedChannel,
  SalonEntry,
  SalonRail,
} from '@salon/core/app';
import { salonCategoryOf, splitItemKey, type SalonCategoryId } from '@salon/core/domain';
import type { Clock, PlayContext, ReadableStore } from '@salon/core/ports';
import { visibleItemsOf } from '../browse/visible-items.ts';
import { categoryEntriesOf, categoryOfList, zapListIdOf } from '../live/lists.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import type { GroupedLists, SalonLive } from '../live/types.ts';
import { hasSalon, isGrouped } from '../live/which-list.ts';
import { entryOfList, groupListIdOf, zapEntriesWith } from '../live/zap-rows.ts';
import type { PlayerGrouped, WatchedFrom } from './types.ts';

/** The lists across the accounts have this long; then the channel's provider's own category. */
export const FIND_WITHIN_MS = 8_000;

export type ZapList = NonNullable<PlayContext['zapList']>;

export interface FindDeps {
  readonly clock: Pick<Clock, 'after'>;
  /** The channel's own account's. */
  readonly catalogue: Pick<CatalogueService, 'categories' | 'items'>;
  readonly languages?: ContentLanguageService | undefined;
  /** Absent: one account. */
  readonly grouped?: Pick<PlayerGrouped, 'accounts' | 'zap'> | undefined;
}

/** An entry of a rail, or a row under it, with the channel's own list in it. */
interface Holding {
  readonly id: string;
  readonly lists: CategoryGroup;
}

type Rows = readonly GroupedChannel[];

/** What `begin` gives to its `done`, or null at the signal's abort; what it began is stopped then. */
function until<T>(
  signal: AbortSignal,
  begin: (done: (found: T | null) => void) => (() => void) | undefined,
): Promise<T | null> {
  return new Promise((resolve) => {
    let stop = (): void => undefined;
    let isDone = false;
    const done = (found: T | null): void => {
      if (isDone) return;
      isDone = true;
      stop();
      signal.removeEventListener('abort', onAbort);
      resolve(found);
    };
    const onAbort = (): void => done(null);
    signal.addEventListener('abort', onAbort);
    stop = begin(done) ?? stop;
    // It was done within the call, or there was no time left.
    if (isDone) stop();
    else if (signal.aborted) done(null);
  });
}

const orNull = <T>(answer: Promise<T | null> | undefined, signal: AbortSignal): Promise<T | null> =>
  until(signal, (done) => {
    (answer ?? Promise.resolve(null)).then(done, () => done(null));
    return undefined;
  });

/** What `pick` makes of the store's state, as soon as it isn't undefined. */
const pickFrom = <T, R>(
  store: ReadableStore<T>,
  signal: AbortSignal,
  pick: (state: T) => R | null | undefined,
): Promise<R | null> =>
  until(signal, (done) => {
    const look = (): void => {
      const found = pick(store.get());
      if (found !== undefined) done(found);
    };
    const stop = store.subscribe(look);
    look();
    return stop;
  });

/** Salon's category that a list's entry is, or is under (`live/ar/general/eg`); undefined: none. */
const salonOf = (entryId: string) => salonCategoryOf(entryId.split('/').slice(0, 3).join('/'));

/** Never rejects: null when no list has the channel, or none came. */
export async function findList(
  deps: FindDeps,
  channel: PlayContext,
  from: WatchedFrom,
  signal: AbortSignal,
): Promise<ZapList | null> {
  const { clock, catalogue, languages, grouped } = deps;
  const { item, itemKey, accountId } = channel;

  const isOwn = (member: CategoryGroup['members'][number]): boolean =>
    member.visible &&
    member.accountId === accountId &&
    item.categoryIds.includes(member.category.id);
  const holding = (id: string, lists: CategoryGroup | null | undefined): Holding | undefined =>
    lists?.members.some(isOwn) === true ? { id, lists } : undefined;

  // --- Rows, and the channel's place among them ---------------------------------------------------
  function placeIn(rows: Rows) {
    for (const [index, { sources }] of rows.entries()) {
      const own = sources.filter((source) => source.itemKey === itemKey);
      const source = own.find((one) => one.accountId === accountId) ?? own[0];
      if (source !== undefined) return { index, source };
    }
    return undefined;
  }

  function listOf(id: string, rows: Rows | null): ZapList | null {
    const place = placeIn(rows ?? []);
    if (rows === null || place === undefined) return null;
    const entries = zapEntriesWith(rows, place);
    grouped?.zap.keep(entries, rows);
    return { listId: groupListIdOf(id), entries, index: place.index };
  }

  /** Rows that may still grow: whole, or a second after the channel is among them, the latest then. */
  function rowsFrom(
    stop: AbortSignal,
    begin: (took: (rows: Rows, isWhole: boolean) => void, failed: () => void) => () => void,
  ): Promise<Rows | null> {
    return until(stop, (done) => {
      let latest: Rows = [];
      let wait: (() => void) | undefined;
      const end = begin(
        (rows, isWhole) => {
          latest = rows;
          if (isWhole) done(rows);
          else if (placeIn(rows) !== undefined) {
            wait ??= clock.after(PARTIAL_WAIT_MS, () => done(latest));
          }
        },
        () => done(null),
      );
      return () => {
        wait?.();
        end();
      };
    });
  }

  // --- Salon's own categories ---------------------------------------------------------------------
  const ofEntry = (entry: SalonEntry | null | undefined): Holding | undefined =>
    entry == null ? undefined : holding(entry.category.id, entry.lists);

  /** The entry kept, or its row; the one it has folded into, when that one holds the channel's list. */
  function keptIn(salon: SalonLive, rail: SalonRail, id: string): Holding | undefined {
    const category = salonOf(id);
    if (category === undefined) return undefined;
    const entry = salon.entryIn(rail, { entry: category.id });
    const row = entry?.narrowBy.find(
      ({ lists }) => lists !== null && [lists.key, `${category.id}/${lists.key}`].includes(id),
    );
    return holding(id, row?.lists) ?? ofEntry(entry);
  }

  /** One that holds the channel's own list, of the language of the entry kept if there is one. */
  function holdingIn(salon: SalonLive, rail: SalonRail, like?: SalonCategoryId) {
    for (const categoryId of item.categoryIds) {
      const member = { accountId, categoryId };
      const found =
        (like && ofEntry(salon.entryIn(rail, { entry: like, member }))) ??
        ofEntry(salon.entryIn(rail, { member }));
      if (found !== undefined) return found;
    }
    return undefined;
  }

  async function ofSalon(
    salon: SalonLive,
    stop: AbortSignal,
    find: (rail: SalonRail) => Holding | undefined,
    open: SalonCategoryId | null = null,
  ): Promise<ZapList | null> {
    const visit = salon.rails.open(open);
    const found = await pickFrom(visit.state, stop, (state) => {
      if (state.s === 'loading') return undefined;
      if (state.s === 'failed') return null;
      // Until the rail is settled, an entry may still come.
      return find(state.rail) ?? (state.rail.settled ? null : undefined);
    });
    visit.close();
    if (found === null) return null;
    const { members } = found.lists;
    const own = members.filter(isOwn);
    const rows = await rowsFrom(stop, (took, failed) => {
      const channels = salon.channels.open({
        ...found.lists,
        members: [...own, ...members.filter((member) => !own.includes(member))],
      });
      const look = (): void => {
        const state = channels.state.get();
        if (state.s === 'failed') failed();
        else if (state.s === 'ready') {
          const { rest, read } = state.reading;
          // While the first list goes in, slice by slice, its end isn't there.
          if (rest !== 'coming') took(state.rows, true);
          else if (read > 0) took(state.rows, false);
        }
      };
      const unsubscribe = channels.state.subscribe(look);
      look();
      return () => {
        unsubscribe();
        channels.close();
      };
    });
    return listOf(found.id, rows);
  }

  // --- The providers' categories --------------------------------------------------------------------
  /** The accounts' categories together: the entry `kept`, or the one that holds the channel's own. */
  async function ofGroups(
    lists: GroupedLists,
    stop: AbortSignal,
    kept?: string,
  ): Promise<ZapList | null> {
    const ask = new AbortController();
    const load = { priority: 'visible', signal: ask.signal } as const;
    const found = await until<Holding>(stop, (done) => {
      const look = (groups: readonly CategoryGroup[]): Holding | undefined =>
        groups
          .filter(({ key }) => kept === undefined || key === kept)
          .map((group) => holding(group.key, group))
          .find((one) => one !== undefined);
      const onPartial = ({ groups }: { readonly groups: readonly CategoryGroup[] }): void => {
        const one = look(groups);
        if (one !== undefined) done(one);
      };
      lists.rail({ ...load, onPartial }).then(
        ({ groups }) => done(look(groups) ?? null),
        () => done(null),
      );
      return undefined;
    });
    const rows =
      found === null
        ? null
        : await rowsFrom(stop, (took, failed) => {
            const onPartial = (soFar: { readonly rows: Rows }): void => took(soFar.rows, false);
            lists
              .channels(found.lists, { signal: ask.signal, onPartial })
              .then((whole) => took(whole.rows, true), failed);
            return () => undefined;
          });
    // What is still asked for the accounts that are late: the channel list reads them when it opens.
    ask.abort();
    return found === null ? null : listOf(found.id, rows);
  }

  /** The category `kept`, or the channel's own, of its account alone. */
  async function ofCategory(stop: AbortSignal, kept?: string): Promise<ZapList | null> {
    const libraryKey = splitItemKey(itemKey)?.libraryKey;
    if (libraryKey === undefined) return null;
    const load = { priority: 'user', signal: stop } as const;
    const { data: all } = await catalogue.categories('live', load);
    const shown = languages?.visibleCategories('live', all) ?? all;
    for (const id of kept === undefined ? item.categoryIds : [kept]) {
      const category = shown.find((each) => each.id === id);
      if (category === undefined) continue;
      const { data } = await catalogue.items('live', id, load);
      const channels = visibleItemsOf(languages, 'live')(data, category);
      const entries = categoryEntriesOf(libraryKey, category, channels);
      const index = entries.findIndex((entry) => entry.itemKey === itemKey);
      if (index !== -1) return { listId: zapListIdOf(id), entries, index };
    }
    return null;
  }

  // --- In their order -------------------------------------------------------------------------------
  const { listId = '', favourites } = from;
  const keptCategory = categoryOfList(listId);
  const keptEntry = entryOfList(listId);

  /** 1 to 3. */
  async function inLiveTv(stop: AbortSignal): Promise<ZapList | null> {
    if (keptCategory !== null) {
      // The channel's own category is the last resort too: it isn't hurried.
      const isLast = item.categoryIds.includes(keptCategory);
      const own = await orNull(ofCategory(isLast ? signal : stop, keptCategory), signal);
      if (own !== null) return own;
    }
    const accounts = grouped?.accounts;
    const [lists, salon] = await Promise.all([
      orNull(accounts?.lists(), stop),
      orNull(accounts?.salon?.(), stop),
    ]);
    const there = { accounts, lists, salon };
    const own = salon !== null && hasSalon(there) ? salon : null;
    const together = lists !== null && isGrouped(there) ? lists : null;
    const like = keptEntry === null ? undefined : salonOf(keptEntry)?.id;
    let found: ZapList | null = null;
    if (keptEntry !== null && like === undefined) {
      if (together !== null) found = await ofGroups(together, stop, keptEntry);
    } else if (keptEntry !== null && own !== null) {
      found = await ofSalon(own, stop, (rail) => keptIn(own, rail, keptEntry), like);
    }
    if (found !== null || favourites !== undefined) return found ?? favourites ?? null;
    if (own?.view() === 'salon') return ofSalon(own, stop, (rail) => holdingIn(own, rail, like));
    return together === null ? null : ofGroups(together, stop);
  }

  const soon = new AbortController();
  const stop = (): void => soon.abort();
  const cancel = clock.after(FIND_WITHIN_MS, stop);
  signal.addEventListener('abort', stop);
  const found = await orNull(inLiveTv(soon.signal), signal);
  cancel();
  signal.removeEventListener('abort', stop);
  if (found !== null || signal.aborted) return found;
  return orNull(ofCategory(signal), signal);
}
