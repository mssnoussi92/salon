// The channel list and the category list over a playing live channel (US-21; 05 §4.11.3,
// §4.11.4, §5.2 row 3, §5.4, §5.5, §6.2): framework-free, so its rules are tested without a view.
// - Opening shows the list the playing channel came from (its zap list, US-20), on the playing
//   channel; opening again shows it again (05 §5.5: "the playing channel wins"). Browsing changes
//   no channel (US-21 AC2).
// - The categories (Left, or the panel's title) are the provider's, in its order, minus those the
//   visibility rule hides (CORE-18b; US-63, US-49), with Favourites first while it has channels
//   (US-19 AC5); they load once, through the CatalogueService. A category chosen there loads alone
//   (AGENTS.md rule 5; "Loading Sports…", slow after 8 s with Cancel, 05 §4.15.1), Favourites from
//   the library's saved details (US-25 AC3). Its channels show without changing channel (AC3).
// - Choosing a channel tunes it through the zap path (`tune`: the banner within the press, the
//   stream through the controller's lease, AGENTS.md rule 4), with the list it was chosen in as the
//   next zap list, and closes the panels (AC2).
// - Back closes the topmost panel (05 §5.2 row 3); both close 10 s after the last input (AC4).
// - The star adds or removes a favourite (US-25 AC1: Right, OK), with Live TV's toasts.
// - Now/next (US-23b; 05 §4.11.3): the programme on now under each row's name, for the rows on
//   screen while the list shows (live/now-next.ts: 300 ms after they stay, a row that scrolls away
//   aborts its request, each answer kept 5 min); the lines move on at each minute while it is open.
// - Across the accounts (US-67b; ADR-0020 §4.8): a channel chosen from grouped Live TV hands over
//   its entry's rows, each from its own account. Its list shows them in that order; the categories
//   are grouped Live TV's entries (Favourites first while it has channels), each read through
//   GroupedLive, one category per account at a time; each row's star is its row's (§4.7), and its
//   now/next its own account's, never another provider's guide with this channel's ID (AC8).
// It holds items and keys only, never a stream URL (AGENTS.md rule 12), and logs nothing.
import {
  contextAt,
  librarySnapshotOf,
  type BadgeIndex,
  type CatalogueService,
  type GroupedChannel,
  type LiveGroup,
} from '@salon/core/app';
import {
  appError,
  AppFailure,
  splitItemKey,
  toAppError,
  type AppError,
  type Category,
  type ItemKey,
  type ItemSummary,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ChannelBanner,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
  type ZapEntry,
} from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { AppContext } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { visibleItemsOf } from '../browse/visible-items.ts';
import { zapEntriesOf } from '../home/rows.ts';
import {
  categoryEntriesOf,
  categoryOfList,
  FAVOURITES,
  FAVOURITES_ID,
  FAVOURITES_LIST,
  zapListIdOf,
} from '../live/lists.ts';
import { createProgrammes, type Programmes } from '../live/now-next.ts';
import {
  entryOfList,
  groupListIdOf,
  zapEntriesOfRows,
  type GroupedZapLists,
} from '../live/zap-rows.ts';
import type { GuideGroupedLists, PlayerGrouped } from './types.ts';

/** The panels close this long after the last input (US-21 AC4; 05 §7.5). */
export const GUIDE_IDLE_MS = 10_000;

/** "The provider is slow to answer." and Cancel show after this (05 §4.15.1). */
export const GUIDE_SLOW_MS = 8_000;

/** The programme lines move on at each minute. */
const MINUTE_MS = 60_000;

/** What is open: nothing, the channel list, or the categories beside it (05 §4.11.3). */
export type GuidePanel = 'closed' | 'channels' | 'categories';

/** A list of channels as the channel panel shows it, and as the next zap list. */
interface GuideList {
  /** The zap list's ID: `category:<id>` or `favourites` (live/lists.ts), or the one handed over. */
  readonly listId: string;
  /** Its category: a provider's ID, or FAVOURITES_ID; null when the list names none. */
  readonly categoryId: string | null;
  /** The same array the controller walks once a channel of it plays (ports `ZapEntry`). */
  readonly entries: readonly ZapEntry[];
}

export type GuideChannels =
  /** No list yet: a channel opened without one; the categories are open. */
  | { readonly s: 'none' }
  /** A category chosen over the video is loading; `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly categoryId: string; readonly slow: boolean }
  | { readonly s: 'ready'; readonly list: GuideList }
  | { readonly s: 'failed'; readonly categoryId: string; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled'; readonly categoryId: string };

export type GuideRail =
  | { readonly s: 'loading' }
  /** The visible categories in the provider's order, Favourites first; `total`: all of them. */
  | { readonly s: 'ready'; readonly shown: readonly Category[]; readonly total: number }
  | { readonly s: 'failed'; readonly error: AppError };

export interface ChannelGuide {
  readonly panel: ReadableStore<GuidePanel>;
  readonly channels: ReadableStore<GuideChannels>;
  readonly rail: ReadableStore<GuideRail>;
  /** The category of the channel panel's list (Favourites included), once the rail knows it. */
  readonly category: ReadableStore<Category | null>;
  /** The channel playing, or the one a zap aims at: ▶ on its row, and where the list opens. */
  readonly playing: ReadableStore<ItemKey | null>;
  /** Whether a channel is a favourite (its star): a new function only when a star changed. */
  readonly starred: ReadableStore<(itemKey: ItemKey) => boolean>;
  /** The rows have a star: the app has a library (CORE-11b). */
  readonly stars: boolean;
  /** Each channel's programmes, by `ItemSummary.id`, for the rows on screen (US-23b). */
  readonly programmes: ReadableStore<Programmes>;
  /** The wall clock of the programme lines, moved on at each minute while the list is open. */
  readonly now: ReadableStore<number>;
  /** The rows on screen of the channel list changed; null: it isn't on screen. */
  visible(range: IndexRange | null): void;
  /** OK on the picture, the List button: the list the playing channel came from, on it. */
  open(): void;
  /** Left from the list, or its title: the categories beside it (US-21 AC3). */
  openCategories(): void;
  /** Right or Back on the categories (05 §5.4): the channel list again. */
  closeCategories(): void;
  /** Back: the topmost panel closes (05 §5.2 row 3). */
  back(): void;
  /** Both panels close: a tap on the picture, ✕, the 10-s count, a choice. */
  close(): void;
  /** OK on a category: its channels in the channel panel, the categories closed. */
  select(categoryId: string): void;
  /** OK on a channel of the list shown: it plays through the zap path and the panels close. */
  choose(entry: ZapEntry): void;
  /** The star (US-25 AC1): a toast says which, or that it couldn't be saved. */
  toggleFavourite(entry: ZapEntry): void;
  /** Loads again what failed or was cancelled: the categories, or the category shown. */
  retry(): void;
  /** Stops a slow load (05 §4.15.1). */
  cancel(): void;
  /** Any input while open: the 10-s count starts again (US-21 AC4). */
  input(): void;
  dispose(): void;
}

/** Grouped Live TV, for a channel chosen from one of its entries (US-67b). */
export interface GuideGrouped {
  /** The lists across the accounts: its entries, their rows, the stars, now/next by account. */
  readonly lists: GuideGroupedLists;
  /** Where each grouped zap list's rows are kept: the handed one's, and each one chosen here. */
  readonly zap: Pick<GroupedZapLists, 'keep' | 'rowsOf'>;
}

export interface GuideDeps {
  readonly ctx: AppContext;
  readonly catalogue: CatalogueService;
  /**
   * Grouped Live TV's lists, once Live TV loaded them. The guide is grouped when the handed list is
   * one of its entries' (`zap.rowsOf`); otherwise this changes nothing.
   */
  readonly grouped?: GuideGrouped;
  /** The handed-over channel: its account, and its zap list, the first list shown. */
  readonly item: PlayContext;
  /** The channel the top bar names (`Zapping.channel`): the one playing, or a zap's target. */
  readonly channel: ReadableStore<ChannelBanner | null>;
  /** The zap path (`Zapping.tune`, through the model): plays `ctx` as a zap's target. */
  readonly tune: (ctx: PlayContext) => void;
}

/** The handed-over list as the guide shows it; null with none, or an empty one. */
function listOf(ctx: PlayContext): GuideList | null {
  const list = ctx.zapList;
  if (list === undefined || list.entries.length === 0) return null;
  const categoryId = categoryOfList(list.listId) ?? entryOfList(list.listId);
  return { listId: list.listId, categoryId, entries: list.entries };
}

/** The category ID a channel panel's state is about. */
function categoryIdOf(state: GuideChannels): string | null {
  switch (state.s) {
    case 'none':
      return null;
    case 'ready':
      return state.list.categoryId;
    default:
      return state.categoryId;
  }
}

const NO_BADGES = writable<BadgeIndex | null>(null);
const NO_ROWS: readonly ZapEntry[] = [];

/** A channel the provider gives an EPG ID: the others have no programme to ask for (US-19). */
const hasEpg = (channel: ItemSummary): boolean =>
  channel.epgChannelId !== undefined && channel.epgChannelId !== '';

/** A grouped entry as the rail shows it: a category's shape, its key as its ID (05 §4.6). */
const categoryOfGroup = (group: LiveGroup, order: number): Category => ({
  kind: 'live',
  id: group.key,
  name: group.name,
  order,
  adult: false,
  langTags: [],
});

/** The guide's grouped deps from the player's (US-67b): once Live TV has loaded its lists. */
export function groupedGuide(grouped: PlayerGrouped | undefined): {
  readonly grouped?: GuideGrouped;
} {
  const lists = grouped?.lists() ?? null;
  return grouped === undefined || lists === null ? {} : { grouped: { lists, zap: grouped.zap } };
}

/** The grouped lists, when the handed list is a grouped entry's; null otherwise. */
function groupedOf(deps: GuideDeps): GuideGrouped | null {
  const { grouped, item } = deps;
  const entries = item.zapList?.entries;
  return grouped !== undefined && entries !== undefined && grouped.zap.rowsOf(entries) !== null
    ? grouped
    : null;
}

export function createChannelGuide(deps: GuideDeps): ChannelGuide {
  const { ctx, catalogue, item, tune } = deps;
  const { clock } = ctx;
  const { languages, library } = ctx.services;
  const libraryKey = splitItemKey(item.itemKey)?.libraryKey ?? null;
  const visibleChannels = visibleItemsOf(languages, 'live');
  const favourites = library?.favourites.live;
  const grouped = groupedOf(deps);
  /** Grouped: each rail entry's group, by its key. */
  let groupsByKey = new Map<string, LiveGroup>();
  /** Grouped: every taking-part library's favourite channels, as last read. */
  let groupedFavourites: readonly GroupedChannel[] = [];

  /** The list the playing channel came from: the handed one, then the one a choice was made in. */
  let home = listOf(item);
  /** Every live category, in the provider's order, once loaded. */
  let all: readonly Category[] = [];
  let loaded = false;
  let disposed = false;

  const panel = writable<GuidePanel>('closed');
  const channels = writable<GuideChannels>(
    home === null ? { s: 'none' } : { s: 'ready', list: home },
  );
  const rail = writable<GuideRail>({ s: 'loading' });

  let railLoad: AbortController | undefined;
  let channelsLoad: AbortController | undefined;
  let slowTimer: Unsubscribe | undefined;
  let idleTimer: Unsubscribe | undefined;
  let lastInput = 0;

  // Each row's programmes by its ItemKey: two accounts may give two channels one ID. A grouped row
  // asks its own account (ADR-0020 §4.8), the others the catalogue of the channel handed over.
  const rows = createProgrammes<ZapEntry>({
    clock,
    keyOf: (entry) => entry.itemKey,
    ask(entry, signal) {
      const { id } = entry.item;
      const answer =
        grouped === null
          ? catalogue.nowNext([entry.item], { signal })
          : grouped.lists.nowNext(entry.accountId ?? item.accountId, [entry.item], { signal });
      return answer.then((answers) => answers.get(id));
    },
  });
  const now = writable(clock.now());
  let minuteTimer: Unsubscribe | undefined;
  /** The channel list's rows on screen, as its list reported them; null while it isn't shown. */
  let onScreen: IndexRange | null = null;
  /** The entries `onScreen` counts in: another list's range means nothing until it reports. */
  let rangeOf: readonly ZapEntry[] | null = null;

  const category = derived([channels, rail], ([state]) => {
    const id = categoryIdOf(state);
    if (id === null) return null;
    if (id === FAVOURITES_ID) return FAVOURITES;
    return all.find((each) => each.id === id) ?? null;
  });
  const playing = derived([deps.channel], ([banner]) => banner?.itemKey ?? null);
  const badges: ReadableStore<BadgeIndex | null> = library?.badges ?? NO_BADGES;
  const starred =
    grouped === null
      ? derived(
          [badges],
          ([index]) =>
            (itemKey: ItemKey): boolean =>
              index !== null && index.get(itemKey).fav,
        )
      : // A grouped row is a favourite when one of its sources is (ADR-0020 §4.7).
        derived([grouped.lists.starred, channels], ([isStarred]) => (itemKey: ItemKey): boolean => {
          const row = rowOf(itemKey);
          return row !== undefined && isStarred(row);
        });

  /** Grouped: the row of the list shown whose entry is `itemKey`. */
  function rowOf(itemKey: ItemKey): GroupedChannel | undefined {
    const state = channels.get();
    if (grouped === null || state.s !== 'ready') return undefined;
    const { entries } = state.list;
    const index = entries.findIndex((entry) => entry.itemKey === itemKey);
    return index < 0 ? undefined : grouped.zap.rowsOf(entries)?.[index];
  }

  /**
   * Now/next for the rows on screen: their channels with an EPG ID; Favourites' channels all, as
   * their saved details hold none (Live TV's rule).
   */
  function showRows(): void {
    const state = channels.get();
    if (
      panel.get() === 'closed' ||
      onScreen === null ||
      state.s !== 'ready' ||
      state.list.entries !== rangeOf
    ) {
      rows.show(NO_ROWS);
      return;
    }
    const all = state.list.categoryId === FAVOURITES_ID;
    const shown: ZapEntry[] = [];
    for (const entry of state.list.entries.slice(onScreen.start, onScreen.end)) {
      if (all || hasEpg(entry.item)) shown.push(entry);
    }
    rows.show(shown);
  }

  /** The programme lines' clock, while open; the rows whose answer is 5 min old are asked again. */
  function tick(): void {
    const at = clock.now();
    now.set(at);
    rows.refresh();
    minuteTimer = clock.after(MINUTE_MS - (at % MINUTE_MS), tick);
  }

  const stopTick = (): void => {
    minuteTimer?.();
    minuteTimer = undefined;
  };

  const toast = (key: MessageKey & `live.favourite.${string}`): void => {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };

  /** The rail now: Favourites first while it has channels (05 §4.6), then the visible ones. */
  function publish(): void {
    if (!loaded) return;
    const visible =
      languages === undefined || grouped !== null ? all : languages.visibleCategories('live', all);
    const withFavourites =
      (grouped === null ? (favourites?.get().length ?? 0) : groupedFavourites.length) > 0;
    rail.set({
      s: 'ready',
      shown: withFavourites ? [FAVOURITES, ...visible] : visible,
      total: all.length,
    });
  }

  /**
   * The rail's categories: the provider's, or grouped Live TV's entries with the favourites across
   * the accounts (which never fail).
   */
  function railOf(signal: AbortSignal): Promise<readonly Category[]> {
    if (grouped === null) {
      return catalogue.categories('live', { priority: 'user', signal }).then(({ data }) => data);
    }
    const { lists } = grouped;
    return Promise.all([
      lists.rail({ priority: 'user', signal }),
      lists.favourites().catch(() => groupedFavourites),
    ]).then(([{ groups }, liked]) => {
      groupedFavourites = liked;
      groupsByKey = new Map(groups.map((group) => [group.key, group]));
      return groups.map(categoryOfGroup);
    });
  }

  function loadRail(): void {
    railLoad?.abort();
    const ask = new AbortController();
    railLoad = ask;
    rail.set({ s: 'loading' });
    railOf(ask.signal).then(
      (categories) => {
        if (ask.signal.aborted || disposed) return;
        railLoad = undefined;
        all = categories;
        loaded = true;
        publish();
      },
      (caught: unknown) => {
        if (ask.signal.aborted || disposed) return;
        railLoad = undefined;
        rail.set({ s: 'failed', error: toAppError(caught, 'load-categories') });
      },
    );
  }

  /** The categories, once: the first time a panel opens, or again after they failed. */
  function wantRail(): void {
    if (loaded || railLoad !== undefined) return;
    loadRail();
  }

  const stopSlow = (): void => {
    slowTimer?.();
    slowTimer = undefined;
  };
  const stopLoad = (): void => {
    channelsLoad?.abort();
    channelsLoad = undefined;
    stopSlow();
  };
  const stopIdle = (): void => {
    idleTimer?.();
    idleTimer = undefined;
  };

  /** The 10-s count (US-21 AC4): one timer, re-armed for the rest when input came since. */
  function due(): void {
    idleTimer = undefined;
    if (panel.get() === 'closed') return;
    const rest = lastInput + GUIDE_IDLE_MS - clock.monotonic();
    if (rest > 0) idleTimer = clock.after(rest, due);
    else close();
  }

  function input(): void {
    if (disposed || panel.get() === 'closed') return;
    lastInput = clock.monotonic();
    idleTimer ??= clock.after(GUIDE_IDLE_MS, due);
  }

  function close(): void {
    stopIdle();
    stopLoad();
    stopTick();
    panel.set('closed');
    onScreen = null;
    showRows();
  }

  function closeCategories(): void {
    if (panel.get() !== 'categories') return;
    // A channel opened without a list has nothing behind the categories.
    if (channels.get().s === 'none') {
      close();
      return;
    }
    panel.set('channels');
    input();
  }

  /** A provider category's channels, through the CatalogueService alone (AGENTS.md rule 5). */
  function loadChannels(chosen: Category): void {
    stopLoad();
    channels.set({ s: 'loading', categoryId: chosen.id, slow: false });
    slowTimer = clock.after(GUIDE_SLOW_MS, () => {
      slowTimer = undefined;
      const now = channels.get();
      if (now.s === 'loading' && now.categoryId === chosen.id) channels.set({ ...now, slow: true });
    });
    const ask = new AbortController();
    channelsLoad = ask;
    listFor(chosen, ask.signal).then(
      (list) => {
        if (ask.signal.aborted || disposed) return;
        stopSlow();
        channels.set({ s: 'ready', list });
      },
      (caught: unknown) => {
        if (ask.signal.aborted || disposed) return;
        stopSlow();
        channels.set({
          s: 'failed',
          categoryId: chosen.id,
          error: toAppError(caught, 'load-category'),
        });
      },
    );
  }

  /**
   * A category's channels as a list: the provider's through the visibility rule, or a grouped
   * entry's rows, each from its own account, kept with their rows (US-67b).
   */
  function listFor(chosen: Category, signal: AbortSignal): Promise<GuideList> {
    if (grouped === null) {
      return catalogue.items('live', chosen.id, { priority: 'user', signal }).then((cached) => {
        const shown = visibleChannels(cached.data, chosen);
        const entries = libraryKey === null ? [] : categoryEntriesOf(libraryKey, chosen, shown);
        return { listId: zapListIdOf(chosen.id), categoryId: chosen.id, entries };
      });
    }
    const group = groupsByKey.get(chosen.id);
    if (group === undefined) {
      return Promise.reject(new AppFailure(appError('UNKNOWN', 'load-category')));
    }
    return grouped.lists
      .channels(group, { signal })
      .then(({ rows: found }) => groupedList(chosen.id, found));
  }

  /** Grouped rows as a list, kept with them so a failed row's other sources are known (§4.9). */
  function groupedList(id: string, found: readonly GroupedChannel[]): GuideList {
    const entries = zapEntriesOfRows(found);
    grouped?.zap.keep(entries, found);
    return { listId: groupListIdOf(id), categoryId: id, entries };
  }

  /** The category `id` of the rail, or Favourites. */
  function categoryById(id: string): Category | undefined {
    if (id === FAVOURITES_ID) return FAVOURITES;
    const state = rail.get();
    return state.s === 'ready' ? state.shown.find((each) => each.id === id) : undefined;
  }

  /** Shows `chosen`'s channels: the list the playing channel came from, Favourites, or a load. */
  function show(chosen: Category): void {
    stopLoad();
    if (home !== null && home.categoryId === chosen.id) {
      channels.set({ s: 'ready', list: home });
    } else if (chosen.id === FAVOURITES_ID && grouped !== null) {
      channels.set({ s: 'ready', list: groupedList(FAVOURITES_ID, groupedFavourites) });
    } else if (chosen.id === FAVOURITES_ID) {
      const entries = zapEntriesOf(favourites?.get() ?? []);
      channels.set({
        s: 'ready',
        list: { listId: FAVOURITES_LIST, categoryId: FAVOURITES_ID, entries },
      });
    } else {
      loadChannels(chosen);
    }
  }

  const stops: Unsubscribe[] = [];
  // Another list (a category chosen here, the handed one again): its rows report their own range.
  stops.push(channels.subscribe(showRows));
  if (languages !== undefined) stops.push(languages.state.subscribe(publish));
  if (favourites !== undefined) stops.push(favourites.subscribe(publish));
  if (grouped !== null) {
    // A star here, or on another screen: Favourites joins or leaves the rail once it is read.
    let first = true;
    stops.push(
      grouped.lists.starred.subscribe(() => {
        if (first || !loaded) {
          first = false;
          return;
        }
        grouped.lists.favourites().then(
          (liked) => {
            if (disposed) return;
            groupedFavourites = liked;
            publish();
          },
          () => undefined,
        );
      }),
    );
  }

  return {
    panel,
    channels,
    rail,
    category,
    playing,
    starred,
    stars: library !== undefined,
    programmes: rows.programmes,
    now,

    visible(range) {
      const state = channels.get();
      onScreen = range;
      rangeOf = range === null || state.s !== 'ready' ? null : state.list.entries;
      showRows();
    },

    open() {
      if (disposed) return;
      wantRail();
      stopLoad();
      stopIdle();
      if (minuteTimer === undefined) tick();
      if (home === null) {
        channels.set({ s: 'none' });
        panel.set('categories');
      } else {
        // 05 §5.5: reopened, the list shows the playing channel again.
        channels.set({ s: 'ready', list: home });
        panel.set('channels');
      }
      input();
    },

    openCategories() {
      if (panel.get() === 'closed') return;
      wantRail();
      panel.set('categories');
      input();
    },

    closeCategories,

    back() {
      if (panel.get() === 'categories') closeCategories();
      else close();
    },

    close,

    select(categoryId) {
      if (panel.get() === 'closed') return;
      const chosen = categoryById(categoryId);
      if (chosen === undefined) return;
      const now = channels.get();
      // The list already shown, or loading: nothing to load again.
      const same = categoryIdOf(now) === categoryId && (now.s === 'ready' || now.s === 'loading');
      if (!same) show(chosen);
      panel.set('channels');
      input();
    },

    choose(entry) {
      const now = channels.get();
      if (panel.get() === 'closed' || now.s !== 'ready') return;
      const { list } = now;
      const index = list.entries.indexOf(entry);
      if (index < 0) return;
      // As the controller builds a zap's target (ports `ZapEntry`): the list's own array, the
      // account handed over, the entry's own hint (Favourites mix categories, ADR-0019 §6).
      const base: PlayContext = {
        accountId: item.accountId,
        item: entry.item,
        itemKey: entry.itemKey,
        zapList: { listId: list.listId, entries: list.entries, index },
      };
      home = list;
      close();
      tune(contextAt(base, index) ?? base);
    },

    toggleFavourite(entry) {
      input();
      if (grouped !== null) {
        // The row's star (ADR-0020 §4.7): on, its first source's; off, every source's.
        const row = rowOf(entry.itemKey);
        if (row === undefined) return;
        const on = !grouped.lists.starred.get()(row);
        grouped.lists.setFavourite(row, on).then(
          () => toast(on ? 'live.favourite.added' : 'live.favourite.removed'),
          () => toast('live.favourite.unsaved'),
        );
        return;
      }
      const parts = splitItemKey(entry.itemKey);
      if (library === undefined || parts === null) return;
      // What the library keeps of the channel: its details and its list's tags; an adult
      // category's channels are marked adult already (browse/visible-items.ts).
      const tags = entry.langHint;
      const snapshot = librarySnapshotOf(
        parts.libraryKey,
        entry.item,
        tags === undefined ? {} : { langTags: tags },
      );
      library.toggleFavourite(snapshot).then(
        (on) => toast(on ? 'live.favourite.added' : 'live.favourite.removed'),
        // The library has put the star back; nothing else changed.
        () => toast('live.favourite.unsaved'),
      );
    },

    retry() {
      input();
      if (rail.get().s === 'failed') loadRail();
      const now = channels.get();
      if (now.s !== 'failed' && now.s !== 'cancelled') return;
      const chosen = categoryById(now.categoryId);
      if (chosen !== undefined) show(chosen);
    },

    cancel() {
      input();
      const now = channels.get();
      if (now.s !== 'loading') return;
      stopLoad();
      channels.set({ s: 'cancelled', categoryId: now.categoryId });
    },

    input,

    dispose() {
      disposed = true;
      stopIdle();
      stopLoad();
      stopTick();
      rows.dispose();
      railLoad?.abort();
      for (const stop of stops.splice(0)) stop();
    },
  };
}
