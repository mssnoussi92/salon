// Live TV across the accounts (S10 under All accounts; US-67; ADR-0020 §4, §12.2; 05 §4.6):
// framework-free, over GroupedLive (CORE-19d). The same screen as the account in use's
// (./live-model.ts), with entries and rows of several accounts:
// - The rail: one entry per category across the taking-part accounts, the account in use's first.
//   The one selected first: what Back brings back, else the entry that holds the route's category
//   (`/live/c/:catId`, `?acc=` naming its account), else where Live was left in the session, else
//   the first.
// - An entry's rows: one per channel, with its sources; one category per account at a time, side by
//   side, each through the byte guard (AGENTS.md rule 5).
// - Accounts answer at their own pace, and one that is down takes 47 s to fail (03 §6.2): what is
//   in shows meanwhile. It shows at once when the first account is in it (the others only add to
//   its end) and, for the rail, the entry to open too; else after a second, so the lists don't jump
//   under the eyes while two quick accounts answer. `awaiting` says that more is to come.
// - The rail never shows without an entry open: past that second the first one opens, and stays
//   open when the one asked for comes later.
// - An account that failed is a note at the list's foot; the panel shows only when none answered,
//   and is about the first one asked (`failing`). Try again (OK on the entry that failed too) asks
//   the accounts the rail is without as well: they are none of the entry's members.
// - Play: the row's first source, from its own account, as the person's choice (no `origin`,
//   §4.8). It hands over no zap list: zapping across accounts is US-67b's.
// - The star (§4.7), and now/next from each row's own account (§4.8, PRD US-67 AC8).
// - Hide this category (§4.4): on every account that has it. The entry leaves the rail at once.
// - What it remembers goes by the entry's key and the channel's ItemKey, which a row keeps when an
//   account answers later and becomes its first source.
import { entryHolding, rowHolding } from '@salon/core/app';
import type {
  GroupedChannel,
  GroupedChannels,
  GroupedRail,
  GroupNote,
  LiveGroup,
} from '@salon/core/app';
import { parseAccountId, type AccountId, type ItemKey } from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { neighbourOf, sayHidden } from '../languages/hide-category.ts';
import {
  createMinutes,
  createSelectOnFocus,
  isLivePlace,
  openLanguages,
  runLatest,
  SLOW_MS,
  type ListState,
  type LiveEntry,
  type LivePlace,
  type LiveTv,
  type RailState,
} from './live-view.ts';
import { createProgrammes } from './now-next.ts';
import type { GroupedLists, LiveShared } from './types.ts';

/** An answer without the first account, or the entry to open, waits this long before it shows. */
export const PARTIAL_WAIT_MS = 1_000;

/** A rail entry: its key across the accounts, its first visible member's name (05 §4.6). */
interface GroupedEntry extends LiveEntry {
  readonly group: LiveGroup;
}

export type GroupedModel = LiveTv<GroupedEntry, GroupedChannel>;

/** The entry to select once the rail is known: by its key, or by one account's category. */
type Wanted =
  { readonly key: string } | { readonly accountId: AccountId; readonly categoryId: string };

const NO_ROWS: readonly GroupedChannel[] = [];
const NO_NOTES: readonly GroupNote[] = [];

const entryOf = (group: LiveGroup): GroupedEntry => ({ id: group.key, name: group.name, group });

/** The members that give channels, as one value: another set means other rows. */
const membersOf = ({ group }: GroupedEntry): string =>
  group.members
    .filter((member) => member.visible)
    .map((member) => `${member.accountId} ${member.category.id}`)
    .join('|');

/** The account asked first for the entry's channels: a failure of them all is told as its own. */
const firstOf = ({ group }: GroupedEntry): AccountId | null =>
  group.members.find((member) => member.visible)?.accountId ?? null;

const keyOfRow = (row: GroupedChannel): ItemKey => row.sources[0].itemKey;

/** A channel the provider gives an EPG ID: the others have no programme to ask for. */
const hasEpg = ({ sources: [first] }: GroupedChannel): boolean =>
  first.item.epgChannelId !== undefined && first.item.epgChannelId !== '';

/** The accounts with a category among `groups`. */
const accountsOf = (groups: readonly LiveGroup[]): ReadonlySet<AccountId | null> =>
  new Set(groups.flatMap(({ members }) => members.map((member) => member.accountId)));

const noted = (notes: readonly GroupNote[], id: AccountId | null): boolean =>
  notes.some((note) => note.accountId === id);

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
  let wanted = wantedFirst();
  /** Per entry: the channel the list's focus was last on. */
  let positions = new Map<string, string>();
  if (visit !== null && visit.channelId !== null) positions.set(visit.categoryId, visit.channelId);

  const rail = writable<RailState<GroupedEntry>>({ s: 'loading' });
  const selected = writable<GroupedEntry | null>(null);
  const list = writable<ListState<GroupedChannel>>({ s: 'none' });
  const railNotes = writable(NO_NOTES);
  const listNotes = writable(NO_NOTES);
  /** The rail, or the rows, on screen miss accounts that are still being read. */
  const railPartial = writable(false);
  const listPartial = writable(false);
  /** The account the rail's own failure is about. */
  let railFirst: AccountId | null = null;
  let groups: readonly LiveGroup[] = [];
  /** The notes of the rail on screen: they are back when it can't be read again. */
  let railLeft = NO_NOTES;
  /** Entries being hidden: out of the rail before their accounts' choices are stored. */
  const leaving = new Set<string>();
  let hiding = 0;

  let railLoad: AbortController | undefined;
  let channelsLoad: AbortController | undefined;
  let railHold: Unsubscribe | undefined;
  let listHold: Unsubscribe | undefined;
  let slowTimer: Unsubscribe | undefined;
  let onScreen: IndexRange | null = null;
  let disposed = false;

  const pause = createSelectOnFocus(clock, () => selected.get()?.id, select);
  const channels = derived([list], ([state]) => (state.s === 'ready' ? state.channels : NO_ROWS));
  const listId = derived([selected], ([entry]) =>
    entry === null ? 'channels' : `channels-${encodeURIComponent(entry.id)}`,
  );
  const spans = derived(
    [channels],
    ([rows]) => new Set(rows.flatMap((row) => row.sources.map((source) => source.accountId))).size,
  );
  const notes = derived([railNotes, listNotes], ([of, on]) => [
    ...on,
    ...of.filter((note) => !noted(on, note.accountId)),
  ]);
  const awaiting = derived([railPartial, listPartial], ([a, b]) => a || b);
  const failing = derived([rail, list, selected], ([of, on, entry]) => {
    if (of.s === 'failed') return railFirst;
    return on.s === 'failed' && entry !== null ? firstOf(entry) : null;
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

  function wantedFirst(): Wanted | null {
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

  // --- The rail ---------------------------------------------------------------------------------

  /** Nothing to wait for: the entry asked for is in, or its account answered without it, or failed. */
  function wantedIn(soFar: GroupedRail): boolean {
    if (wanted === null) return true;
    if ('key' in wanted) {
      const { key } = wanted;
      return soFar.groups.some((group) => group.key === key);
    }
    return noted(soFar.notes, wanted.accountId) || accountsOf(soFar.groups).has(wanted.accountId);
  }

  /** The entry to select now: the one asked for, else the one open, else the first. */
  function pick(shown: readonly GroupedEntry[]): GroupedEntry | null {
    const asked = wanted;
    wanted = null;
    const key =
      asked === null
        ? undefined
        : 'key' in asked
          ? asked.key
          : entryHolding(groups, asked.accountId, asked.categoryId)?.key;
    const open = selected.get()?.id;
    return (
      shown.find((entry) => entry.id === key) ??
      shown.find((entry) => entry.id === open) ??
      shown[0] ??
      null
    );
  }

  /** The rail's entries now, and the selected one's channels when its members changed. */
  function show(reread: boolean): void {
    const shown = groups.filter((group) => !leaving.has(group.key)).map(entryOf);
    // The model leaves out what the household's choices hide, so an empty rail reads as hidden.
    rail.set({ s: 'ready', shown, total: Math.max(1, shown.length) });
    const keep = pick(shown);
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
    } else {
      selected.set(keep);
      const changed = membersOf(keep) !== membersOf(current);
      if (changed && list.get().s === 'ready') listPartial.set(true);
      // A load the household stopped stays stopped.
      if ((changed || reread) && list.get().s !== 'cancelled') loadChannels(keep, false);
    }
  }

  /** Whether every account with a category on screen is in `soFar`: showing it takes none away. */
  function joins(soFar: GroupedRail): boolean {
    const answered = accountsOf(soFar.groups);
    return [...accountsOf(groups)].every((id) => answered.has(id));
  }

  /**
   * Reads the rail: from nothing (it says so), or behind the one on screen. `reread`: the channels
   * of the entry shown may have changed too (`GroupedChange` 'rail'). Behind one that still misses
   * accounts, what is in joins it as they answer, once it has every account on screen.
   */
  function loadRail(reread: boolean): void {
    const quiet = rail.get().s === 'ready';
    if (!quiet) rail.set({ s: 'loading' });
    railHold?.();
    railFirst = shared.accounts?.view.takingPart.get()[0] ?? null;
    const first = railFirst;
    const take = (soFar: GroupedRail, final: boolean): void => {
      groups = soFar.groups;
      railLeft = soFar.notes;
      railNotes.set(railLeft);
      railPartial.set(!final);
      if (final && hiding === 0) leaving.clear();
      show(final && reread);
    };
    const partial = held(
      (soFar: GroupedRail) =>
        wantedIn(soFar) && (noted(soFar.notes, first) || accountsOf(soFar.groups).has(first)),
      (soFar) => take(soFar, false),
      (stop) => (railHold = stop),
    );
    railLoad = runLatest(
      railLoad,
      'load-categories',
      (signal) =>
        lists.rail({
          priority: 'user',
          signal,
          onPartial: (soFar) => {
            if (soFar.groups.length === 0) return;
            if (!quiet) partial(soFar);
            else if (railPartial.get() && joins(soFar)) take(soFar, false);
          },
        }),
      (result) => {
        railHold?.();
        railPartial.set(false);
        if (result.ok) take(result.data, true);
        else if (quiet) railNotes.set(railLeft);
        else rail.set({ s: 'failed', error: result.error });
      },
    );
  }

  /** Try again: the accounts the rail is without are asked too, none of them an entry's member. */
  function askMissing(): void {
    if (railNotes.get().length === 0) return;
    railNotes.set(NO_NOTES);
    railPartial.set(true);
    loadRail(false);
  }

  /**
   * Partial answers as they come: at once when one is `settled` (the first account is in it, so the
   * others only add to its end) or once one has shown, else a second after the first of them.
   */
  function held<T>(
    settled: (soFar: T) => boolean,
    take: (soFar: T) => void,
    keep: (stop: Unsubscribe | undefined) => void,
  ): (soFar: T) => void {
    let open = false;
    let waiting: { soFar: T; readonly stop: Unsubscribe } | undefined;
    return (soFar) => {
      if (open || settled(soFar)) {
        open = true;
        waiting?.stop();
        take(soFar);
      } else if (waiting !== undefined) {
        waiting.soFar = soFar;
      } else {
        const stop = clock.after(PARTIAL_WAIT_MS, () => {
          open = true;
          if (waiting !== undefined) take(waiting.soFar);
        });
        waiting = { soFar, stop };
        keep(stop);
      }
    };
  }

  // --- An entry's channels ----------------------------------------------------------------------

  /** `fresh`: chosen or tried again, so from nothing; else behind the rows on screen, if any. */
  function loadChannels(entry: GroupedEntry, fresh: boolean): void {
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
    const first = firstOf(entry);
    const take = (soFar: GroupedChannels, final: boolean): void => {
      stopSlow();
      listNotes.set(soFar.notes);
      listPartial.set(!final);
      list.set({ s: 'ready', channels: soFar.rows });
    };
    const partial = held(
      (soFar: GroupedChannels) =>
        noted(soFar.notes, first) ||
        soFar.rows.some(({ sources }) => sources.some((source) => source.accountId === first)),
      (soFar) => take(soFar, false),
      (stop) => (listHold = stop),
    );
    channelsLoad = runLatest(
      channelsLoad,
      'load-category',
      (signal) =>
        lists.channels(entry.group, {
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

  function choose(entry: GroupedEntry): void {
    pause.cancel();
    onScreen = null;
    selected.set(entry);
    loadChannels(entry, true);
  }

  function select(entryId: string): void {
    pause.cancel();
    const state = rail.get();
    if (state.s !== 'ready') {
      wanted = { key: entryId };
      return;
    }
    const entry = state.shown.find((each) => each.id === entryId);
    if (entry === undefined) return;
    wanted = null;
    const was = list.get().s;
    const again = selected.get()?.id === entryId;
    if (again && was !== 'failed' && was !== 'cancelled') return;
    choose(entry);
    // OK on the entry that failed, or was stopped, is a Try again.
    if (again) askMissing();
  }

  /** Now/next for the rows on screen: none while the list loads or before it reports a range. */
  function showRows(): void {
    const rows = channels.get();
    rowProgrammes.show(
      onScreen === null ? NO_ROWS : rows.slice(onScreen.start, onScreen.end).filter(hasEpg),
    );
  }

  const stops = [
    lists.onChanged((change) => {
      if (change.what === 'rail') loadRail(true);
      const current = selected.get();
      if (change.what !== 'channels' || current === null) return;
      const { accountId, categoryId } = change;
      if (entryHolding([current.group], accountId, categoryId) !== undefined) {
        loadChannels(current, false);
      }
    }),
    // The rows on screen change with the list too: another entry, an account that answered later.
    channels.subscribe(showRows),
  ];
  loadRail(false);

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
    across: { spans, notes, awaiting, failing, sourcesOf: (row) => row.sources },
    itemOf: (row) => row.sources[0].item,
    keyOf: (row) => row.key,
    epgKeyOf: keyOfRow,

    select,
    focusCategory: pause.focus,

    retry() {
      if (rail.get().s === 'failed') {
        loadRail(false);
        return;
      }
      const current = selected.get();
      if (current !== null) loadChannels(current, true);
      askMissing();
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      channelsLoad?.abort();
      listHold?.();
      stopSlow();
      list.set({ s: 'cancelled' });
    },

    play(row) {
      const [{ accountId, item, itemKey, langHint }] = row.sources;
      const current = selected.get();
      if (current !== null) positions.set(current.id, itemKey);
      shared.player.play(ctx.navigation, {
        accountId,
        item,
        itemKey,
        ...(langHint.length === 0 ? {} : { langHint }),
      });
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

    // The player walks no list from here (US-67b), so Back lands on the row it was opened from.
    landing: () => null,

    visible(range) {
      onScreen = range;
      showRows();
    },

    openLanguages: () => openLanguages(ctx),

    canHide: (entry): entry is GroupedEntry => entry !== null,

    hide(entry) {
      const state = rail.get();
      if (state.s === 'ready' && selected.get()?.id === entry.id) {
        const next = neighbourOf(state.shown, entry);
        wanted = next === undefined ? null : { key: next.id };
      }
      leaving.add(entry.id);
      hiding += 1;
      show(false);
      // GroupedLive says the rail changed as it ends, stored or not: it is read again then.
      void sayHidden(ctx, entry.name, lists.hide(entry.group)).then((hidden) => {
        hiding -= 1;
        if (hidden) return;
        leaving.delete(entry.id);
        if (!disposed && rail.get().s === 'ready') show(false);
      });
    },

    back() {
      ctx.navigation.back();
    },

    snapshot(): LivePlace {
      const asked = wanted !== null && 'key' in wanted ? wanted.key : null;
      return { categoryId: selected.get()?.id ?? asked, positions: [...positions] };
    },

    restore(saved) {
      if (!isLivePlace(saved)) return;
      positions = new Map(saved.positions);
      if (saved.categoryId !== null) wanted = { key: saved.categoryId };
    },

    dispose() {
      disposed = true;
      for (const stop of stops.splice(0)) stop();
      pause.cancel();
      stopSlow();
      railHold?.();
      listHold?.();
      railLoad?.abort();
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
