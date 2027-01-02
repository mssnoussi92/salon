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
// - Accounts answer at their own pace there (CHORE-LIVE-15), and one that is down takes a minute or
//   two to fail (03 §6.2): the categories and an entry's rows show what is in by Live TV's rule (live/parts.ts),
//   and the list's foot says who is awaited or didn't answer. The rest joins the rows on screen,
//   each known by its row's key, so the focus and the scroll stay on their channel.
// - A channel chosen from a part zaps through that part, in the order seen. The list the playing
//   channel came from is read behind the rows on screen the first time it shows, as Live TV or a
//   choice here may have handed over a part; what an account adds joins it, and as the panels close
//   the channel playing walks the longer list (`relist`: no new stream).
// - An account left out is asked again each time the list opens (CHORE-PLAYER-15; Live TV asks again
//   when it opens too), behind the rows and the categories on screen. When an entry's accounts all
//   fail, or the categories', the failure is about the first one asked (`failing`): its panel then
//   offers that account's details, not the ones of the account in use.
// - Docked (UI-18; J17): on the upright Fold the channel list is always there, on the player's second
//   page. No panel is open then: the rows, their programmes and the minute go on, a channel chosen
//   leaves the list where it is, and only the categories open in its place, and close after 10 s.
// It holds items and keys only, never a stream URL (AGENTS.md rule 12), and logs nothing.
import {
  contextAt,
  librarySnapshotOf,
  type BadgeIndex,
  type CatalogueService,
  type ChannelSource,
  type GroupedChannel,
  type GroupedChannels,
  type GroupedRail,
  type GroupNote,
  type LiveGroup,
} from '@salon/core/app';
import {
  splitItemKey,
  toAppError,
  type AccountId,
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
import type { AccountPages, AppContext } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { visibleItemsOf } from '../browse/visible-items.ts';
import {
  categoryEntriesOf,
  categoryOfList,
  FAVOURITES,
  FAVOURITES_ID,
  FAVOURITES_LIST,
  zapEntriesOf,
  zapListIdOf,
} from '../live/lists.ts';
import type { SheetChannels } from '../live/channel-sheet.tsx';
import { lookElsewhere } from '../live/elsewhere.ts';
import type { AcrossAccounts } from '../live/live-view.ts';
import { createProgrammes, type Programmes } from '../live/now-next.ts';
import {
  accountsIn,
  accountsOf,
  firstIsIn,
  firstOf,
  held,
  membersOf,
  noted,
} from '../live/parts.ts';
import {
  entryOfList,
  groupListIdOf,
  zapEntriesWith,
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
  /**
   * Across the accounts: who is still being read and who is left out (CHORE-LIVE-15), and the
   * account a failure on screen is about.
   */
  readonly across?: Pick<AcrossAccounts<never>, 'notes' | 'awaiting' | 'failing'> | undefined;
  /** The row's key in its list, the same when an account that answers later becomes its first. */
  readonly keyOf: (entry: ZapEntry) => string;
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
  /** The channel on screen, whatever the list shows: whether it is a favourite, and its star (J6). */
  readonly onAir: ReadableStore<boolean>;
  toggleOnAir(): void;
  /** The channels beside the one on screen, whose programmes the TV's table shows with no panel open. */
  besides(keys: readonly ItemKey[]): void;
  /** What the TV's painted rows and a channel's own sheet (J6) take of the list shown. */
  readonly sheet: SheetChannels<ZapEntry>;
  /** The channels whose guide has answered, with a programme or without. */
  readonly answered: ReadableStore<ReadonlySet<ItemKey>>;
  /** What is on this channel may still come: the provider's guide may have it, and hasn't answered. */
  asks(entry: ZapEntry): boolean;
  /** The list is on the page itself, with no panel open (J17), or no longer. */
  dock(on: boolean): void;
  /**
   * Loads again what failed or was cancelled, or a category that came empty without an account:
   * the categories, or the category shown.
   */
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
  readonly copies?: PlayerGrouped['copies'];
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
  /**
   * `Zapping.relist`: the channel playing, `ctx`, goes on in `ctx`'s zap list instead of `from`.
   * False when it isn't playing in `from` any more. Absent: grouped lists only (a test).
   */
  readonly relist?: (ctx: PlayContext, from: readonly ZapEntry[]) => boolean;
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

const leftOf = (lefts: ReadonlyMap<string, Left>, state: GuideChannels): Left =>
  lefts.get(categoryIdOf(state) ?? FAVOURITES_ID) ?? NOTHING_LEFT;

const NO_BADGES = writable<BadgeIndex | null>(null);
const NO_ROWS: readonly ZapEntry[] = [];
const NO_NOTES: readonly GroupNote[] = [];
const NO_ACCOUNTS: AccountPages['list'] = writable([]);
const NO_GROUPS: readonly LiveGroup[] = [];

/** The account asked first for everything: the one in use, unless it is over (core taking-part.ts). */
function askedFirst({ accounts, clock }: AppContext): AccountId | null {
  const taking = (accounts?.list ?? NO_ACCOUNTS)
    .get()
    .filter(
      ({ status: { state, expiresAt } }) =>
        state !== 'expired' &&
        state !== 'banned' &&
        state !== 'disabled' &&
        (expiresAt ?? Infinity) > clock.now(),
    );
  return (taking.find((account) => account.isActive) ?? taking[0])?.id ?? null;
}

/** What an answer across the accounts is without. */
interface Left {
  readonly notes: readonly GroupNote[];
  readonly awaiting: boolean;
}

const NOTHING_LEFT: Left = { notes: NO_NOTES, awaiting: false };
const AWAITING: Left = { notes: NO_NOTES, awaiting: true };

/** The same rows, from the same sources in the same order. */
const sameRows = (a: readonly GroupedChannel[], b: readonly GroupedChannel[]): boolean =>
  a.length === b.length &&
  a.every(({ sources }, i) => {
    const others = b[i]?.sources ?? [];
    return (
      sources.length === others.length &&
      sources.every(
        ({ accountId, itemKey }, j) =>
          accountId === others[j]?.accountId && itemKey === others[j].itemKey,
      )
    );
  });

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
  return grouped === undefined || lists === null ? {} : { grouped: { ...grouped, lists } };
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
  /** Grouped: what the rail shows, and each entry's group by its key. */
  let groups = NO_GROUPS;
  let groupsByKey = new Map<string, LiveGroup>();
  /** The account the rail asks first: a failure of them all is told as its own. */
  let railFirst: AccountId | null = null;
  /** Grouped: every taking-part library's favourite channels, as last read. */
  let groupedFavourites: readonly GroupedChannel[] = [];

  /** The list the playing channel came from: the handed one, then the one a choice was made in. */
  let home = listOf(item);
  /** Every live category, in the provider's order, once loaded. */
  let all: readonly Category[] = [];
  let loaded = false;
  let disposed = false;
  let docked = false;

  const panel = writable<GuidePanel>('closed');
  const channels = writable<GuideChannels>(
    home === null ? { s: 'none' } : { s: 'ready', list: home },
  );
  const rail = writable<GuideRail>({ s: 'loading' });

  // Across the accounts (CHORE-LIVE-15).
  const railLeft = writable(NOTHING_LEFT);
  /** Each entry's rows', by its key. */
  const listsLeft = writable<ReadonlyMap<string, Left>>(new Map());
  /** The members each entry's rows were read with, to their end or on their way: `reading`'s. */
  const asked = new Map<string, string>();
  let reading: string | null = null;
  /** Stops the second a part answer waits. */
  let railHold: Unsubscribe | undefined;
  let listHold: Unsubscribe | undefined;
  /** The entries the controller walks: `home`'s, until more joined them. */
  let walked: readonly ZapEntry[] | null = home?.entries ?? null;
  /** The key of the row each entry stands for. */
  const rowKeys = new WeakMap<ZapEntry, string>();
  if (grouped !== null && home !== null) keepKeys(home.entries);

  let railLoad: AbortController | undefined;
  let channelsLoad: AbortController | undefined;
  let slowTimer: Unsubscribe | undefined;
  let idleTimer: Unsubscribe | undefined;
  let lastInput = 0;

  /** The channels whose guide has answered, with a programme or without. */
  const answered = writable<ReadonlySet<ItemKey>>(new Set());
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
      const heard = (): void => {
        const { itemKey } = entry;
        if (!answered.get().has(itemKey)) answered.set(new Set(answered.get()).add(itemKey));
      };
      answer.then(heard, () => {
        if (!signal.aborted) heard();
      });
      return answer.then((answers) => answers.get(id));
    },
  });
  const now = writable(clock.now());
  let minuteTimer: Unsubscribe | undefined;
  /** The channel list's rows on screen, as its list reported them; null while it isn't shown. */
  let onScreen: IndexRange | null = null;
  /** With no list on screen: the channels the table names beside the one on it. */
  let beside: readonly ItemKey[] = [];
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

  /** The row and the entry of the channel on screen, in the list it plays from. */
  const onAirNow = () => {
    const key = playing.get();
    const entries = home?.entries ?? NO_ROWS;
    const index = entries.findIndex((entry) => entry.itemKey === key);
    return { entry: entries[index], row: grouped?.zap.rowsOf(entries)?.[index] };
  };
  const onAir: ReadableStore<boolean> =
    grouped === null
      ? derived([badges, playing], ([index, key]) => key !== null && index?.get(key).fav === true)
      : derived([grouped.lists.starred, playing], ([isStarred]) => {
          const { row } = onAirNow();
          return row !== undefined && isStarred(row);
        });

  const across: ChannelGuide['across'] =
    grouped === null
      ? undefined
      : {
          // The list's own first; then the accounts whose categories didn't come, unless the list
          // has channels of theirs (the one handed over).
          notes: derived([railLeft, listsLeft, channels], ([of, on, state]) => {
            const own = leftOf(on, state).notes;
            const here = state.s === 'ready' ? state.list.entries : NO_ROWS;
            return [
              ...own,
              ...of.notes.filter(
                ({ accountId }) =>
                  !noted(own, accountId) && !here.some((entry) => entry.accountId === accountId),
              ),
            ];
          }),
          awaiting: derived(
            [railLeft, listsLeft, channels],
            ([of, on, state]) => of.awaiting || leftOf(on, state).awaiting,
          ),
          failing: derived([rail, channels], ([of, state]) => {
            if (of.s === 'failed') return railFirst;
            const group = state.s === 'failed' ? groupsByKey.get(state.categoryId) : undefined;
            return group === undefined ? null : firstOf(group);
          }),
        };

  /** No list on screen: no panel is open, and none is docked. */
  const away = (): boolean => panel.get() === 'closed' && !docked;

  /** Grouped: the entries' rows give them their keys, once: one that goes on keeps its own. */
  function keepKeys(entries: readonly ZapEntry[]): void {
    const kept = grouped?.zap.rowsOf(entries);
    entries.forEach((entry, i) => {
      const key = kept?.[i]?.key;
      if (key !== undefined && !rowKeys.has(entry)) rowKeys.set(entry, key);
    });
  }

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
    if (away() && beside.length > 0) {
      const all = home?.categoryId === FAVOURITES_ID;
      rows.show(
        (home?.entries ?? NO_ROWS).filter(
          (entry) => beside.includes(entry.itemKey) && (all || hasEpg(entry.item)),
        ),
      );
      return;
    }
    if (away() || onScreen === null || state.s !== 'ready' || state.list.entries !== rangeOf) {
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

  /** The rail's categories came: the provider's, or what is in of grouped Live TV's entries. */
  function tookRail(categories: readonly Category[]): void {
    all = categories;
    loaded = true;
    publish();
  }

  /**
   * Grouped Live TV's entries, with the favourites across the accounts (which never fail). What is
   * in shows as accounts answer: at once when the first account and the entry of the list shown are
   * in it, else after a second. `behind`: the entries stay, and an answer joins them once it has
   * every account they have.
   */
  function readRail({ lists }: GuideGrouped, signal: AbortSignal, behind: boolean): Promise<void> {
    railFirst = askedFirst(ctx);
    const liked = lists.favourites().then(
      (rows) => {
        groupedFavourites = rows;
      },
      () => undefined,
    );
    const take = (soFar: GroupedRail, awaiting: boolean): Promise<void> =>
      liked.then(() => {
        if (signal.aborted || disposed) return;
        groups = soFar.groups;
        groupsByKey = new Map(groups.map((group) => [group.key, group]));
        railLeft.set({ notes: soFar.notes, awaiting });
        tookRail(groups.map(categoryOfGroup));
        // The list shown: its entry is known now, or has another account's channels too.
        follow();
      });
    const joins = (soFar: GroupedRail): boolean => {
      const answered = accountsOf(soFar.groups);
      return [...accountsOf(groups)].every((id) => answered.has(id));
    };
    const first = railFirst;
    const shown = home?.categoryId ?? FAVOURITES_ID;
    const partial = held(
      clock,
      ({ groups, notes }: GroupedRail) =>
        (noted(notes, first) || accountsOf(groups).has(first)) &&
        (shown === FAVOURITES_ID || groups.some((group) => group.key === shown)),
      (soFar) => void take(soFar, true),
      (stop) => (railHold = stop),
    );
    return lists
      .rail({
        priority: 'user',
        signal,
        onPartial: (soFar) => {
          if (soFar.groups.length === 0) return;
          if (!behind) partial(soFar);
          else if (joins(soFar)) void take(soFar, true);
        },
      })
      .finally(() => railHold?.())
      .then((whole) => take(whole, false));
  }

  /** `behind`: the categories stay on screen while those of the accounts left out are read. */
  function loadRail(behind = false): void {
    railLoad?.abort();
    const ask = new AbortController();
    railLoad = ask;
    const { notes } = railLeft.get();
    if (behind) railLeft.set(AWAITING);
    else rail.set({ s: 'loading' });
    const read =
      grouped === null
        ? catalogue
            .categories('live', { priority: 'user', signal: ask.signal })
            .then(({ data }) => {
              if (!ask.signal.aborted && !disposed) tookRail(data);
            })
        : readRail(grouped, ask.signal, behind);
    read.then(
      () => {
        if (!ask.signal.aborted) railLoad = undefined;
      },
      (caught: unknown) => {
        if (ask.signal.aborted || disposed) return;
        railLoad = undefined;
        // The categories on screen stay when they can't be read again, and who they are without.
        if (behind) railLeft.set({ notes, awaiting: false });
        else rail.set({ s: 'failed', error: toAppError(caught, 'load-categories') });
      },
    );
  }

  /** The categories, once: the first time a panel opens, or again after they failed. */
  function wantRail(): void {
    if (loaded || railLoad !== undefined) return;
    loadRail();
  }

  /** Opened again: what the last answers were without is read again, behind what is on screen. */
  function askMissing(): void {
    if (loaded && railLoad === undefined && railLeft.get().notes.length > 0) loadRail(true);
    const key = home?.categoryId ?? FAVOURITES_ID;
    // While it is being read, a note is not its last word.
    if (reading !== key && (listsLeft.get().get(key)?.notes.length ?? 0) > 0) asked.delete(key);
  }

  const stopSlow = (): void => {
    slowTimer?.();
    slowTimer = undefined;
  };
  const stopLoad = (): void => {
    // One let go is read again the next time it shows.
    if (channelsLoad !== undefined && reading !== null) asked.delete(reading);
    reading = null;
    channelsLoad?.abort();
    channelsLoad = undefined;
    listHold?.();
    stopSlow();
  };
  /** Stops a load, but not the reading behind the list the playing channel came from. */
  const stopOthers = (): void => {
    if (reading === null || reading !== home?.categoryId) stopLoad();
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
    panel.set('closed');
    if (docked) {
      walkOn();
      return;
    }
    stopOthers();
    stopTick();
    onScreen = null;
    showRows();
    walkOn();
  }

  /**
   * More channels joined the list the playing one came from while it was open: the zaps walk what
   * was seen last, from the channel playing.
   */
  function walkOn(): void {
    if (home === null || walked === null || home.entries === walked) return;
    const { listId, entries } = home;
    const on = playing.get();
    const index = entries.findIndex((entry) => entry.itemKey === on);
    const next = contextAt({ ...item, zapList: { listId, entries, index } }, index);
    if (next !== null && deps.relist?.(next, walked) === true) walked = entries;
  }

  function closeCategories(): void {
    if (panel.get() !== 'categories') return;
    // A channel opened without a list has nothing behind the categories; a docked list needs no panel.
    if (docked || channels.get().s === 'none') {
      close();
      return;
    }
    panel.set('channels');
    input();
  }

  /** A category's channels, from nothing: it says so, "slow" after 8 s (05 §4.15.1). */
  function loadChannels(chosen: Category): void {
    stopLoad();
    channels.set({ s: 'loading', categoryId: chosen.id, slow: false });
    slowTimer = clock.after(GUIDE_SLOW_MS, () => {
      slowTimer = undefined;
      const now = channels.get();
      if (now.s === 'loading' && now.categoryId === chosen.id) channels.set({ ...now, slow: true });
    });
    const group = groupsByKey.get(chosen.id);
    if (grouped !== null && group !== undefined) readGroup(grouped, group);
    else readCategory(chosen);
  }

  /** `load`'s answer goes to `took`, or its failure is `id`'s, unless a newer load took its place. */
  function run<T>(
    id: string,
    load: (signal: AbortSignal) => Promise<T>,
    took: (answer: T) => void,
    failed: () => void = () => undefined,
  ): void {
    const ask = new AbortController();
    channelsLoad = ask;
    const mine = (): boolean => {
      if (ask.signal.aborted || disposed) return false;
      channelsLoad = undefined;
      reading = null;
      listHold?.();
      return true;
    };
    load(ask.signal).then(
      (answer) => {
        if (mine()) took(answer);
      },
      (caught: unknown) => {
        if (!mine()) return;
        failed();
        const now = channels.get();
        // Rows on screen stay when they can't be read again.
        if (now.s !== 'loading' || now.categoryId !== id) return;
        stopSlow();
        channels.set({ s: 'failed', categoryId: id, error: toAppError(caught, 'load-category') });
      },
    );
  }

  /**
   * A provider category's channels, through the CatalogueService alone (AGENTS.md rule 5) and the
   * visibility rule.
   */
  function readCategory(chosen: Category): void {
    run(
      chosen.id,
      (signal) => catalogue.items('live', chosen.id, { priority: 'user', signal }),
      ({ data }) => {
        const shown = visibleChannels(data, chosen);
        const entries = libraryKey === null ? [] : categoryEntriesOf(libraryKey, chosen, shown);
        stopSlow();
        channels.set({
          s: 'ready',
          list: { listId: zapListIdOf(chosen.id), categoryId: chosen.id, entries },
        });
      },
    );
  }

  /**
   * A grouped entry's rows (CHORE-LIVE-15), one category per account at a time: from nothing, or
   * behind the rows on screen, which stay until what is in has them too. Accounts still awaited, or
   * left out, are the foot's.
   */
  function readGroup({ lists }: GuideGrouped, group: LiveGroup): void {
    const { key } = group;
    const first = firstOf(group);
    const { notes } = listsLeft.get().get(key) ?? NOTHING_LEFT;
    asked.set(key, membersOf(group));
    reading = key;
    setLeft(key, AWAITING);
    const partial = held(
      clock,
      (soFar: GroupedChannels) => firstIsIn(soFar, first),
      (soFar) => tookRows(key, soFar, true),
      (stop) => (listHold = stop),
    );
    run(
      key,
      (signal) =>
        lists.channels(group, {
          signal,
          onPartial: (soFar) => {
            if (soFar.rows.length > 0) partial(soFar);
          },
        }),
      (whole) => tookRows(key, whole, false),
      () => setLeft(key, { notes, awaiting: false }),
    );
  }

  /** What the rows of the entry `key` are without. */
  function setLeft(key: string, left: Left): void {
    listsLeft.set(new Map(listsLeft.get()).set(key, left));
  }

  /** The rows of the entry `key` that are in: they show, or join the ones on screen. */
  function tookRows(key: string, { rows: found, notes }: GroupedChannels, awaiting: boolean): void {
    const state = channels.get();
    const shown = categoryIdOf(state) === key;
    const mine = home?.categoryId === key ? home : null;
    const before = shown && state.s === 'ready' ? state.list : mine;
    const missing = before === null ? [] : missingFrom(found, before.entries);
    if (missing.length > 0) {
      // Rows on screen never leave because their account answers later, or not this time.
      const others = notes.filter(({ accountId }) => !missing.includes(accountId));
      if (!awaiting) setLeft(key, { notes: others, awaiting });
      return;
    }
    setLeft(key, { notes, awaiting });
    if (before !== null && sameRows(grouped?.zap.rowsOf(before.entries) ?? [], found)) return;
    const next = groupedList(key, found, mine?.entries);
    if (mine !== null) home = next;
    if (!shown || (state.s !== 'ready' && state.s !== 'loading')) return;
    stopSlow();
    // The rows on screen stay in their place: their programmes are asked on.
    if (before !== null && rangeOf === before.entries) rangeOf = next.entries;
    channels.set({ s: 'ready', list: next });
  }

  /**
   * The accounts of `entries` with nothing in `found`; the playing channel's when `found` is
   * without it, as the list it came from stays.
   */
  function missingFrom(
    found: readonly GroupedChannel[],
    entries: readonly ZapEntry[],
  ): readonly AccountId[] {
    const answered = accountsIn(found);
    const on = playing.get();
    const missing = entries.filter(
      ({ accountId, itemKey }) =>
        !answered.has(accountId ?? null) || (itemKey === on && rowIn(found, itemKey) < 0),
    );
    return [...new Set(missing.map(({ accountId }) => accountId ?? item.accountId))];
  }

  /** The row of `found` that has this channel as a source; -1 with none. */
  const rowIn = (found: readonly GroupedChannel[], itemKey: ItemKey): number =>
    found.findIndex(({ sources }) => sources.some((source) => source.itemKey === itemKey));

  /**
   * Grouped: the list shown is read when it may be without an account: the one handed over, the
   * first time its entry is known; any, when the rail brought it another member.
   */
  function follow(): void {
    if (grouped === null || away()) return;
    const state = channels.get();
    const group = groupsByKey.get(categoryIdOf(state) ?? FAVOURITES_ID);
    if (group === undefined || (state.s !== 'ready' && state.s !== 'loading')) return;
    if (asked.get(group.key) === membersOf(group)) return;
    channelsLoad?.abort();
    listHold?.();
    readGroup(grouped, group);
  }

  /**
   * Grouped rows as a list, kept with them so a failed row's other sources are known (§4.9). `had`:
   * the list the playing channel came from, whose rows go on with the source each one had, so the
   * zaps made meanwhile are still in it.
   */
  function groupedList(
    id: string,
    found: readonly GroupedChannel[],
    had: readonly ZapEntry[] = NO_ROWS,
  ): GuideList {
    const before = new Map(had.map((entry) => [entry.itemKey, entry]));
    const entries = zapEntriesWith(found).map((entry, i) => {
      for (const { accountId, itemKey } of found[i]?.sources ?? []) {
        const same = before.get(itemKey);
        if (same !== undefined && same.accountId === accountId) return same;
      }
      return entry;
    });
    grouped?.zap.keep(entries, found);
    keepKeys(entries);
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
      follow();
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

  /** A star pressed, on `entry`'s row (`row`: a grouped one's, whose sources it is about). */
  function star(entry: ZapEntry, row: GroupedChannel | undefined): void {
    const told = (on: boolean) => toast(on ? 'live.favourite.added' : 'live.favourite.removed');
    // The library has put the star back; nothing else changed.
    const unsaved = () => toast('live.favourite.unsaved');
    if (grouped !== null) {
      // The row's star (ADR-0020 §4.7): on, its first source's; off, every source's.
      if (row === undefined) return;
      const on = !grouped.lists.starred.get()(row);
      grouped.lists.setFavourite(row, on).then(() => told(on), unsaved);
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
    library.toggleFavourite(snapshot).then(told, unsaved);
  }

  /** OK on a channel of the list shown; `from`: another of its row's sources. */
  function choose(entry: ZapEntry, from?: ChannelSource): void {
    const now = channels.get();
    if (away() || now.s !== 'ready') return;
    const index = now.list.entries.indexOf(entry);
    if (index < 0) return;
    let { list } = now;
    const kept = grouped?.zap.rowsOf(list.entries);
    if (from !== undefined && kept != null) {
      const entries = zapEntriesWith(kept, { index, source: from });
      grouped?.zap.keep(entries, kept);
      keepKeys(entries);
      list = { ...list, entries };
    }
    const it = list.entries[index] ?? entry;
    // As the controller builds a zap's target (ports `ZapEntry`): the list's own array, the
    // account handed over, the entry's own hint (Favourites mix categories, ADR-0019 §6).
    const base: PlayContext = {
      accountId: item.accountId,
      item: it.item,
      itemKey: it.itemKey,
      zapList: { listId: list.listId, entries: list.entries, index },
    };
    home = list;
    walked = list.entries;
    close();
    tune(contextAt(base, index) ?? base);
  }

  function toggleFavourite(entry: ZapEntry): void {
    input();
    star(entry, rowOf(entry.itemKey));
  }

  /** The list the playing channel came from, on it, with its programmes and its minute. */
  function atHome(): void {
    if (minuteTimer === undefined) tick();
    if (home === null) {
      channels.set({ s: 'none' });
      return;
    }
    // 05 §5.5: reopened, the list shows the playing channel again.
    channels.set({ s: 'ready', list: home });
    askMissing();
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
    ...(across === undefined ? {} : { across }),
    keyOf: (entry) => rowKeys.get(entry) ?? entry.itemKey,
    programmes: rows.programmes,
    now,

    visible(range) {
      const state = channels.get();
      onScreen = range;
      rangeOf = range === null || state.s !== 'ready' ? null : state.list.entries;
      showRows();
    },

    open() {
      // Docked, it is on the page already.
      if (disposed || docked) return;
      wantRail();
      stopOthers();
      stopIdle();
      atHome();
      panel.set(home === null ? 'categories' : 'channels');
      follow();
      input();
    },

    dock(on) {
      if (disposed || docked === on) return;
      docked = on;
      if (!on) {
        // An open panel stays: it is a panel of its own again.
        if (panel.get() === 'closed') close();
        return;
      }
      wantRail();
      atHome();
      panel.set('closed');
      follow();
    },

    openCategories() {
      if (away()) return;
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
      if (away()) return;
      const chosen = categoryById(categoryId);
      if (chosen === undefined) return;
      const now = channels.get();
      // The list already shown, or loading: nothing to load again.
      const same = categoryIdOf(now) === categoryId && (now.s === 'ready' || now.s === 'loading');
      if (!same) show(chosen);
      if (docked) close();
      else panel.set('channels');
      input();
    },

    choose: (entry) => choose(entry),
    toggleFavourite,

    besides(keys) {
      if (disposed) return;
      beside = keys;
      if (away()) showRows();
    },
    sheet: {
      programmes: rows.programmes,
      now,
      starred: derived(
        [starred],
        ([isStarred]) =>
          (entry) =>
            isStarred(entry.itemKey),
      ),
      stars: library !== undefined,
      itemOf: (entry) => entry.item,
      epgKeyOf: (entry) => entry.itemKey,
      toggleFavourite,
      play: (entry) => choose(entry),
      ...(grouped === null
        ? {}
        : {
            across: {
              sourcesOf: (entry) => rowOf(entry.itemKey)?.sources ?? [],
              playFrom: choose,
              more: (entry, signal) => {
                const known = rowOf(entry.itemKey)?.sources;
                return known === undefined ||
                  grouped.copies === undefined ||
                  categoryIdOf(channels.get()) !== FAVOURITES_ID
                  ? null
                  : lookElsewhere(grouped.copies, known, signal);
              },
            },
          }),
    },
    answered,
    asks: (entry) =>
      !answered.get().has(entry.itemKey) &&
      (categoryIdOf(channels.get()) === FAVOURITES_ID || hasEpg(entry.item)),

    onAir,
    toggleOnAir() {
      const { entry, row } = onAirNow();
      // A channel opened without a list has the item handed over.
      const own = item.itemKey === playing.get() ? item : undefined;
      const it = entry ?? own;
      if (it !== undefined) star(it, row);
    },

    retry() {
      input();
      if (rail.get().s === 'failed') loadRail();
      const now = channels.get();
      const empty = now.s === 'ready' && now.list.entries.length === 0;
      if (now.s !== 'failed' && now.s !== 'cancelled' && !empty) return;
      const chosen = categoryById(categoryIdOf(now) ?? FAVOURITES_ID);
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
      railHold?.();
      for (const stop of stops.splice(0)) stop();
    },
  };
}
