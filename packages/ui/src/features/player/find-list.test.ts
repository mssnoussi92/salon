// The list of a resumed channel (US-16 AC6; ./find-list.ts): which one, in which order, and what is asked
// for it. The whole player over it is player-resumed.test.tsx. Placeholders only.
import type { CategoryGroup, GroupedChannels, GroupedRail, SalonRailState } from '@salon/core/app';
import type { PlayContext } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { BACKUP, group, MONDAY, row, source } from '../live/grouped.test-support.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import { channelsOf, entry, fakeSalon, railOf, salonAccounts } from '../live/salon.test-support.ts';
import { cached, deferred, fakeCatalogue, settle } from '../live/test-support.tsx';
import { FIND_WITHIN_MS, findList, type ZapList } from './find-list.ts';
import { manualClock } from './test-support.tsx';
import type { WatchedFrom } from './types.ts';

const own = source(2, MONDAY);
/** Channel 2 of MONDAY's, in its category 1001. */
const CHANNEL: PlayContext = {
  accountId: MONDAY.id,
  itemKey: own.itemKey,
  item: { ...own.item, categoryIds: ['1001'] },
};
const ROWS = [row(source(1, MONDAY)), row(own), row(source(3, BACKUP))];
const FAVOURITES: ZapList = {
  listId: 'favourites',
  entries: [
    { itemKey: own.itemKey, item: own.item },
    { itemKey: source(9, MONDAY).itemKey, item: source(9, MONDAY).item },
  ],
  index: 0,
};
const SPORT = 'live/en/sport';
const COMING = { read: 1, lists: 2, rest: 'coming' } as const;

function setup(rail?: SalonRailState) {
  const salon = fakeSalon(rail);
  const accounts = salonAccounts(salon);
  const catalogue = fakeCatalogue();
  const clock = manualClock();
  const leave = new AbortController();
  return {
    salon,
    accounts,
    catalogue,
    clock,
    leave,
    find(
      from: WatchedFrom = {},
      grouped: { readonly accounts: typeof accounts.live } | null = { accounts: accounts.live },
    ) {
      const found = vi.fn<(list: ZapList | null) => void>();
      const deps = {
        clock,
        catalogue,
        ...(grouped === null ? {} : { grouped: { ...grouped, zap: accounts.zap } }),
      };
      void findList(deps, CHANNEL, from, leave.signal).then(found);
      return found;
    },
  };
}
const idOf = (found: ReturnType<ReturnType<typeof setup>['find']>): string | null | undefined =>
  found.mock.calls[0]?.[0] === null ? null : found.mock.calls[0]?.[0]?.listId;

describe('Salon’s own categories', () => {
  it('a row under an entry, a country’s, is a list of its own', async () => {
    const s = setup(railOf([entry('live/ar/general', 1, [MONDAY], ['eg'])]));
    s.salon.setChannels('live/ar/general/eg', channelsOf(ROWS));
    const found = s.find({ listId: 'group:live/ar/general/eg' });
    await settle();
    expect(s.salon.opened).toEqual(['live/ar/general/eg']);
    expect(idOf(found)).toBe('group:live/ar/general/eg');
  });

  it('an entry that has folded into “Others” since: that one', async () => {
    const others = { ...entry('live/en/other', 1, [MONDAY]), folded: ['sport'] as const };
    const s = setup(railOf([others]));
    s.salon.setChannels('live/en/other', channelsOf(ROWS));
    const found = s.find({ listId: `group:${SPORT}` });
    await settle();
    expect(idOf(found)).toBe('group:live/en/other');
  });

  it('waits for the entry kept until the rail is settled, then takes one that holds the channel’s list', async () => {
    const general = entry('live/en/general', 1, [MONDAY]);
    const s = setup(railOf([general], { settled: false }));
    s.salon.setChannels('live/en/general', channelsOf(ROWS));
    const found = s.find({ listId: `group:${SPORT}` });
    await settle();
    expect(s.salon.opened).toEqual([]);
    s.salon.setRail(railOf([general]));
    await settle();
    expect(idOf(found)).toBe('group:live/en/general');
  });

  it('the favourites come before another category, and after the one kept', async () => {
    const s = setup(railOf([entry('live/en/general', 1, [MONDAY])]));
    const found = s.find({ listId: `group:${SPORT}`, favourites: FAVOURITES });
    await settle();
    expect(found).toHaveBeenCalledWith(FAVOURITES);
    expect(s.salon.opened).toEqual([]);
  });

  it('a list that the household hides holds nothing', async () => {
    const sport = entry(SPORT, 1, [MONDAY]);
    const lists: CategoryGroup = {
      key: SPORT,
      name: '',
      members: (sport.lists?.members ?? []).map((member) => ({ ...member, visible: false })),
    };
    const s = setup(railOf([{ ...sport, lists }]));
    s.catalogue.categories.mockResolvedValue(cached([]));
    const found = s.find();
    await settle();
    expect(found).toHaveBeenCalledWith(null);
  });

  it('the channel left the list kept: the next one, and nothing more is asked of that one', async () => {
    const s = setup(railOf([entry(SPORT, 1, [MONDAY])]));
    s.salon.setChannels(SPORT, channelsOf([row(source(1, MONDAY))]));
    const found = s.find({ listId: `group:${SPORT}`, favourites: FAVOURITES });
    await settle();
    expect(found).toHaveBeenCalledWith(FAVOURITES);
  });
});

describe('the accounts’ categories together', () => {
  const SPORTS = group('Sports', 1, [BACKUP, MONDAY]);

  it('an account that is down keeps nobody waiting: the group, then its rows a second later', async () => {
    const s = setup();
    const rail = deferred<GroupedRail>();
    const rows = deferred<GroupedChannels>();
    s.accounts.lists.rail.mockImplementation((opts) => {
      opts?.onPartial?.({ groups: [SPORTS], notes: [] });
      return rail.promise;
    });
    s.accounts.lists.channels.mockImplementation((_group, opts) => {
      opts?.onPartial?.({ rows: ROWS.slice(0, 1), notes: [] });
      opts?.onPartial?.({ rows: ROWS, notes: [] });
      return rows.promise;
    });
    const found = s.find({ listId: `group:${SPORTS.key}` });
    await settle();
    expect(found).not.toHaveBeenCalled();
    s.clock.advance(PARTIAL_WAIT_MS);
    await settle();
    expect(found.mock.calls[0]?.[0]).toMatchObject({ listId: `group:${SPORTS.key}`, index: 1 });
    // The rest isn't asked any more: the channel list reads it when it opens.
    expect(s.accounts.lists.channels.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(s.accounts.lists.rail.mock.calls[0]?.[0]?.signal?.aborted).toBe(true);
  });

  it('not grouped: the provider’s category of the channel’s account alone', async () => {
    const s = setup();
    s.accounts.grouped.set(false);
    s.catalogue.categories.mockResolvedValue(
      cached([{ kind: 'live', id: '1001', name: 'Sports', order: 0, adult: false, langTags: [] }]),
    );
    s.catalogue.items.mockResolvedValue(cached([source(1, MONDAY).item, own.item]));
    const found = s.find({ listId: `group:${SPORTS.key}` });
    await settle();
    expect(found.mock.calls[0]?.[0]).toMatchObject({ listId: 'category:1001', index: 1 });
    expect(s.accounts.lists.rail).not.toHaveBeenCalled();
  });
});

describe('time, and leaving', () => {
  it('what is open is closed when the time is over, and the provider’s category is asked', async () => {
    const s = setup(railOf([entry(SPORT, 1, [MONDAY])]));
    const close = vi.fn<() => void>();
    const { open } = s.salon.channels;
    const live = {
      ...s.accounts.live,
      salon: () =>
        Promise.resolve({
          ...s.salon,
          channels: { open: (lists: CategoryGroup) => ({ ...open(lists), close }) },
        }),
    };
    s.salon.setChannels(SPORT, channelsOf([], COMING));
    s.find({}, { accounts: live });
    await settle();
    expect(close).not.toHaveBeenCalled();
    expect(s.catalogue.categories).not.toHaveBeenCalled();
    s.clock.advance(FIND_WITHIN_MS);
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
    expect(s.catalogue.categories).toHaveBeenCalledTimes(1);
  });

  it('the player is left: null, and every request is stopped', async () => {
    const s = setup();
    const found = s.find({}, null);
    await settle();
    s.leave.abort();
    await settle();
    expect(found).toHaveBeenCalledWith(null);
    expect(s.catalogue.categories.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(s.catalogue.items).not.toHaveBeenCalled();
  });

  it('a list that fails is the same as one that is gone', async () => {
    const s = setup();
    s.catalogue.categories.mockRejectedValue(new Error('down'));
    const found = s.find({ listId: 'category:1001' }, null);
    await settle();
    expect(found).toHaveBeenCalledWith(null);
  });
});
