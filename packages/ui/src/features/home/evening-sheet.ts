// The channel's sheet from Home's evening on the TV (UI-14; 05 §2.17, §4.6): Live TV's own sheet, which
// takes from here what it needs of the evening's channels. All of them are favourites; one that is taken
// out leaves the evening, and the remote goes to the row that takes its place.
import { writable, type Clock } from '@salon/core/ports';
import { minuteOf } from '../../components/ends-at.tsx';
import type { SheetChannels } from '../live/channel-sheet.tsx';
import type { EveningChannel } from './evening-programmes.ts';
import type { HomeModel } from './home-model.ts';
import { isGrouped } from './rows.ts';
import type { HomeChannel } from './types.ts';

/** A favourite channel, and as its programmes are asked for. */
export interface Shown {
  readonly channel: HomeChannel;
  readonly asked: EveningChannel;
}

const starred = writable(() => true);

export const eveningSheet = (model: HomeModel, clock: Clock): SheetChannels<Shown> => ({
  programmes: model.evening.programmes,
  now: minuteOf(clock),
  starred,
  stars: true,
  watch: true,
  itemOf: ({ asked }) => asked.item,
  epgKeyOf: ({ asked }) => asked.key,
  play: ({ channel }) => model.open(channel),
  toggleFavourite: ({ channel }) => model.unstar(channel),
  across: {
    sourcesOf: ({ channel }) => (isGrouped(channel) ? channel.sources : []),
    playFrom({ channel }, source) {
      if (isGrouped(channel)) model.playFrom(channel, source);
    },
    more: ({ channel }, signal) => (isGrouped(channel) ? model.elsewhere(channel, signal) : null),
  },
});
