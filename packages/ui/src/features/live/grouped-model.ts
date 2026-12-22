// Live TV across the accounts (S10 under All accounts; US-67; ADR-0020 §4, §12.2; 05 §4.6):
// framework-free, over GroupedLive (CORE-19d). The same screen as the account in use's
// (./live-model.ts), with entries and rows of several accounts:
// - The rail (./grouped-rail.ts, shared with Movies and Series): one entry per category across the
//   taking-part accounts, the account in use's first. The one selected first: what Back brings back,
//   else the entry that holds the route's category (`/live/c/:catId`, `?acc=` naming its account),
//   else where Live was left in the session, else the first.
// - An entry's rows: one per channel, with its sources; one category per account at a time, side by
//   side, each through the byte guard (AGENTS.md rule 5).
// - Accounts answer at their own pace, and one that is down takes 47 s to fail (03 §6.2): the rows
//   that are in show meanwhile, by the rail's rule: at once when the first account is in them (the
//   others only add to their end), else after a second. `awaiting` says that more is to come.
// - An account that failed is a note at the list's foot; the panel shows only when none answered,
//   and is about the first one asked (`failing`). Try again (OK on the entry that failed too) asks
//   the accounts the rail is without as well: they are none of the entry's members.
// - Favourites (§4.7; US-67b): every taking-part account's favourite channels, merged into rows
//   as an entry's are, head the rail while there are some, from the libraries alone (no catalogue
//   request). A star removed inside Favourites keeps its row (☆) until the entry is left.
// - Play: the row's first source, from its own account, as the person's choice (no `origin`,
//   §4.8), or the source the row's menu chose (US-67b). The entry's rows are the zap list, each
//   from its own account (./zap-rows.ts), so CH±, the live swipe, previous channel and the list
//   over the video cross accounts, and a failed row's other sources are known at once (§4.9).
//   Back from the player lands on the row it was last on, a zap having moved it.
// - The star (§4.7), and now/next from each row's own account (§4.8, PRD US-67 AC8).
// - What it remembers goes by the entry's key and the channel's ItemKey, which a row keeps when an
//   account answers later and becomes its first source.
import { entryHolding, rowHolding } from '@salon/core/app';
import type { ChannelSource, GroupedChannel, GroupedChannels, GroupNote } from '@salon/core/app';
import { parseAccountId, type AccountId, type ItemKey } from '@salon/core/domain';
import { derived, writable, type Unsubscribe, type ZapEntry } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { createGroupedRail, type AskedEntry, type RailEntry } from './grouped-rail.ts';
import { isFavourites } from './lists.ts';
import {
  createMinutes,
  createSelectOnFocus,
  isLivePlace,
  openLanguages,
  runLatest,
  SLOW_MS,
  type ListState,
  type LivePlace,
  type LiveTv,
} from './live-view.ts';
import { createProgrammes } from './now-next.ts';
import { accountsIn, firstIsIn, firstOf, held, membersOf, noted } from './parts.ts';
import type { GroupedLists, LiveShared } from './types.ts';
import { entryOfList, groupListIdOf, zapEntriesWith } from './zap-rows.ts';

export type GroupedModel = LiveTv<RailEntry, GroupedChannel>;

const NO_ROWS: readonly GroupedChannel[] = [];
const NO_NOTES: readonly GroupNote[] = [];

const keyOfRow = (row: GroupedChannel): ItemKey => row.sources[0].itemKey;

/** A channel the provider gives an EPG ID: the others have no programme to ask for. */
const hasEpg = ({ sources: [first] }: GroupedChannel): boolean =>
  first.item.epgChannelId !== undefined && first.item.epgChannelId !== '';

/**
 * A favourite's saved details hold no EPG ID (the frozen `ItemSnapshot`), so Favourites asks for
 * each of its rows on screen: `get_short_epg` needs only the stream ID (Live TV's rule).
 */
const anyRow = (): boolean => true;

/**
 * Favourites' rows after the favourites changed: each row kept in its place (its latest version
 * when it is still a favourite), a row whose star was just removed kept too (☆), so a slip is
 * undone with the same key, and a new favourite at the end (US-25 AC2).
 */
function keepFavourites(
  before: readonly GroupedChannel[],
  latest: readonly GroupedChannel[],
): readonly GroupedChannel[] {
  const kept = before.map((each) => rowHolding(latest, keyOfRow(each)) ?? each);
  const known = new Set(kept);
  return [...kept, ...latest.filter((each) => !known.has(each))];
}

export function createGroupedModel(
  ctx: AppContext,
  shared: LiveShared,
  lists: GroupedLists,
  params: RouteParams,
): GroupedModel {
  const { clock } = ctx;

  // Where Live was left in the session, when it showed the accounts together then too.
  const visit = shared.visit?.accountId === 'all' ? shared.visit : null;
  shared.visit = visit;
  /** Per entry: the channel the list's focus was last on. */
  let positions = new Map<string, string>();
  if (visit !== null && visit.channelId !== null) positions.set(visit.categoryId, visit.channelId);

  const selected = writable<RailEntry | null>(null);
  const list = writable<ListState<GroupedChannel>>({ s: 'none' });
  const listNotes = writable(NO_NOTES);
  /** The rows on screen miss accounts that are still being read. */
  const listPartial = writable(false);
  /** Every taking-part library's favourite channels, merged into rows, as last read. */
  let favourites: readonly GroupedChannel[] = NO_ROWS;
  /** Favourites' rows while it is selected (`keepFavourites`); empty otherwise. */
  let favouriteRows: readonly GroupedChannel[] = NO_ROWS;
  /** The zap list of the rows on screen, built once per list (the controller keeps the array). */
  let zapFor: { readonly rows: readonly GroupedChannel[]; readonly entries: readonly ZapEntry[] } =
    { rows: NO_ROWS, entries: [] };
  /** The row the player was last on, after Back (a zap moved it): the list's focus lands on it. */
  let landOn: { readonly entryId: string; readonly itemKey: ItemKey } | null = null;

  let channelsLoad: AbortController | undefined;
  let listHold: Unsubscribe | undefined;
  let slowTimer: Unsubscribe | undefined;
  let onScreen: IndexRange | null = null;

  const entries = createGroupedRail<GroupedChannel>({
    ctx,
    lists,
    first: () => shared.accounts?.view.takingPart.get()[0] ?? null,
    open: () => selected.get(),
    asked: askedFirst(),
    // Open with its rows still shown: the stars just removed there (☆).
    favouritesStay: () => isFavourites(selected.get()) && favouriteRows.length > 0,
    onFavourites(latest) {
      favourites = latest;
      if (isFavourites(selected.get())) setFavouriteRows(keepFavourites(favouriteRows, latest));
    },
    onEntries: (keep, { reread }) => show(keep, reread),
  });
  const { rail } = entries;

  const pause = createSelectOnFocus(clock, () => selected.get()?.id, select);
  const channels = derived([list], ([state]) => (state.s === 'ready' ? state.channels : NO_ROWS));
  const listId = derived([selected], ([entry]) =>
    entry === null ? 'channels' : `channels-${encodeURIComponent(entry.id)}`,
  );
  const spans = derived([channels], ([rows]) => accountsIn(rows).size);
  const notes = derived([entries.notes, listNotes], ([of, on]) => [
    ...on,
    ...of.filter((note) => !noted(on, note.accountId)),
  ]);
  const awaiting = derived([entries.partial, listPartial], ([a, b]) => a || b);
  const failing = derived([rail, list, selected], ([of, on, entry]) => {
    if (of.s === 'failed') return entries.failing();
    const group = entry?.group ?? null;
    return on.s === 'failed' && group !== null ? firstOf(group) : null;
  });

  const rowProgrammes = createProgrammes<GroupedChannel>({
    clock,
    // The account's own channel: another first source has another guide.
    keyOf: keyOfRow,
    ask({ sources: [{ accountId, item }] }, signal) {
      return lists.nowNext(accountId, [item], { signal }).then((answers) => answers.get(item.id));
    },
  });
  const minutes = createMinutes(clock, rowProgrammes.refresh);

  function askedFirst(): AskedEntry | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId =
      named === undefined ? (shared.session.active.get()?.id ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null) return { accountId, categoryId };
    return visit === null ? null : { key: visit.categoryId };
  }

  const toast = (key: MessageKey & `live.favourite.${string}`): void => {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };
  const stopSlow = (): void => {
    slowTimer?.();
    slowTimer = undefined;
  };

  /**
   * The rail's entries now, and the selected one's channels when its members changed. `reread`: the
   * channels of the entry shown may have changed too (`GroupedChange` 'rail').
   */
  function show(keep: RailEntry | null, reread: boolean): void {
    const current = selected.get();
    if (keep === null) {
      channelsLoad?.abort();
      stopSlow();
      selected.set(null);
      list.set({ s: 'none' });
      listNotes.set(NO_NOTES);
      listPartial.set(false);
    } else if (keep.id !== current?.id) {
      choose(keep);
    } else if (keep.group === null) {
      // Favourites' rows follow the favourites themselves (`onFavourites`).
      selected.set(keep);
    } else {
      selected.set(keep);
      const before = current?.group ?? null;
      const changed = before === null || membersOf(keep.group) !== membersOf(before);
      if (changed && list.get().s === 'ready') listPartial.set(true);
      // A load the household stopped stays stopped.
      if ((changed || reread) && list.get().s !== 'cancelled') loadChannels(keep, false);
    }
  }

  /** Favourites' list: its rows, ready at once (US-25 AC3). */
  function setFavouriteRows(rows: readonly GroupedChannel[]): void {
    favouriteRows = rows;
    list.set({ s: 'ready', channels: rows });
  }

  /** Favourites' rows, from what the libraries gave: no request. */
  function openFavourites(): void {
    channelsLoad?.abort();
    listHold?.();
    stopSlow();
    listNotes.set(NO_NOTES);
    listPartial.set(false);
    setFavouriteRows(favourites);
  }

  // --- An entry's channels ----------------------------------------------------------------------

  /**
   * `fresh`: chosen or tried again, so from nothing; else behind the rows on screen, if any.
   * Favourites has no channels to load (`openFavourites`).
   */
  function loadChannels(entry: RailEntry, fresh: boolean): void {
    const { group } = entry;
    if (group === null) return;
    const quiet = !fresh && list.get().s === 'ready';
    if (fresh || (!quiet && list.get().s !== 'loading')) {
      stopSlow();
      listNotes.set(NO_NOTES);
      listPartial.set(false);
      list.set({ s: 'loading', slow: false });
      slowTimer = clock.after(SLOW_MS, () => {
        if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
      });
    }
    listHold?.();
    const first = firstOf(group);
    // Back from the player on a row a zap moved it to: a part answer waits for that row too (the
    // same second at most), or the list would show without it and the focus would land elsewhere.
    const land = landOn?.entryId === entry.id ? landOn.itemKey : null;
    const take = (soFar: GroupedChannels, final: boolean): void => {
      stopSlow();
      listNotes.set(soFar.notes);
      listPartial.set(!final);
      list.set({ s: 'ready', channels: soFar.rows });
    };
    const partial = held(
      clock,
      (soFar: GroupedChannels) =>
        firstIsIn(soFar, first) && (land === null || rowHolding(soFar.rows, land) !== undefined),
      (soFar) => take(soFar, false),
      (stop) => (listHold = stop),
    );
    channelsLoad = runLatest(
      channelsLoad,
      'load-category',
      (signal) =>
        lists.channels(group, {
          signal,
          onPartial: (soFar) => {
            if (!quiet && soFar.rows.length > 0) partial(soFar);
          },
        }),
      (result) => {
        listHold?.();
        stopSlow();
        listPartial.set(false);
        if (result.ok) take(result.data, true);
        // A failed reload keeps the rows on screen.
        else if (!quiet) list.set({ s: 'failed', error: result.error });
      },
    );
  }

  function choose(entry: RailEntry): void {
    pause.cancel();
    onScreen = null;
    selected.set(entry);
    if (entry.group === null) {
      openFavourites();
      return;
    }
    favouriteRows = NO_ROWS;
    loadChannels(entry, true);
    entries.leftFavourites();
  }

  function select(entryId: string): void {
    pause.cancel();
    const entry = entries.find(entryId);
    if (entry === undefined) return;
    const was = list.get().s;
    const again = selected.get()?.id === entryId;
    if (again && was !== 'failed' && was !== 'cancelled') return;
    choose(entry);
    // OK on the entry that failed, or was stopped, is a Try again.
    if (again) entries.askMissing();
  }

  /** Now/next for the rows on screen: none while the list loads or before it reports a range. */
  function showRows(): void {
    const rows = channels.get();
    const askable = isFavourites(selected.get()) ? anyRow : hasEpg;
    rowProgrammes.show(
      onScreen === null ? NO_ROWS : rows.slice(onScreen.start, onScreen.end).filter(askable),
    );
  }

  /**
   * The zap list of the rows on screen (US-20 AC1 across the accounts, ADR-0020 §4.8): a row each,
   * from its own account; the same array while the rows stay, so the controller walks the list it
   * has. `chosen`: the row's menu plays another of its sources, a list of its own.
   */
  function zapEntries(
    rows: readonly GroupedChannel[],
    chosen?: { readonly index: number; readonly source: ChannelSource },
  ): readonly ZapEntry[] {
    if (chosen === undefined && zapFor.rows === rows) return zapFor.entries;
    const entries = zapEntriesWith(rows, chosen);
    if (chosen === undefined) zapFor = { rows, entries };
    shared.accounts?.zap?.keep(entries, rows);
    return entries;
  }

  /** Plays `source` of `row` (the first unless the row's menu chose), with the entry as its list. */
  function playSource(row: GroupedChannel, source: ChannelSource): void {
    const { accountId, item, itemKey, langHint } = source;
    const current = selected.get();
    const rows = channels.get();
    const index = rows.indexOf(row);
    if (current !== null) positions.set(current.id, keyOfRow(row));
    const first = source === row.sources[0];
    const entries =
      current === null || index === -1
        ? null
        : zapEntries(rows, first ? undefined : { index, source });
    shared.player.play(ctx.navigation, {
      accountId,
      item,
      itemKey,
      ...(langHint.length === 0 ? {} : { langHint }),
      ...(current === null || entries === null
        ? {}
        : { zapList: { listId: groupListIdOf(current.id), entries, index } }),
    });
  }

  const stops = [
    lists.onChanged((change) => {
      if (change.what === 'rail') entries.load(true);
      // The rail's change may be a library's choices, or the accounts taking part: Favourites too.
      if (change.what !== 'channels') entries.loadFavourites();
      const current = selected.get();
      if (change.what !== 'channels' || current === null || current.group === null) return;
      const { accountId, categoryId } = change;
      if (entryHolding([current.group], accountId, categoryId) !== undefined) {
        loadChannels(current, false);
      }
    }),
    // The rows on screen change with the list too: another entry, an account that answered later.
    channels.subscribe(showRows),
  ];
  entries.load(false);
  entries.loadFavourites();

  return {
    rail,
    selected,
    list,
    channels,
    listId,
    programmes: rowProgrammes.programmes,
    now: minutes.now,
    starred: lists.starred,
    stars: true,
    across: {
      spans,
      notes,
      awaiting,
      failing,
      sourcesOf: (row) => row.sources,
      playFrom(row, source) {
        if (row.sources.includes(source)) playSource(row, source);
      },
    },
    itemOf: (row) => row.sources[0].item,
    keyOf: (row) => row.key,
    epgKeyOf: keyOfRow,

    select,
    focusCategory: pause.focus,

    retry() {
      if (rail.get().s === 'failed') {
        entries.load(false);
        return;
      }
      const current = selected.get();
      if (current?.group === null) openFavourites();
      else if (current !== null) loadChannels(current, true);
      entries.askMissing();
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      channelsLoad?.abort();
      listHold?.();
      stopSlow();
      list.set({ s: 'cancelled' });
    },

    play(row) {
      playSource(row, row.sources[0]);
    },

    toggleFavourite(row) {
      const on = !lists.starred.get()(row);
      lists.setFavourite(row, on).then(
        () => toast(on ? 'live.favourite.added' : 'live.favourite.removed'),
        // The star that couldn't be stored is back as it was.
        () => toast('live.favourite.unsaved'),
      );
    },

    remember(row) {
      const current = selected.get();
      if (current === null) return;
      if (row === null) positions.delete(current.id);
      else positions.set(current.id, keyOfRow(row));
    },

    entryIndex() {
      const current = selected.get();
      const key = current === null ? undefined : positions.get(current.id);
      if (key === undefined) return 0;
      const rows = channels.get();
      const row = rowHolding(rows, key as ItemKey);
      return row === undefined ? 0 : rows.indexOf(row);
    },

    landing() {
      const target = landOn;
      const current = selected.get();
      if (target === null || current === null || list.get().s !== 'ready') return null;
      landOn = null;
      if (target.entryId !== current.id) return null;
      const rows = channels.get();
      const row = rowHolding(rows, target.itemKey);
      return row === undefined ? null : rows.indexOf(row);
    },

    visible(range) {
      onScreen = range;
      showRows();
    },

    openLanguages: () => openLanguages(ctx),

    canHide: (entry): entry is RailEntry => entry !== null && entry.group !== null,

    hide: entries.hide,

    back() {
      ctx.navigation.back();
    },

    snapshot(): LivePlace {
      return {
        categoryId: selected.get()?.id ?? entries.askedKey(),
        positions: [...positions],
      };
    },

    restore(saved) {
      if (!isLivePlace(saved)) return;
      positions = new Map(saved.positions);
      if (saved.categoryId !== null) entries.ask({ key: saved.categoryId });
      // Back from the player: the row it was last on, if a zap moved it within one of the entries'
      // lists (05 §4.11.3: "land on the channel in Live TV"), or the list over the video chose it
      // in another entry: Live TV opens on that entry.
      const last = shared.player.lastChannel();
      const entryId = last?.zapList === undefined ? null : entryOfList(last.zapList.listId);
      if (last === null || entryId === null) return;
      entries.ask({ key: entryId });
      if (positions.get(entryId) === last.itemKey) return;
      positions.set(entryId, last.itemKey);
      landOn = { entryId, itemKey: last.itemKey };
    },

    dispose() {
      for (const stop of stops.splice(0)) stop();
      pause.cancel();
      stopSlow();
      listHold?.();
      entries.dispose();
      channelsLoad?.abort();
      rowProgrammes.dispose();
      minutes.stop();
      const current = selected.get();
      if (current !== null) {
        shared.visit = {
          accountId: 'all',
          categoryId: current.id,
          channelId: positions.get(current.id) ?? null,
        };
      }
    },
  };
}
