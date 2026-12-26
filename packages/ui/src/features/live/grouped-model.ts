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
// - The rows themselves (the star, the zap list, the programme, the place) are ./grouped-rows.ts's.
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
import type { GroupedChannel, GroupedChannels, GroupNote } from '@salon/core/app';
import { parseAccountId } from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import { createGroupedRail, type AskedEntry, type RailEntry } from './grouped-rail.ts';
import { createGroupedRows, keepFavourites, NO_ROWS } from './grouped-rows.ts';
import { isFavourites } from './lists.ts';
import {
  createSelectOnFocus,
  isLivePlace,
  runLatest,
  SLOW_MS,
  type ListState,
  type LivePlace,
  type LiveTv,
} from './live-view.ts';
import { firstIsIn, firstOf, held, membersOf, noted } from './parts.ts';
import type { GroupedLists, LiveShared } from './types.ts';

export type GroupedModel = LiveTv<RailEntry, GroupedChannel>;

const NO_NOTES: readonly GroupNote[] = [];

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
  const selected = writable<RailEntry | null>(null);
  const list = writable<ListState<GroupedChannel>>({ s: 'none' });
  const listNotes = writable(NO_NOTES);
  /** The rows on screen miss accounts that are still being read. */
  const listPartial = writable(false);
  /** Every taking-part library's favourite channels, merged into rows, as last read. */
  let favourites: readonly GroupedChannel[] = NO_ROWS;
  /** Favourites' rows while it is selected (`keepFavourites`); empty otherwise. */
  let favouriteRows: readonly GroupedChannel[] = NO_ROWS;
  let channelsLoad: AbortController | undefined;
  let listHold: Unsubscribe | undefined;
  let slowTimer: Unsubscribe | undefined;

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
  const rows = createGroupedRows({ ctx, shared, lists, selected, list, of: 'all' });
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

  function askedFirst(): AskedEntry | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId =
      named === undefined ? (shared.session.active.get()?.id ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null) return { accountId, categoryId };
    return visit === null ? null : { key: visit.categoryId };
  }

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
    const wanted = rows.wanted(entry.id);
    const land = wanted?.lands === true ? wanted.itemKey : null;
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
    rows.opened();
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
  ];
  entries.load(false);
  entries.loadFavourites();

  return {
    rail,
    selected,
    list,
    ...rows.view,
    across: {
      spans: rows.spans,
      notes,
      awaiting,
      failing,
      sourcesOf: (row) => row.sources,
      playFrom: rows.playFrom,
    },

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

    canHide: (entry): entry is RailEntry => entry !== null && entry.group !== null,

    hide: entries.hide,

    snapshot(): LivePlace {
      return {
        categoryId: selected.get()?.id ?? entries.askedKey(),
        positions: rows.positions(),
      };
    },

    restore(saved) {
      if (!isLivePlace(saved)) return;
      if (saved.categoryId !== null) entries.ask({ key: saved.categoryId });
      const entryId = rows.restore(saved);
      if (entryId !== null) entries.ask({ key: entryId });
    },

    dispose() {
      for (const stop of stops.splice(0)) stop();
      pause.cancel();
      stopSlow();
      listHold?.();
      entries.dispose();
      channelsLoad?.abort();
      rows.dispose();
    },
  };
}
