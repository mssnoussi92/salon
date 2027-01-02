// A channel resumed from Home (US-16; 05 §4.5) in the real shell, focus engine and player, started as
// Home and "When Salon opens" start it (../home/watch.ts): it plays at once, and the list it was watched
// from is read behind it, so Up, Down, CH±, the swipe and the channel list work as on a channel chosen in
// Live TV. By the remote and by the finger. The owner's remark of 2 January 2027.
// Placeholders only: made-up accounts on *.example, made-up channels.
import { appError, itemKeyOf, type Favourite, type ItemSummary } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import type { HomeChannel, HomeLastChannel } from '../home/types.ts';
import { createWatch } from '../home/watch.ts';
import {
  BACKUP,
  group,
  MONDAY,
  row,
  source,
  type FakeAccounts,
} from '../live/grouped.test-support.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import {
  channelsOf,
  entry,
  fakeSalon,
  railOf,
  salonAccounts,
  type FakeSalon,
} from '../live/salon.test-support.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  deferred,
  favourite,
  settle,
  startLive,
  stopLive,
  sync,
  type FakeCatalogue,
  type Live,
  type LiveOptions,
} from '../live/test-support.tsx';
import { FIND_WITHIN_MS } from './find-list.ts';
import { LIST_SLOW_MS } from './list-behind.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopLive();
  dom.restore();
});

/** Category 100: channels 1 to 5; 101: from 101; 102: from 201. */
const listOf = (categoryId: string): ItemSummary[] =>
  channels(5, 1 + 100 * (Number(categoryId) - 100)).map((item) => ({
    ...item,
    categoryIds: [categoryId],
  }));

const provider = (catalogue: FakeCatalogue): void => {
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockImplementation((_kind, id) => Promise.resolve(cached(listOf(id))));
};

/** The record the device keeps of `item`, the account in use's; `listId`: where it was watched from. */
function record(item: ItemSummary, listId?: string): HomeLastChannel {
  const { title, categoryIds, num } = item;
  return {
    itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', item.id),
    libraryKey: ACCOUNT.libraryKey,
    kind: 'live',
    snapshot: { title, categoryIds, ...(num === undefined ? {} : { num }) },
    watchedAt: 0,
    ...(listId === undefined ? {} : { listId }),
  };
}

interface Resumed extends LiveOptions {
  readonly accounts?: FakeAccounts;
  readonly favourites?: readonly HomeChannel[];
}

/** Channel 2 of category 100, unless told otherwise, resumed from Home; it plays. */
async function resumed(last: HomeLastChannel, options: Resumed = {}): Promise<Live> {
  const l = await startLive({ uiMode: 'tv', setup: provider, open: null, ...options });
  const { accounts } = options;
  const watch = createWatch(l.shell.context.navigation, {
    account: l.active,
    player: l.player,
    ...(accounts === undefined ? {} : { accounts: { zap: accounts.zap } }),
  });
  sync(() => watch.last(last, options.favourites ?? []));
  await settle();
  sync(() => l.playback.playing());
  await settle();
  return l;
}

const SECOND = listOf('100')[1] as ItemSummary;
const banner = (l: Live): string => l.host.querySelector('[data-part="said"]')?.textContent ?? '';
const playing = (l: Live): string | undefined => {
  const state = l.playback.state.get();
  return 'ctx' in state ? state.ctx.item.title : undefined;
};
const zapListNow = (l: Live) => {
  const state = l.playback.state.get();
  return 'ctx' in state ? state.ctx.zapList : undefined;
};
/** The zap settles, and its channel plays. */
async function settled(l: Live): Promise<void> {
  sync(() => l.clock.advance(400));
  await settle();
  sync(() => l.playback.playing());
}

describe('with the remote (TV)', () => {
  it('a channel that was never in a list kept: its provider’s category, with no new stream', async () => {
    const l = await resumed(record(SECOND));
    // It started alone, at once; the list joined it while it played.
    expect(l.playback.play.mock.calls[0]?.[0]).not.toHaveProperty('zapList');
    expect(l.playback.started.map(({ item }) => item.title)).toEqual(['Channel 2']);
    expect(zapListNow(l)).toMatchObject({ listId: 'category:100', index: 1 });
    expect(l.press('up')).toBe(true);
    expect(banner(l)).toContain('Channel 3');
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
    l.press('down');
    await settled(l);
    expect(playing(l)).toBe('Channel 2');
    l.press('channelDown');
    await settled(l);
    expect(playing(l)).toBe('Channel 1');
    // Left: back to the channel before.
    l.press('left');
    await settled(l);
    expect(playing(l)).toBe('Channel 2');
    // One category was read, the channel's own (AGENTS.md rule 5).
    expect(l.catalogue.items.mock.calls.map(([, id]) => id)).toEqual(['100']);
  });

  it('nothing is asked of the provider before the picture, unless a key wants the list', async () => {
    const l = await startLive({ uiMode: 'tv', setup: provider, open: null });
    const watch = createWatch(l.shell.context.navigation, { account: l.active, player: l.player });
    sync(() => watch.last(record(SECOND), []));
    await settle();
    expect(l.playback.state.get().s).toBe('starting');
    expect(l.catalogue.categories).not.toHaveBeenCalled();
    l.press('up');
    await settle();
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
  });

  it('Up before the list is there waits for it, says so after a while, and zaps once', async () => {
    const list = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    const l = await resumed(record(SECOND), {
      setup(catalogue) {
        provider(catalogue);
        catalogue.items.mockReturnValue(list.promise);
      },
    });
    expect(l.press('up')).toBe(true);
    expect(l.press('up')).toBe(true);
    expect(banner(l)).toContain('Channel 2');
    sync(() => l.clock.advance(LIST_SLOW_MS - 1));
    expect(document.body.textContent).not.toContain(playerEn['player.list.slow']);
    sync(() => l.clock.advance(1));
    expect(document.body.textContent).toContain(playerEn['player.list.slow']);
    list.resolve(cached(listOf('100')));
    await settle();
    expect(banner(l)).toContain('Channel 3');
    await settled(l);
    expect(l.playback.started.map(({ item }) => item.title)).toEqual(['Channel 2', 'Channel 3']);
  });

  it('a list that doesn’t come: it says so, and the next press asks again', async () => {
    const l = await resumed(record(SECOND), {
      locale: 'fr-FR',
      setup(catalogue) {
        provider(catalogue);
        catalogue.items.mockRejectedValueOnce(appError('PROVIDER_DOWN', 'load-category'));
      },
    });
    expect(zapListNow(l)).toBeUndefined();
    l.catalogue.items.mockRejectedValueOnce(appError('PROVIDER_DOWN', 'load-category'));
    l.press('up');
    await settle();
    expect(document.body.textContent).toContain(playerFr['player.list.failed']);
    expect(playing(l)).toBe('Channel 2');
    l.press('up');
    await settle();
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
  });

  it('a channel that doesn’t start any more: Up leaves it', async () => {
    const l = await resumed(record(SECOND));
    const before = l.playback.state.get();
    if (before.s !== 'playing') throw new Error(before.s);
    const { zapList, ...alone } = before.ctx;
    expect(zapList).toBeDefined();
    const error = appError('STREAM_FAILED', 'play');
    sync(() => l.playback.state.set({ s: 'failed', ctx: alone, error, external: [] }));
    l.press('channelUp');
    expect(banner(l)).toContain('Channel 3');
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
  });

  it('OK opens the list it was found in, on the channel', async () => {
    const l = await resumed(record(SECOND));
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(1);
    expect(l.host.querySelector('[data-focus-id$="/guide-title"]')?.textContent).toContain(
      'Category 1',
    );
    l.press('down');
    l.press('ok');
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
  });

  it('OK when none comes opens the categories: a channel can be chosen there', async () => {
    const l = await resumed(record({ ...SECOND, categoryIds: ['999'] }));
    expect(zapListNow(l)).toBeUndefined();
    l.press('ok');
    await settle();
    expect(l.focused()).toBe('guide-rail');
    expect(document.body.textContent).not.toContain(playerEn['player.list.failed']);
    l.press('down');
    l.press('ok');
    await settle();
    l.press('ok');
    await settled(l);
    expect(zapListNow(l)).toMatchObject({ listId: 'category:101' });
    l.press('up');
    await settled(l);
    expect(playing(l)).toBe('Channel 102');
  });

  it('another account’s copy plays for it when the list comes: the list is the channel’s', async () => {
    const list = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    const l = await resumed(record(SECOND), {
      setup(catalogue) {
        provider(catalogue);
        catalogue.items.mockReturnValue(list.promise);
      },
    });
    const before = l.playback.state.get();
    if (before.s !== 'playing') throw new Error(before.s);
    const { accountId, item, itemKey } = before.ctx;
    const copy = source(7, BACKUP);
    const ctx = {
      accountId: copy.accountId,
      item: copy.item,
      itemKey: copy.itemKey,
      origin: { accountId, item, itemKey },
    };
    sync(() => void l.playback.play(ctx));
    sync(() => l.playback.playing());
    const streams = l.playback.started.length;
    list.resolve(cached(listOf('100')));
    await settle();
    expect(l.playback.started).toHaveLength(streams);
    l.press('up');
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
  });

  it('left before the list is there: nothing plays, and nothing more is asked', async () => {
    const list = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    const l = await resumed(record(SECOND), {
      setup(catalogue) {
        provider(catalogue);
        catalogue.items.mockReturnValue(list.promise);
      },
    });
    l.press('up');
    l.press('back');
    await settle();
    expect(l.playback.state.get().s).toBe('idle');
    list.resolve(cached(listOf('100')));
    await settle();
    sync(() => l.clock.advance(LIST_SLOW_MS + 400));
    expect(l.playback.started).toHaveLength(1);
    expect(l.catalogue.items.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
    expect(document.body.textContent).not.toContain(playerEn['player.list.slow']);
  });

  it('OK before the list is there opens it once it is', async () => {
    const list = deferred<Awaited<ReturnType<FakeCatalogue['items']>>>();
    const l = await resumed(record(SECOND), {
      setup(catalogue) {
        provider(catalogue);
        catalogue.items.mockReturnValue(list.promise);
      },
    });
    l.press('ok');
    await settle();
    expect(l.host.querySelector('[data-guide]')).toBeNull();
    list.resolve(cached(listOf('100')));
    await settle();
    expect(l.focused()).toBe('guide-list');
    expect(l.index()).toBe(1);
  });
});

describe('the list it was watched from', () => {
  const STARS: readonly Favourite[] = channels(9)
    .filter(({ id }) => ['2', '7', '9'].includes(id))
    .map((item, i) => favourite(item, i));
  const WATCHED = record(SECOND, 'category:101');

  it('wins over the favourites, while the channel is still in it', async () => {
    const inBoth = { ...SECOND, categoryIds: ['100'] };
    const l = await resumed(record(inBoth, 'category:100'), { favourites: STARS });
    expect(zapListNow(l)).toMatchObject({ listId: 'category:100', index: 1 });
  });

  it('gone: the favourites when it is one of them, else its provider’s category', async () => {
    const starred = await resumed(WATCHED, { favourites: STARS });
    expect(zapListNow(starred)).toMatchObject({ listId: 'favourites', index: 0 });
    stopLive();
    const alone = await resumed(WATCHED);
    expect(zapListNow(alone)).toMatchObject({ listId: 'category:100', index: 1 });
  });

  it('never kept: the favourites at once, as before; but not a list of that one channel', async () => {
    const starred = await resumed(record(SECOND), { favourites: STARS });
    expect(starred.playback.play.mock.calls[0]?.[0].zapList).toMatchObject({
      listId: 'favourites',
      index: 0,
    });
    stopLive();
    const only = await resumed(record(SECOND), { favourites: STARS.slice(0, 1) });
    expect(zapListNow(only)).toMatchObject({ listId: 'category:100' });
  });
});

describe('Salon’s own categories (US-72)', () => {
  const SPORT = 'live/en/sport';
  /** Channel 2 of MONDAY's, in the list "List 1", category 1001. */
  const own = source(2, MONDAY);
  const last = (listId?: string): HomeLastChannel =>
    record({ ...own.item, categoryIds: ['1001'] }, listId);
  /** Backup's list comes first in Live TV's order. */
  const ROWS = [
    row(source(1, MONDAY)),
    // Backup has it too, and its copy is the row's first.
    row(source(2, BACKUP), own),
    row(source(3, BACKUP)),
  ];
  const salonWith = (): FakeSalon =>
    fakeSalon(railOf([entry('live/en/news', 2), entry(SPORT, 1, [BACKUP, MONDAY])]));

  it.each([
    ['the one it was watched from', `group:${SPORT}`],
    ['the one that holds it, when none was kept', undefined],
    ['the one that holds it, when the one kept is gone', 'group:live/en/kids'],
  ])(
    '%s: the channel is at its place, and Up then Down comes back to it',
    async (_name, listId) => {
      const salon = salonWith();
      salon.setChannels(SPORT, channelsOf(ROWS));
      const l = await resumed(last(listId), { accounts: salonAccounts(salon) });
      expect(salon.opened).toEqual([SPORT]);
      expect(zapListNow(l)).toMatchObject({ listId: `group:${SPORT}`, index: 1 });
      // No new stream: this account's channel goes on, though Backup's is the row's first.
      expect(l.playback.started).toHaveLength(1);
      l.press('up');
      await settled(l);
      expect(playing(l)).toBe('Channel 3');
      l.press('down');
      await settled(l);
      expect(l.playback.state.get()).toMatchObject({
        ctx: { itemKey: own.itemKey, accountId: MONDAY.id },
      });
    },
  );

  it('the channel’s own list is asked first: beside a picture a server gives one', async () => {
    const salon = salonWith();
    const asked: string[] = [];
    const { open } = salon.channels;
    const spied: FakeSalon = {
      ...salon,
      channels: {
        open(lists) {
          asked.push(...lists.members.map(({ accountId }) => accountId));
          return open(lists);
        },
      },
    };
    salon.setChannels(SPORT, channelsOf(ROWS));
    await resumed(last(`group:${SPORT}`), { accounts: salonAccounts(spied) });
    expect(asked).toEqual([MONDAY.id, BACKUP.id]);
  });

  it('waits for the channel’s own list, and not for those that are late', async () => {
    const salon = salonWith();
    const COMING = { read: 0, lists: 2, rest: 'coming' } as const;
    salon.setChannels(SPORT, channelsOf(ROWS.slice(0, 1), COMING));
    const l = await resumed(last(`group:${SPORT}`), { accounts: salonAccounts(salon) });
    expect(zapListNow(l)).toBeUndefined();
    salon.setChannels(SPORT, channelsOf(ROWS, { ...COMING, read: 1 }));
    await settle();
    expect(zapListNow(l)).toBeUndefined();
    sync(() => l.clock.advance(PARTIAL_WAIT_MS));
    await settle();
    expect(zapListNow(l)).toMatchObject({ listId: `group:${SPORT}`, index: 1 });
  });

  it('its server doesn’t answer: the provider’s category, from what the device kept', async () => {
    const salon = salonWith();
    const l = await resumed(last(`group:${SPORT}`), {
      accounts: salonAccounts(salon),
      setup(catalogue) {
        catalogue.categories.mockResolvedValue(
          cached([{ ...(categories(1)[0] as ReturnType<typeof categories>[number]), id: '1001' }]),
        );
        catalogue.items.mockResolvedValue(
          cached([source(1, MONDAY).item, own.item, source(4, MONDAY).item]),
        );
      },
    });
    l.press('up');
    sync(() => l.clock.advance(FIND_WITHIN_MS));
    await settle();
    expect(zapListNow(l)).toMatchObject({ listId: 'category:1001', index: 1 });
    await settled(l);
    expect(playing(l)).toBe('Channel 4');
  });

  it('the household shows the providers’ categories: the joined one that holds it', async () => {
    const salon = { ...salonWith(), view: () => 'provider' as const };
    const accounts = salonAccounts(salon);
    const SPORTS = group('Sports', 1, [BACKUP, MONDAY]);
    accounts.lists.rail.mockResolvedValue({
      groups: [group('News', 2, [MONDAY]), SPORTS],
      notes: [],
    });
    accounts.lists.channels.mockResolvedValue({ rows: ROWS, notes: [] });
    const l = await resumed(last(), { accounts });
    expect(zapListNow(l)).toMatchObject({ listId: `group:${SPORTS.key}`, index: 1 });
    l.press('down');
    await settled(l);
    expect(playing(l)).toBe('Channel 1');
  });
});

describe('by swipe (phone)', () => {
  let pointer = 0;
  function swipe(l: Live, dx: number): void {
    const picture = l.host.querySelector(`.${styles.picture ?? 'none'}`);
    if (picture === null) throw new Error('no picture');
    picture.getBoundingClientRect = () => new DOMRect(0, 0, 412, 900);
    pointer += 1;
    const send = (type: string, x: number): void =>
      sync(() => {
        picture.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            pointerId: pointer,
            pointerType: 'touch',
            isPrimary: true,
            clientX: 206 + x,
            clientY: 300,
          }),
        );
      });
    send('pointerdown', 0);
    for (const part of [0.25, 0.5, 0.75, 1]) {
      l.clock.advance(16);
      send('pointermove', dx * part);
    }
    send('pointerup', dx);
  }

  it('a resumed channel changes, there and back', async () => {
    const l = await resumed(record(SECOND), { uiMode: 'touch' });
    swipe(l, -150);
    await settled(l);
    expect(playing(l)).toBe('Channel 3');
    swipe(l, 150);
    await settled(l);
    expect(playing(l)).toBe('Channel 2');
  });
});
