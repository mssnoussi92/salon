// How a channel of Home starts (US-16; 05 §4.5): a favourite with the favourites as its zap list. The
// channel watched last goes back to the list it was watched from, which the player finds while it plays
// (../player/find-list.ts); when none was kept, or that one is the favourites, it starts as its
// favourite does. Home's cards use it, and so does "When Salon opens" (start-channel.ts), so both start
// a channel the same way.
import type { ChannelSource, GroupedChannel } from '@salon/core/app';
import type { AccountId, ItemKey, LibrarySnapshot } from '@salon/core/domain';
import type { PlayContext, ZapEntry } from '@salon/core/ports';
import type { Navigation } from '../../shell/types.ts';
import { categoryOfList, FAVOURITES_ID, FAVOURITES_LIST, zapEntriesOf } from '../live/lists.ts';
import { entryOfList, groupListIdOf, zapEntriesWith } from '../live/zap-rows.ts';
import type { WatchedFrom } from '../player/types.ts';
import { isGrouped, summaryOf } from './rows.ts';
import type { HomeChannel, HomeDeps, HomeLastChannel } from './types.ts';

export type WatchDeps = Pick<HomeDeps, 'account' | 'player'> & {
  readonly accounts?: Pick<NonNullable<HomeDeps['accounts']>, 'zap'>;
};

export interface Watch {
  /** Hands the record's item to the player, for its account; false with no account or item. */
  readonly play: (
    record: LibrarySnapshot & { readonly accountId?: AccountId },
    extra?: Partial<PlayContext>,
  ) => boolean;
  /** A favourite channel plays with `channels`, the favourites, as its zap list. */
  favourite(channel: HomeChannel, channels: readonly HomeChannel[]): void;
  /** The same from another of its sources, chosen in its sheet (US-67b). */
  from(channel: GroupedChannel, source: ChannelSource, channels: readonly HomeChannel[]): void;
  /**
   * The channel watched last, at once: the player finds the list it was watched from. As its favourite
   * among `channels`, when it is one and no other list was kept.
   */
  last(channel: HomeLastChannel, channels: readonly HomeChannel[]): void;
}

export function createWatch(navigation: Navigation, deps: WatchDeps): Watch {
  // The zap list of the favourite channels, built once per list (the controller keeps the array).
  let zapFor: readonly HomeChannel[] | undefined;
  let zapEntries: readonly ZapEntry[] = [];
  const zapList = (channels: readonly HomeChannel[]): readonly ZapEntry[] => {
    if (channels === zapFor) return zapEntries;
    zapFor = channels;
    // One list or the other: a source gives records, or channels with their sources.
    const grouped = channels.filter(isGrouped);
    if (grouped.length === 0) {
      zapEntries = zapEntriesOf(channels.flatMap((each) => (isGrouped(each) ? [] : [each])));
    } else {
      zapEntries = zapEntriesWith(grouped);
      deps.accounts?.zap.keep(zapEntries, grouped);
    }
    return zapEntries;
  };

  /** The favourites as the list of `source`'s row; undefined when it has no place among them. */
  const rowsWith = (
    row: GroupedChannel,
    source: ChannelSource,
    channels: readonly HomeChannel[],
  ) => {
    const rows = channels.filter(isGrouped);
    const index = rows.findIndex(({ key }) => key === row.key);
    if (index === -1) return undefined;
    let entries = zapList(channels);
    if (source !== row.sources[0]) {
      // A list of its own: the row's place in it is the source chosen.
      entries = zapEntriesWith(rows, { index, source });
      deps.accounts?.zap.keep(entries, rows);
    }
    return { listId: groupListIdOf(FAVOURITES_ID), entries, index };
  };

  const recordsWith = (itemKey: ItemKey, channels: readonly HomeChannel[]) => {
    const entries = zapList(channels);
    const index = entries.findIndex((entry) => entry.itemKey === itemKey);
    return index === -1 ? undefined : { listId: FAVOURITES_LIST, entries, index };
  };

  const start = (
    record: Parameters<Watch['play']>[0],
    extra: Partial<PlayContext>,
    from?: WatchedFrom,
  ): boolean => {
    // Its own account, or the one in use.
    const accountId = record.accountId ?? deps.account.get()?.id;
    const item = summaryOf(record);
    if (accountId === undefined || item === null) return false;
    const tags = record.snapshot.langTags;
    const ctx: PlayContext = {
      accountId,
      item,
      itemKey: record.itemKey,
      ...(tags === undefined ? {} : { langHint: tags }),
      ...extra,
    };
    return from === undefined
      ? deps.player.play(navigation, ctx)
      : deps.player.play(navigation, ctx, from);
  };
  const play: Watch['play'] = (record, extra = {}) => start(record, extra);

  const playSource: Watch['from'] = (row, source, channels) => {
    const { accountId, item, itemKey, langHint } = source;
    const list = rowsWith(row, source, channels);
    deps.player.play(navigation, {
      accountId,
      item,
      itemKey,
      ...(langHint.length === 0 ? {} : { langHint }),
      ...(list === undefined ? {} : { zapList: list }),
    });
  };

  const favourite: Watch['favourite'] = (channel, channels) => {
    if (isGrouped(channel)) {
      // A channel several accounts may have: its first source plays, the row's others behind it.
      playSource(channel, channel.sources[0], channels);
      return;
    }
    const list = recordsWith(channel.itemKey, channels);
    play(channel, list === undefined ? {} : { zapList: list });
  };

  /** The favourites with the channel watched last in its place, itself and no other account's copy. */
  const starredWith = (
    { itemKey, accountId }: HomeLastChannel,
    starred: HomeChannel,
    channels: readonly HomeChannel[],
  ) => {
    if (!isGrouped(starred)) return recordsWith(itemKey, channels);
    const own = starred.sources.filter((of) => of.itemKey === itemKey);
    const source = own.find((of) => of.accountId === accountId) ?? own[0];
    return source === undefined ? undefined : rowsWith(starred, source, channels);
  };

  return {
    play,
    favourite,
    from: playSource,
    last(channel, channels) {
      const { itemKey } = channel;
      const starred = channels.find((each) =>
        isGrouped(each)
          ? each.sources.some((of) => of.itemKey === itemKey)
          : each.itemKey === itemKey,
      );
      // Alone among them, it would leave Up and Down with nowhere to go.
      const isOneOfMore = starred !== undefined && channels.length > 1;
      const listId = listToFind(channel.listId);
      if (isOneOfMore && listId === undefined) favourite(starred, channels);
      else {
        start(
          channel,
          {},
          {
            listId,
            favourites: isOneOfMore ? starredWith(channel, starred, channels) : undefined,
          },
        );
      }
    },
  };
}

/** The list that the player has to find: not the favourites, which are here, nor one that is no list of Live TV's. */
function listToFind(listId = ''): string | undefined {
  const entry = categoryOfList(listId) ?? entryOfList(listId);
  return entry === null || entry === FAVOURITES_ID ? undefined : listId;
}
