// How a channel of Home starts (US-16; 05 §4.5): a favourite with the favourites as its zap list, the
// channel watched last as its favourite does when it is one, else alone. Home's cards use it, and so
// does "When Salon opens" (start-channel.ts), so both start a channel the same way.
import type { GroupedChannel } from '@salon/core/app';
import type { AccountId, LibrarySnapshot } from '@salon/core/domain';
import type { PlayContext, ZapEntry } from '@salon/core/ports';
import type { Navigation } from '../../shell/types.ts';
import { FAVOURITES_ID, FAVOURITES_LIST, zapEntriesOf } from '../live/lists.ts';
import { groupListIdOf, zapEntriesWith } from '../live/zap-rows.ts';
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
  /** The channel watched last: as its favourite among `channels`, when it is one. */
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

  const play: Watch['play'] = (record, extra = {}) => {
    // Its own account, or the one in use.
    const accountId = record.accountId ?? deps.account.get()?.id;
    const item = summaryOf(record);
    if (accountId === undefined || item === null) return false;
    const tags = record.snapshot.langTags;
    return deps.player.play(navigation, {
      accountId,
      item,
      itemKey: record.itemKey,
      ...(tags === undefined ? {} : { langHint: tags }),
      ...extra,
    });
  };

  /** A channel several accounts may have: its first source plays, the row's others behind it. */
  const playGrouped = (row: GroupedChannel, channels: readonly HomeChannel[]): void => {
    const { accountId, item, itemKey, langHint } = row.sources[0];
    const entries = zapList(channels);
    const index = entries.findIndex((entry) => entry.itemKey === itemKey);
    deps.player.play(navigation, {
      accountId,
      item,
      itemKey,
      ...(langHint.length === 0 ? {} : { langHint }),
      ...(index === -1
        ? {}
        : { zapList: { listId: groupListIdOf(FAVOURITES_ID), entries, index } }),
    });
  };

  const favourite: Watch['favourite'] = (channel, channels) => {
    if (isGrouped(channel)) {
      playGrouped(channel, channels);
      return;
    }
    const entries = zapList(channels);
    const index = entries.findIndex((entry) => entry.itemKey === channel.itemKey);
    play(channel, index === -1 ? {} : { zapList: { listId: FAVOURITES_LIST, entries, index } });
  };

  return {
    play,
    favourite,
    last(channel, channels) {
      const { itemKey } = channel;
      const starred = channels.find((each) =>
        isGrouped(each)
          ? each.sources.some((of) => of.itemKey === itemKey)
          : each.itemKey === itemKey,
      );
      if (starred === undefined) play(channel);
      else favourite(starred, channels);
    },
  };
}
