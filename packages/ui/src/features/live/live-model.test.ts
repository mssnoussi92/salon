// Live TV's model without a view (US-19): the rail through the visibility rule, the selection's
// order, select on focus, the slow line and Cancel, revalidations, the session's memory per
// account, now/next for the rows on screen once they stay, and Play's context. Placeholders only.
import type { Cached } from '@salon/core/app';
import {
  appError,
  AppFailure,
  itemKeyOf,
  type Category,
  type ItemSummary,
  type Programme,
} from '@salon/core/domain';
import { writable, type PlayContext, type WritableStore } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import type { AppContext, Navigation, RouteParams } from '../../shell/types.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import type { PlayerLauncher } from '../player/types.ts';
import { zapListIdOf } from './lists.ts';
import { createLiveModel, type LiveModel } from './live-model.ts';
import { SLOW_MS } from './live-view.ts';
import { EPG_DELAY_MS, EPG_KEEP_MS } from './now-next.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  deferred,
  fakeCatalogue,
  fakeLanguages,
  OTHER_ACCOUNT,
  programme,
  type FakeCatalogue,
  type FakeLanguages,
} from './test-support.tsx';
import type { LiveAccount, LiveShared } from './types.ts';

/** Lets the catalogue's answers reach the model. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Setup {
  readonly model: LiveModel;
  readonly catalogue: FakeCatalogue;
  readonly languages: FakeLanguages;
  readonly clock: ManualClock;
  readonly shared: LiveShared;
  readonly navigate: Mock<Navigation['navigate']>;
  readonly back: Mock<Navigation['back']>;
  readonly play: Mock<PlayerLauncher['play']>;
  readonly active: WritableStore<LiveAccount | null>;
}

const models: LiveModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

interface SetupOptions {
  readonly params?: RouteParams;
  readonly shared?: LiveShared;
  readonly saved?: unknown;
  readonly categories?: readonly Category[];
  readonly channels?: readonly ItemSummary[];
  readonly catalogue?: FakeCatalogue;
  readonly languages?: FakeLanguages;
  readonly navigate?: (path: string) => boolean;
  /** The channel the player was last on (US-20). */
  readonly lastChannel?: PlayContext;
}

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const catalogue = options.catalogue ?? fakeCatalogue();
  if (options.catalogue === undefined) {
    catalogue.categories.mockResolvedValue(cached([...(options.categories ?? categories(3))]));
    catalogue.items.mockResolvedValue(cached([...(options.channels ?? channels(5))]));
  }
  const languages = options.languages ?? fakeLanguages();
  const clock = manualClock();
  const navigate = vi.fn<Navigation['navigate']>(options.navigate ?? (() => true));
  const back = vi.fn<Navigation['back']>(() => true);
  const play = vi.fn<PlayerLauncher['play']>(() => true);
  const active = writable<LiveAccount | null>(ACCOUNT);
  const shared: LiveShared = options.shared ?? {
    session: { active },
    player: { play, lastChannel: () => options.lastChannel ?? null },
    visit: null,
    salon: null,
    chosen: null,
    lists: null,
  };
  const ctx = {
    clock,
    services: { catalogue, languages: languages.service },
    navigation: { navigate, back },
  } as unknown as AppContext;
  const model = createLiveModel(ctx, shared, options.params ?? {});
  if (options.saved !== undefined) model.restore?.(options.saved);
  models.push(model);
  await flush();
  return { model, catalogue, languages, clock, shared, navigate, back, play, active };
}

const selectedId = (model: LiveModel): string | undefined => model.selected.get()?.id;

describe('the rail', () => {
  it('lists the live categories the rule keeps, and selects the first', async () => {
    const languages = fakeLanguages();
    languages.hide(['100']);
    const { model, catalogue } = await setup({ languages });
    expect(catalogue.categories).toHaveBeenCalledWith('live', {
      priority: 'user',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(model.rail.get()).toMatchObject({ s: 'ready', total: 3 });
    const state = model.rail.get();
    expect(state.s === 'ready' && state.shown.map((c) => c.id)).toEqual(['101', '102']);
    expect(selectedId(model)).toBe('101');
    expect(catalogue.items).toHaveBeenCalledWith('live', '101', {
      priority: 'user',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(model.list.get()).toMatchObject({ s: 'ready' });
    expect(model.channels.get()).toHaveLength(5);
    expect(model.listId.get()).toBe('channels-101');
  });

  it('a change of the household’s choices filters again; hiding the selected one moves to the first', async () => {
    const { model, languages, catalogue } = await setup();
    model.select('102');
    await flush();
    languages.hide(['101']);
    expect(selectedId(model)).toBe('102');
    expect(catalogue.items).toHaveBeenCalledTimes(2);
    languages.hide(['102']);
    expect(selectedId(model)).toBe('100');
    languages.hide(['100', '101', '102']);
    expect(model.rail.get()).toMatchObject({ s: 'ready', shown: [], total: 3 });
    expect(model.selected.get()).toBeNull();
    expect(model.list.get()).toEqual({ s: 'none' });
  });

  it('a failure shows; Try again loads the categories again', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockRejectedValue(
      new AppFailure(appError('PROVIDER_DOWN', 'load-categories', { httpStatus: 521 })),
    );
    const { model } = await setup({ catalogue });
    expect(model.rail.get()).toMatchObject({ s: 'failed', error: { code: 'PROVIDER_DOWN' } });
    catalogue.categories.mockResolvedValue(cached(categories(1)));
    catalogue.items.mockResolvedValue(cached(channels(1)));
    model.retry();
    expect(model.rail.get()).toEqual({ s: 'loading' });
    await flush();
    expect(model.rail.get()).toMatchObject({ s: 'ready' });
    expect(model.list.get()).toMatchObject({ s: 'ready' });
  });

  it('a revalidation that changed the categories swaps them quietly; others do nothing', async () => {
    const { model, catalogue } = await setup();
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: false });
    catalogue.revalidate({ ref: { store: 'categories', kind: 'movie' }, changed: true });
    expect(catalogue.categories).toHaveBeenCalledOnce();
    catalogue.categories.mockResolvedValue(cached(categories(4)));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    expect(model.rail.get()).toMatchObject({ s: 'ready', total: 3 });
    await flush();
    expect(model.rail.get()).toMatchObject({ s: 'ready', total: 4 });
    expect(selectedId(model)).toBe('100');
    expect(catalogue.items).toHaveBeenCalledOnce();
    // A quiet reload that fails keeps the rail.
    catalogue.categories.mockRejectedValue(new Error('gone'));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    await flush();
    expect(model.rail.get()).toMatchObject({ s: 'ready', total: 4 });
  });

  it('a renamed selected category stays selected without a reload', async () => {
    const { model, catalogue } = await setup();
    const renamed = categories(3).map((c) => (c.id === '100' ? { ...c, name: 'Renamed' } : c));
    catalogue.categories.mockResolvedValue(cached(renamed));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    await flush();
    expect(model.selected.get()?.name).toBe('Renamed');
    expect(catalogue.items).toHaveBeenCalledOnce();
  });
});

describe('the selection', () => {
  it('the route’s category first', async () => {
    const { model } = await setup({ params: { catId: '102' } });
    expect(selectedId(model)).toBe('102');
  });

  it('a hidden or unknown category in the route gives way to the first', async () => {
    const languages = fakeLanguages();
    languages.hide(['102']);
    const { model } = await setup({ params: { catId: '102' }, languages });
    expect(selectedId(model)).toBe('100');
  });

  it('Back’s snapshot beats the route, with each category’s remembered channel', async () => {
    const first = await setup();
    first.model.select('101');
    await flush();
    first.model.remember(channels(5)[3] ?? null);
    const saved = first.model.snapshot?.();
    const { model } = await setup({ params: { catId: '102' }, saved });
    expect(selectedId(model)).toBe('101');
    expect(model.entryIndex()).toBe(3);
  });

  it('a snapshot of something else is ignored', async () => {
    const { model } = await setup({ saved: { other: true } });
    expect(selectedId(model)).toBe('100');
  });

  it('the session’s visit comes back for the same account only (a tab switch, 05 §5.5)', async () => {
    const first = await setup();
    first.model.select('102');
    await flush();
    first.model.remember(channels(5)[2] ?? null);
    first.model.dispose();
    expect(first.shared.visit).toEqual({
      accountId: ACCOUNT.id,
      categoryId: '102',
      channelId: '3',
    });
    const again = await setup({ shared: first.shared });
    expect(selectedId(again.model)).toBe('102');
    expect(again.model.entryIndex()).toBe(2);
    again.model.dispose();

    first.active.set(OTHER_ACCOUNT);
    const other = await setup({ shared: first.shared });
    expect(selectedId(other.model)).toBe('100');
    expect(other.model.entryIndex()).toBe(0);
  });

  it('the visit is kept under the account the screen opened with, not the one active at close', async () => {
    const first = await setup();
    first.model.select('102');
    await flush();
    first.active.set(OTHER_ACCOUNT);
    first.model.dispose();
    expect(first.shared.visit?.accountId).toBe(ACCOUNT.id);
    const other = await setup({ shared: first.shared });
    expect(selectedId(other.model)).toBe('100');
  });

  it('select loads at once; the same category again does nothing', async () => {
    const { model, catalogue } = await setup();
    model.select('101');
    expect(model.list.get()).toEqual({ s: 'loading', slow: false });
    expect(model.listId.get()).toBe('channels-101');
    await flush();
    model.select('101');
    model.select('999');
    expect(catalogue.items).toHaveBeenCalledTimes(2);
  });

  it('a choice made while the rail loads waits for it', async () => {
    const catalogue = fakeCatalogue();
    const answer = deferred<Cached<Category[]>>();
    catalogue.categories.mockReturnValue(answer.promise);
    catalogue.items.mockResolvedValue(cached(channels(2)));
    const { model } = await setup({ catalogue });
    model.select('101');
    expect(model.snapshot?.()).toEqual({ categoryId: '101', positions: [] });
    answer.resolve(cached(categories(3)));
    await flush();
    expect(selectedId(model)).toBe('101');
  });

  it('the rail’s focus selects after 350 ms unless it moves on (UX-7)', async () => {
    const { model, clock, catalogue } = await setup();
    model.focusCategory('101');
    clock.advance(SELECT_DELAY_MS - 1);
    model.focusCategory('101');
    model.focusCategory('102');
    clock.advance(SELECT_DELAY_MS - 1);
    expect(selectedId(model)).toBe('100');
    clock.advance(1);
    expect(selectedId(model)).toBe('102');
    await flush();
    model.focusCategory('101');
    model.focusCategory(null);
    clock.advance(SELECT_DELAY_MS);
    expect(selectedId(model)).toBe('102');
    model.focusCategory('102');
    expect(clock.pending()).toBe(1); // the minute's tick only
    expect(catalogue.items).toHaveBeenCalledTimes(2);
  });
});

describe('the channels', () => {
  it('after 8 s the provider is slow; Cancel stops the load, Try again starts it again', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    const { model, clock } = await setup({ catalogue });
    const signal = catalogue.items.mock.calls[0]?.[2]?.signal;
    clock.advance(SLOW_MS - 1);
    expect(model.list.get()).toEqual({ s: 'loading', slow: false });
    clock.advance(1);
    expect(model.list.get()).toEqual({ s: 'loading', slow: true });
    model.cancel();
    expect(model.list.get()).toEqual({ s: 'cancelled' });
    expect(signal?.aborted).toBe(true);
    model.cancel();
    expect(model.list.get()).toEqual({ s: 'cancelled' });
    catalogue.items.mockResolvedValue(cached(channels(3)));
    model.retry();
    await flush();
    expect(model.channels.get()).toHaveLength(3);
    // A cancelled category is loaded again by choosing it.
    catalogue.items.mockReturnValue(new Promise(() => undefined));
    model.select('101');
    model.cancel();
    model.select('101');
    expect(model.list.get()).toEqual({ s: 'loading', slow: false });
  });

  it('a failure shows its error; the last choice wins over an earlier answer', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    const first = deferred<Cached<ItemSummary[]>>();
    catalogue.items.mockReturnValueOnce(first.promise);
    catalogue.items.mockRejectedValueOnce(
      new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 6e6 })),
    );
    const { model } = await setup({ catalogue });
    model.select('101');
    await flush();
    first.resolve(cached(channels(9)));
    await flush();
    expect(model.list.get()).toMatchObject({ s: 'failed', error: { code: 'CATEGORY_TOO_LARGE' } });
    expect(model.channels.get()).toEqual([]);
  });

  it('a revalidation of the selected category swaps its list quietly', async () => {
    const { model, catalogue } = await setup();
    catalogue.items.mockResolvedValue(cached(channels(7)));
    catalogue.revalidate({
      ref: { store: 'items', kind: 'live', categoryId: '101' },
      changed: true,
    });
    catalogue.revalidate({
      ref: { store: 'items', kind: 'movie', categoryId: '100' },
      changed: true,
    });
    expect(catalogue.items).toHaveBeenCalledOnce();
    catalogue.revalidate({
      ref: { store: 'items', kind: 'live', categoryId: '100' },
      changed: true,
    });
    expect(model.list.get()).toMatchObject({ s: 'ready' });
    await flush();
    expect(model.channels.get()).toHaveLength(7);
    catalogue.items.mockRejectedValue(new Error('gone'));
    catalogue.revalidate({
      ref: { store: 'items', kind: 'live', categoryId: '100' },
      changed: true,
    });
    await flush();
    expect(model.channels.get()).toHaveLength(7);
  });

  it('the list is entered on the channel last focused in each category, else the first', async () => {
    const { model } = await setup();
    expect(model.entryIndex()).toBe(0);
    model.remember(channels(5)[4] ?? null);
    expect(model.entryIndex()).toBe(4);
    model.remember(null);
    expect(model.entryIndex()).toBe(0);
    model.remember(channels(9, 100)[0] ?? null); // a channel no longer in the list
    expect(model.entryIndex()).toBe(0);
  });
});

describe('now and next (EPG-01)', () => {
  const at = (n: number): number => n * 60_000;
  const answer = (id: string, list: readonly Programme[]) =>
    new Map<string, Programme[]>([[id, [...list]]]);

  it('asks for the rows on screen once they stay 300 ms, one channel a call', async () => {
    const list = channels(6);
    const plain = { ...list[2], epgChannelId: '' } as ItemSummary;
    const { model, catalogue, clock } = await setup({
      channels: [list[0], list[1], plain, list[3], list[4], list[5]] as ItemSummary[],
    });
    catalogue.nowNext.mockImplementation((asked) =>
      Promise.resolve(answer(asked[0]?.id ?? '', [programme('epg', 'News', at(0), at(30))])),
    );
    model.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS - 1);
    model.visible({ start: 0, end: 4 });
    clock.advance(EPG_DELAY_MS - 1);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    clock.advance(1);
    expect(catalogue.nowNext.mock.calls.map(([asked]) => asked.map((c) => c.id))).toEqual([
      ['1'],
      ['2'],
      ['4'],
    ]);
    await flush();
    expect([...model.programmes.get().keys()]).toEqual(['1', '2', '4']);
    // Known channels are not asked again.
    model.visible({ start: 1, end: 5 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext.mock.calls.slice(3).map(([asked]) => asked[0]?.id)).toEqual(['5']);
  });

  it('no answer, an empty one or a failure: no line, and not asked again for 5 min', async () => {
    const { model, catalogue, clock } = await setup();
    catalogue.nowNext
      .mockResolvedValueOnce(new Map())
      .mockResolvedValueOnce(answer('2', []))
      .mockRejectedValueOnce(new Error('no guide'));
    model.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(model.programmes.get().size).toBe(0);
    catalogue.nowNext.mockImplementation((asked) =>
      Promise.resolve(answer(asked[0]?.id ?? '', [programme('epg', 'News', at(0), at(30))])),
    );
    // Scrolled away and back: those three are known for now.
    model.visible({ start: 3, end: 5 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    model.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(catalogue.nowNext.mock.calls.map(([asked]) => asked[0]?.id)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // The minute's refresh asks again for the rows on screen once their answer is 5 min old.
    clock.advance(EPG_KEEP_MS);
    await flush();
    expect(catalogue.nowNext).toHaveBeenCalledTimes(5);
    clock.advance(at(1));
    await flush();
    expect(catalogue.nowNext.mock.calls.slice(5).map(([asked]) => asked[0]?.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect([...model.programmes.get().keys()]).toEqual(['4', '5', '1', '2', '3']);
  });

  it('a row that scrolls away aborts its own request; the others go on', async () => {
    const { model, catalogue, clock } = await setup();
    catalogue.nowNext.mockReturnValue(new Promise(() => undefined));
    model.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    const signals = catalogue.nowNext.mock.calls.map(([, o]) => o?.signal);
    model.visible({ start: 2, end: 5 });
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, false]);
    // Only the new rows are asked, once they stay.
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext.mock.calls.slice(3).map(([asked]) => asked[0]?.id)).toEqual([
      '4',
      '5',
    ]);
  });

  it('another category keeps what is known of a channel', async () => {
    const { model, catalogue, clock } = await setup();
    catalogue.nowNext.mockImplementation((asked) =>
      Promise.resolve(answer(asked[0]?.id ?? '', [programme('epg', 'News', at(0), at(30))])),
    );
    model.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    model.select('101');
    await flush();
    expect([...model.programmes.get().keys()]).toEqual(['1', '2']);
    model.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext.mock.calls.map(([asked]) => asked[0]?.id)).toEqual(['1', '2', '3']);
  });

  it('a range given while the list loads is asked for once it is there', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(1)));
    const later = deferred<Cached<ItemSummary[]>>();
    catalogue.items.mockReturnValue(later.promise);
    const { model, clock } = await setup({ catalogue });
    model.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    later.resolve(cached(channels(2)));
    await flush();
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(2);
  });

  it('an answer after the screen closed or the category changed is dropped', async () => {
    const { model, catalogue, clock } = await setup();
    const late = deferred<ReadonlyMap<string, readonly Programme[]>>();
    catalogue.nowNext.mockReturnValue(late.promise);
    model.visible({ start: 0, end: 1 });
    clock.advance(EPG_DELAY_MS);
    const signal = catalogue.nowNext.mock.calls[0]?.[1]?.signal;
    model.select('101');
    expect(signal?.aborted).toBe(true);
    late.resolve(answer('1', [programme('epg', 'News', at(0), at(30))]));
    await flush();
    expect(model.programmes.get().size).toBe(0);
  });

  it('the clock of the lines moves on at each minute', async () => {
    const { model, clock } = await setup();
    expect(model.now.get()).toBe(0);
    clock.advance(at(1) - 1);
    expect(model.now.get()).toBe(0);
    clock.advance(1);
    expect(model.now.get()).toBe(at(1));
    model.dispose();
    clock.advance(at(5));
    expect(model.now.get()).toBe(at(1));
  });
});

describe('play and the other ways out', () => {
  it('Play hands the channel to the player with its key, the category’s language tags and its channels as the zap list', async () => {
    const tagged = categories(2, ['ar']);
    const { model, play } = await setup({ categories: tagged });
    const channel = channels(5)[3] as ItemSummary;
    model.play(channel);
    const keyOf = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'live', id);
    expect(play).toHaveBeenCalledWith(expect.anything(), {
      accountId: ACCOUNT.id,
      item: channel,
      itemKey: keyOf('4'),
      langHint: ['ar'],
      zapList: {
        listId: zapListIdOf('100'),
        // US-20 AC1: the category as shown, in its order, each entry with the category's hint.
        entries: model.channels
          .get()
          .map((item) => ({ itemKey: keyOf(item.id), item, langHint: ['ar'] })),
        index: 3,
      },
    });
    expect(model.entryIndex()).toBe(3);
  });

  it('the zap list is the same array while the list stays (the controller walks it), a new one after a change', async () => {
    const { model, play } = await setup();
    const listed = model.channels.get();
    model.play(listed[1] as ItemSummary);
    model.play(listed[4] as ItemSummary);
    const [first, second] = play.mock.calls.map(([, ctx]) => ctx.zapList);
    expect(first?.entries).toBe(second?.entries);
    expect([first?.index, second?.index]).toEqual([1, 4]);
    expect(first?.entries[0]).not.toHaveProperty('langHint');
    model.select('101');
    await flush();
    model.play(model.channels.get()[0] as ItemSummary);
    const third = play.mock.lastCall?.[1].zapList;
    expect(third?.listId).toBe(zapListIdOf('101'));
    expect(third?.entries).not.toBe(first?.entries);
  });

  it('a channel no longer in the list plays without a zap list', async () => {
    const { model, play } = await setup();
    model.play(channels(1, 900)[0] as ItemSummary);
    expect(play.mock.lastCall?.[1]).not.toHaveProperty('zapList');
  });

  it('Back from the player on a channel a zap moved it to: the list lands there, once', async () => {
    const first = await setup();
    const listed = first.model.channels.get();
    first.model.play(listed[1] as ItemSummary);
    const handed = first.play.mock.lastCall?.[1];
    const saved = first.model.snapshot?.();
    const entries = handed?.zapList?.entries ?? [];
    const zappedTo = entries[3];
    if (handed === undefined || zappedTo === undefined) throw new Error('no zap list');
    const lastChannel: PlayContext = {
      ...handed,
      item: zappedTo.item,
      itemKey: zappedTo.itemKey,
      zapList: { listId: zapListIdOf('100'), entries, index: 3 },
    };
    const { model } = await setup({ saved, lastChannel });
    expect(model.entryIndex()).toBe(3);
    expect(model.landing()).toBe(3);
    expect(model.landing()).toBeNull();
  });

  it('no landing when the player stayed on the channel chosen, or the list is another account’s or not ours', async () => {
    const first = await setup();
    const listed = first.model.channels.get();
    first.model.play(listed[2] as ItemSummary);
    const handed = first.play.mock.lastCall?.[1];
    if (handed === undefined) throw new Error('nothing played');
    const saved = first.model.snapshot?.();
    const same = await setup({ saved, lastChannel: handed });
    expect(same.model.landing()).toBeNull();
    expect(same.model.entryIndex()).toBe(2);
    const moved = { ...handed, item: listed[4] as ItemSummary };
    const other = await setup({ saved, lastChannel: { ...moved, accountId: OTHER_ACCOUNT.id } });
    expect(other.model.landing()).toBeNull();
    const home = await setup({
      saved,
      lastChannel: { ...moved, zapList: { listId: 'home', entries: [], index: 0 } },
    });
    expect(home.model.landing()).toBeNull();
    expect(home.model.entryIndex()).toBe(2);
  });

  it('no tags, no hint; no account, no player', async () => {
    const { model, play, active } = await setup();
    const channel = channels(1)[0] as ItemSummary;
    model.play(channel);
    expect(play.mock.lastCall?.[1]).not.toHaveProperty('langHint');
    active.set(null);
    model.play(channel);
    expect(play).toHaveBeenCalledOnce();
  });

  it('Content languages opens Settings’ page, else Settings; Back is the shell’s', async () => {
    const { model, navigate, back } = await setup({ navigate: (path) => path === '/settings' });
    model.openLanguages();
    expect(navigate.mock.calls.map(([path]) => path)).toEqual(['/settings/languages', '/settings']);
    model.back();
    expect(back).toHaveBeenCalledOnce();
  });

  it('closing aborts the loads and stops listening', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(1)));
    const { model } = await setup({ catalogue });
    const signal = catalogue.items.mock.calls[0]?.[2]?.signal;
    model.dispose();
    expect(signal?.aborted).toBe(true);
    catalogue.revalidate({ ref: { store: 'categories', kind: 'live' }, changed: true });
    expect(catalogue.categories).toHaveBeenCalledOnce();
  });

  it('a model needs the CatalogueService', () => {
    const ctx = { services: {}, clock: manualClock() } as unknown as AppContext;
    const shared = {
      session: { active: writable(null) },
      visit: null,
      salon: null,
      chosen: null,
      lists: null,
    } as unknown as LiveShared;
    expect(() => createLiveModel(ctx, shared, {})).toThrow(/CatalogueService/);
  });
});
