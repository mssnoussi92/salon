// The rows of a list across the accounts, whatever opened it (US-67, US-72): an entry of the grouped rail
// (./grouped-model.ts) or one of Salon's own (./salon-model.ts). Framework-free: what a row shows and
// plays, its star, its programme, the zap list made of the rows, the row remembered in each entry, and
// the one that Back from the player lands on.
import { rowHolding } from '@salon/core/app';
import type { ChannelSource, GroupedChannel } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import { derived, type ReadableStore, type ZapEntry } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { AppContext } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { lookElsewhere } from './elsewhere.ts';
import { isFavourites } from './lists.ts';
import {
  createMinutes,
  openLanguages,
  type AcrossAccounts,
  type ListState,
  type LiveEntry,
  type LivePlace,
  type LiveTv,
} from './live-view.ts';
import { createProgrammes } from './now-next.ts';
import { accountsIn } from './parts.ts';
import type { GroupedLists, LiveShared, LiveVisit } from './types.ts';
import { entryOfList, groupListIdOf, zapEntriesWith } from './zap-rows.ts';

export const NO_ROWS: readonly GroupedChannel[] = [];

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
export function keepFavourites(
  before: readonly GroupedChannel[],
  latest: readonly GroupedChannel[],
): readonly GroupedChannel[] {
  const kept = before.map((each) => rowHolding(latest, keyOfRow(each)) ?? each);
  const known = new Set(kept);
  return [...kept, ...latest.filter((each) => !known.has(each))];
}

export interface GroupedRowsDeps {
  readonly ctx: AppContext;
  readonly shared: LiveShared;
  readonly lists: Pick<GroupedLists, 'nowNext' | 'starred' | 'setFavourite'>;
  readonly selected: ReadableStore<LiveEntry | null>;
  readonly list: ReadableStore<ListState<GroupedChannel>>;
  /** Whose visit it is (`LiveShared.visit`): the row that was on in it is remembered. */
  readonly of: Extract<LiveVisit['accountId'], 'all' | 'salon'>;
}

type OfRows =
  | 'channels'
  | 'listId'
  | 'programmes'
  | 'now'
  | 'starred'
  | 'stars'
  | 'itemOf'
  | 'keyOf'
  | 'epgKeyOf'
  | 'play'
  | 'toggleFavourite'
  | 'remember'
  | 'entryIndex'
  | 'landing'
  | 'visible'
  | 'openLanguages'
  | 'back';

export interface GroupedRows {
  /** The part of the screen's model that is about the rows. */
  readonly view: Pick<LiveTv<LiveEntry, GroupedChannel>, OfRows>;
  /** How many accounts the rows come from. */
  readonly spans: ReadableStore<number>;
  readonly sheet: Pick<AcrossAccounts<GroupedChannel>, 'sourcesOf' | 'playFrom' | 'more'>;
  /** Another entry opens: its rows on screen aren't known yet. */
  opened(): void;
  /** The row that `entryId` is entered on, and whether the player is what left it there. */
  wanted(entryId: string): { readonly itemKey: ItemKey; readonly lands: boolean } | null;
  positions(): LivePlace['positions'];
  /**
   * What Back brings back. The entry to open instead of the saved one: the player was last on a channel
   * of its list, a zap having moved it, or the list over the video.
   */
  restore(saved: LivePlace): string | null;
  /** Keeps where it was left for the next visit. */
  dispose(): void;
}

export function createGroupedRows(deps: GroupedRowsDeps): GroupedRows {
  const { ctx, shared, lists, selected, list } = deps;
  const { clock } = ctx;
  const { visit } = shared;
  /** Per entry: the channel the list's focus was last on. */
  let positions = new Map<string, string>();
  if (visit?.accountId === deps.of && visit.channelId !== null) {
    positions.set(visit.categoryId, visit.channelId);
  }
  /** The zap list of the rows on screen, built once per list (the controller keeps the array). */
  let zapFor: { readonly rows: readonly GroupedChannel[]; readonly entries: readonly ZapEntry[] } =
    { rows: NO_ROWS, entries: [] };
  /** The row the player was last on, after Back (a zap moved it): the list's focus lands on it. */
  let landOn: { readonly entryId: string; readonly itemKey: ItemKey } | null = null;
  let onScreen: IndexRange | null = null;

  const channels = derived([list], ([state]) => (state.s === 'ready' ? state.channels : NO_ROWS));
  const listId = derived([selected], ([entry]) =>
    entry === null ? 'channels' : `channels-${encodeURIComponent(entry.id)}`,
  );
  const spans = derived([channels], ([rows]) => accountsIn(rows).size);

  const rowProgrammes = createProgrammes<GroupedChannel>({
    clock,
    // The account's own channel: another first source has another guide.
    keyOf: keyOfRow,
    ask({ sources: [{ accountId, item }] }, signal) {
      return lists.nowNext(accountId, [item], { signal }).then((answers) => answers.get(item.id));
    },
  });
  const minutes = createMinutes(clock, rowProgrammes.refresh);

  const toast = (key: MessageKey & `live.favourite.${string}`): void => {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };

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
    if (!row.sources.includes(source)) shared.playedFor = { source: itemKey, row: keyOfRow(row) };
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

  // The rows on screen change with the list too: another entry, an account that answered later.
  const stop = channels.subscribe(showRows);

  return {
    spans,
    view: {
      channels,
      listId,
      programmes: rowProgrammes.programmes,
      now: minutes.now,
      starred: lists.starred,
      stars: true,
      itemOf: (row) => row.sources[0].item,
      keyOf: (row) => row.key,
      epgKeyOf: keyOfRow,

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
        if (row !== null) positions.set(current.id, keyOfRow(row));
        // The rows are away, not the person: the list is made again, and comes back where it was.
        else if (list.get().s === 'ready') positions.delete(current.id);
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

      back() {
        ctx.navigation.back();
      },
    },

    sheet: {
      sourcesOf: (row) => row.sources,
      playFrom: playSource,
      more: ({ sources }, signal) =>
        shared.copies !== undefined && isFavourites(selected.get())
          ? lookElsewhere(shared.copies, sources, signal)
          : null,
    },

    opened() {
      onScreen = null;
    },

    wanted(entryId) {
      if (landOn?.entryId === entryId) return { itemKey: landOn.itemKey, lands: true };
      const key = positions.get(entryId);
      return key === undefined ? null : { itemKey: key as ItemKey, lands: false };
    },

    positions: () => [...positions],

    restore(saved) {
      positions = new Map(saved.positions);
      // Back from the player: the row it was last on, if a zap moved it within one of the entries'
      // lists (05 §4.11.3: "land on the channel in Live TV"), or the list over the video chose it
      // in another entry: Live TV opens on that entry.
      const last = shared.player.lastChannel();
      const entryId = last?.zapList === undefined ? null : entryOfList(last.zapList.listId);
      if (last === null || entryId === null) return null;
      const { playedFor } = shared;
      const itemKey = playedFor?.source === last.itemKey ? playedFor.row : last.itemKey;
      if (positions.get(entryId) !== itemKey) {
        positions.set(entryId, itemKey);
        landOn = { entryId, itemKey };
      }
      return entryId;
    },

    dispose() {
      stop();
      rowProgrammes.dispose();
      minutes.stop();
      const current = selected.get();
      if (current === null) return;
      shared.visit = {
        accountId: deps.of,
        categoryId: current.id,
        channelId: positions.get(current.id) ?? null,
      };
    },
  };
}
