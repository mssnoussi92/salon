// The channels of an entry of Salon's own list (US-72 PR 3a; ADR-0024 §5.4): the reading of ./reading.ts,
// whose lists become the rows of grouped Live TV and are read by themselves to the bound.
//
// - A row of ornaments is no channel (`isHeading`).
import { isHeading, itemKeyOf } from '../../domain/index.ts';
import { createRowJoin } from '../sources/grouping.ts';
import type { ChannelSource, GroupedChannel } from '../sources/types.ts';
import { createEntryReader, type ReadingDeps, type Shelf } from './reading.ts';
import type { SalonChannels } from './types.ts';

export interface SalonChannelsDeps extends ReadingDeps {
  /** `maxChannelsOf` the device's byte guard. */
  readonly maxChannels: number;
}

function createShelf(): Shelf<GroupedChannel> {
  const join = createRowJoin();
  return {
    rows: () => join.rows(),
    add({ member: { accountId, libraryKey, category }, shown, twinOf }, inSlices, draw) {
      return inSlices(
        shown,
        (item) => {
          if (isHeading(item.name)) return;
          const source: ChannelSource = {
            accountId,
            libraryKey,
            item,
            itemKey: itemKeyOf(libraryKey, item.kind, item.id),
            langHint: category.langTags,
          };
          // Its neighbour's library may hide one that its own shows.
          if (twinOf === undefined || !join.addTwin(source, { accountId: twinOf, item })) {
            join.add(source);
          }
        },
        draw,
      );
    },
  };
}

export function createSalonChannels(deps: SalonChannelsDeps): SalonChannels {
  const reader = createEntryReader(deps, {
    kind: 'live',
    what: 'channels',
    maxItems: deps.maxChannels,
    ahead: null,
    createShelf,
  });
  return { open: (lists) => reader.open(lists), dispose: () => reader.forget() };
}
