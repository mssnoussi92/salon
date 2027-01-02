// The channel list over the video without a view (US-21): what opens, the categories (once,
// visible only, Favourites first), a category loading alone (slow, Cancel, failure, Try again),
// a choice tuning one context with the list it was made in, the 10-s count, Back one panel at a
// time, the star's toasts, and now/next for the rows on screen while it is open (US-23b).
// Placeholders only: made-up IDs and names, provider.example.
import type { LibraryService } from '@salon/core/app';
import {
  appError,
  AppFailure,
  itemKeyOf,
  type ItemSummary,
  type Programme,
} from '@salon/core/domain';
import {
  writable,
  type ChannelBanner,
  type PlayContext,
  type ZapEntry,
  type WritableStore,
} from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { FAVOURITES_ID } from '../live/lists.ts';
import { EPG_DELAY_MS, EPG_KEEP_MS } from '../live/now-next.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  deferred,
  fakeCatalogue,
  fakeLanguages,
  fakeLibraryStore,
  favourite,
  programme,
  testLibrary,
  type FakeCatalogue,
  type FakeLanguages,
  type FakeLibraryStore,
} from '../live/test-support.tsx';
import {
  BACKUP,
  copy,
  fakeCopies,
  fakeLists,
  group,
  MONDAY,
  row,
  source,
  SPARE,
  type FakeLists,
} from '../live/grouped.test-support.ts';
import { createGroupedZapLists, zapEntriesWith } from '../live/zap-rows.ts';
import {
  createChannelGuide,
  GUIDE_IDLE_MS,
  GUIDE_SLOW_MS,
  type ChannelGuide,
  type GuideChannels,
  type GuideGrouped,
} from './guide-model.ts';
import { manualClock, type ManualClock } from './test-support.tsx';

/** Lets the catalogue's and the library's answers reach the model. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Category 100: channels 1–5; 101: 11–15; 102: 21–25. */
const listOf = (categoryId: string): ItemSummary[] =>
  channels(5, 1 + 10 * (Number(categoryId) - 100)).map((item) => ({
    ...item,
    categoryIds: [categoryId],
  }));

const keyOf = (item: ItemSummary) => itemKeyOf(ACCOUNT.libraryKey, 'live', item.id);

/** What Live TV hands the player for channel `index` of category `categoryId` (US-20). */
function handed(categoryId: string, index: number): PlayContext {
  const entries = listOf(categoryId).map((item) => ({ item, itemKey: keyOf(item) }));
  const entry = entries[index];
  if (entry === undefined) throw new Error('no such channel');
  return {
    accountId: ACCOUNT.id,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId: `category:${categoryId}`, entries, index },
  };
}

interface Setup {
  readonly guide: ChannelGuide;
  readonly catalogue: FakeCatalogue;
  readonly languages: FakeLanguages;
  readonly clock: ManualClock;
  readonly tune: Mock<(ctx: PlayContext) => void>;
  readonly toast: Mock<(toast: { readonly text: string }) => void>;
  readonly store: FakeLibraryStore;
  readonly library: LibraryService;
  readonly channel: WritableStore<ChannelBanner | null>;
}

const guides: ChannelGuide[] = [];
const libraries: LibraryService[] = [];
afterEach(() => {
  for (const guide of guides.splice(0)) guide.dispose();
  for (const library of libraries.splice(0)) library.dispose();
});

interface SetupOptions {
  readonly item?: PlayContext;
  readonly catalogue?: FakeCatalogue;
  readonly languages?: FakeLanguages;
  readonly store?: FakeLibraryStore;
  readonly grouped?: GuideGrouped;
}

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const catalogue = options.catalogue ?? fakeCatalogue();
  if (options.catalogue === undefined) {
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    catalogue.items.mockImplementation((_kind, id) => Promise.resolve(cached(listOf(id))));
  }
  const languages = options.languages ?? fakeLanguages();
  const clock = manualClock();
  const store = options.store ?? fakeLibraryStore();
  const library = testLibrary(store, writable(ACCOUNT), languages.service, clock);
  libraries.push(library);
  const tune = vi.fn<(ctx: PlayContext) => void>();
  const toast = vi.fn<(toast: { readonly text: string }) => void>();
  const item = options.item ?? handed('100', 1);
  const channel = writable<ChannelBanner | null>({ itemKey: item.itemKey, title: item.item.title });
  const ctx = {
    clock,
    services: { catalogue, languages: languages.service, library },
    overlays: { showToast: toast },
    i18n: { translator: writable({ t: (key: string) => key }) },
  } as unknown as AppContext;
  const guide = createChannelGuide({
    ctx,
    catalogue,
    item,
    channel,
    tune,
    ...(options.grouped === undefined ? {} : { grouped: options.grouped }),
  });
  guides.push(guide);
  await flush();
  return { guide, catalogue, languages, clock, tune, toast, store, library, channel };
}

const titles = (state: GuideChannels): string[] =>
  state.s === 'ready' ? state.list.entries.map((entry) => entry.item.title) : [];

const railIds = (guide: ChannelGuide): string[] => {
  const rail = guide.rail.get();
  return rail.s === 'ready' ? rail.shown.map((category) => category.id) : [];
};

describe('opening', () => {
  it('shows the list the channel came from, on it, and loads the categories once', async () => {
    const { guide, catalogue } = await setup();
    expect(guide.panel.get()).toBe('closed');
    expect(catalogue.categories).not.toHaveBeenCalled();
    guide.open();
    expect(guide.panel.get()).toBe('channels');
    expect(titles(guide.channels.get())).toEqual([
      'Channel 1',
      'Channel 2',
      'Channel 3',
      'Channel 4',
      'Channel 5',
    ]);
    expect(guide.playing.get()).toBe(keyOf(listOf('100')[1] as ItemSummary));
    await flush();
    expect(guide.category.get()?.id).toBe('100');
    guide.close();
    guide.open();
    expect(catalogue.categories).toHaveBeenCalledTimes(1);
    expect(catalogue.items).not.toHaveBeenCalled();
  });

  it('a channel opened without a list opens on the categories; Back closes them', async () => {
    const { accountId, item, itemKey } = handed('100', 0);
    const { guide } = await setup({ item: { accountId, item, itemKey } });
    guide.open();
    expect(guide.panel.get()).toBe('categories');
    expect(guide.channels.get()).toEqual({ s: 'none' });
    guide.back();
    expect(guide.panel.get()).toBe('closed');
  });

  it('opening again shows the playing channel’s list, not one looked at since (05 §5.5)', async () => {
    const { guide } = await setup();
    guide.open();
    await flush();
    guide.openCategories();
    guide.select('101');
    await flush();
    expect(titles(guide.channels.get())[0]).toBe('Channel 11');
    guide.close();
    guide.open();
    expect(titles(guide.channels.get())[0]).toBe('Channel 1');
  });
});

describe('the categories', () => {
  it('lists those the rule keeps, Favourites first while it has channels', async () => {
    const languages = fakeLanguages();
    languages.hide(['101']);
    const store = fakeLibraryStore([favourite(listOf('102')[0] as ItemSummary, 1)]);
    const { guide } = await setup({ languages, store });
    guide.open();
    await flush();
    expect(railIds(guide)).toEqual([FAVOURITES_ID, '100', '102']);
    expect(guide.rail.get()).toMatchObject({ total: 3 });
    // The rule changes: the rail follows.
    languages.hide([]);
    expect(railIds(guide)).toEqual([FAVOURITES_ID, '100', '101', '102']);
  });

  it('a category loads alone, with the user’s priority; its list replaces the one shown', async () => {
    const { guide, catalogue } = await setup();
    guide.open();
    await flush();
    guide.openCategories();
    expect(guide.panel.get()).toBe('categories');
    guide.select('102');
    expect(guide.panel.get()).toBe('channels');
    expect(guide.channels.get()).toMatchObject({ s: 'loading', categoryId: '102' });
    expect(catalogue.items).toHaveBeenCalledTimes(1);
    expect(catalogue.items).toHaveBeenCalledWith('live', '102', {
      priority: 'user',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    await flush();
    const state = guide.channels.get();
    expect(state.s === 'ready' && state.list.listId).toBe('category:102');
    expect(titles(state)[0]).toBe('Channel 21');
    expect(guide.category.get()?.id).toBe('102');
  });

  it('the playing channel’s category shows its list again, with no load', async () => {
    const { guide, catalogue } = await setup();
    guide.open();
    await flush();
    guide.openCategories();
    guide.select('100');
    expect(guide.channels.get()).toMatchObject({ s: 'ready' });
    expect(catalogue.items).not.toHaveBeenCalled();
  });

  it('Favourites shows the saved channels, with no load', async () => {
    const saved = listOf('102')[2] as ItemSummary;
    const store = fakeLibraryStore([favourite(saved, 1, { langTags: ['fr'] })]);
    const { guide, catalogue } = await setup({ store });
    guide.open();
    await flush();
    guide.openCategories();
    guide.select(FAVOURITES_ID);
    const state = guide.channels.get();
    expect(state.s === 'ready' && state.list.listId).toBe('favourites');
    expect(titles(state)).toEqual(['Channel 23']);
    expect(catalogue.items).not.toHaveBeenCalled();
  });

  it('slow after 8 s; Cancel stops it; Try again loads it again', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    const load = deferred<ReturnType<typeof cached<ItemSummary[]>>>();
    catalogue.items.mockReturnValueOnce(load.promise);
    const { guide, clock } = await setup({ catalogue });
    guide.open();
    await flush();
    guide.openCategories();
    guide.select('101');
    clock.advance(GUIDE_SLOW_MS - 1);
    expect(guide.channels.get()).toMatchObject({ s: 'loading', slow: false });
    clock.advance(1);
    expect(guide.channels.get()).toMatchObject({ s: 'loading', slow: true });
    guide.cancel();
    expect(guide.channels.get()).toEqual({ s: 'cancelled', categoryId: '101' });
    catalogue.items.mockResolvedValueOnce(cached(listOf('101')));
    guide.retry();
    await flush();
    expect(titles(guide.channels.get())[0]).toBe('Channel 11');
  });

  it('a failure says so; Try again loads the categories, or the category, again', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_DOWN', 'load-categories')),
    );
    catalogue.items.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_DOWN', 'load-category')),
    );
    const { guide } = await setup({ catalogue });
    guide.open();
    await flush();
    expect(guide.rail.get()).toMatchObject({ s: 'failed' });
    catalogue.categories.mockResolvedValueOnce(cached(categories(3)));
    guide.retry();
    await flush();
    expect(railIds(guide)).toEqual(['100', '101', '102']);
    guide.openCategories();
    guide.select('101');
    await flush();
    expect(guide.channels.get()).toMatchObject({ s: 'failed', categoryId: '101' });
    catalogue.items.mockResolvedValueOnce(cached(listOf('101')));
    guide.retry();
    await flush();
    expect(titles(guide.channels.get())[0]).toBe('Channel 11');
  });
});

describe('choosing', () => {
  it('tunes one context with its list’s own array and the category’s hint, and closes', async () => {
    const catalogue = fakeCatalogue();
    const tagged = categories(3, ['ar']);
    catalogue.categories.mockResolvedValue(cached(tagged));
    catalogue.items.mockImplementation((_kind, id) => Promise.resolve(cached(listOf(id))));
    const { guide, tune } = await setup({ catalogue });
    guide.open();
    await flush();
    guide.openCategories();
    guide.select('101');
    await flush();
    const state = guide.channels.get();
    if (state.s !== 'ready') throw new Error('not ready');
    const entry = state.list.entries[3];
    if (entry === undefined) throw new Error('no entry');
    guide.choose(entry);
    expect(guide.panel.get()).toBe('closed');
    expect(tune).toHaveBeenCalledTimes(1);
    const ctx = tune.mock.lastCall?.[0];
    expect(ctx).toMatchObject({
      accountId: ACCOUNT.id,
      item: { id: '14' },
      itemKey: entry.itemKey,
      langHint: ['ar'],
      zapList: { listId: 'category:101', index: 3 },
    });
    // The list's own array (ports `ZapEntry`: the controller walks it with no lookup).
    expect(ctx?.zapList?.entries).toBe(state.list.entries);
    // Opened again: the list the choice was made in.
    guide.open();
    expect(titles(guide.channels.get())[0]).toBe('Channel 11');
  });

  it('nothing happens while closed, or for a row of another list', async () => {
    const { guide, tune } = await setup();
    const state = guide.channels.get();
    if (state.s !== 'ready') throw new Error('not ready');
    const entry = state.list.entries[0];
    if (entry === undefined) throw new Error('no entry');
    guide.choose(entry);
    guide.open();
    guide.choose({ ...entry });
    expect(tune).not.toHaveBeenCalled();
    expect(guide.panel.get()).toBe('channels');
  });
});

describe('closing', () => {
  it('after 10 s without input, the count starting again at each input (US-21 AC4)', async () => {
    const { guide, clock } = await setup();
    guide.open();
    clock.advance(GUIDE_IDLE_MS - 1);
    expect(guide.panel.get()).toBe('channels');
    guide.input();
    clock.advance(GUIDE_IDLE_MS - 1);
    expect(guide.panel.get()).toBe('channels');
    clock.advance(1);
    expect(guide.panel.get()).toBe('closed');
    expect(clock.pending()).toBe(0);
  });

  it('Back closes the topmost panel only (05 §5.2 row 3)', async () => {
    const { guide } = await setup();
    guide.open();
    await flush();
    guide.openCategories();
    guide.back();
    expect(guide.panel.get()).toBe('channels');
    guide.back();
    expect(guide.panel.get()).toBe('closed');
  });

  it('a close stops a category loading', async () => {
    const { guide, catalogue } = await setup({ catalogue: fakeCatalogue() });
    guide.open();
    guide.close();
    const signal = catalogue.categories.mock.lastCall?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    guide.dispose();
    expect(signal?.aborted).toBe(true);
  });
});

describe('the star', () => {
  it('adds and removes a favourite, with a toast each time', async () => {
    const { guide, toast, store } = await setup();
    await flush();
    guide.open();
    const state = guide.channels.get();
    if (state.s !== 'ready') throw new Error('not ready');
    const entry = state.list.entries[2];
    if (entry === undefined) throw new Error('no entry');
    expect(guide.starred.get()(entry.itemKey)).toBe(false);
    guide.toggleFavourite(entry);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.added' });
    expect(store.stored.has(entry.itemKey)).toBe(true);
    expect(guide.starred.get()(entry.itemKey)).toBe(true);
    store.failWrites = true;
    guide.toggleFavourite(entry);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.unsaved' });
    expect(guide.starred.get()(entry.itemKey)).toBe(true);
  });
});

describe('now and next (US-23b)', () => {
  const MINUTE = 60_000;
  const asked = (catalogue: FakeCatalogue): string[] =>
    catalogue.nowNext.mock.calls.map(([list]) => list.map((item) => item.id).join(','));
  const signals = (catalogue: FakeCatalogue) =>
    catalogue.nowNext.mock.calls.map(([, o]) => o?.signal?.aborted);
  const news = (id: string): Programme[] => [programme(`epg-${id}`, `News ${id}`, 0, 30 * MINUTE)];
  const answering = (catalogue: FakeCatalogue): void => {
    catalogue.nowNext.mockImplementation(([item]) =>
      Promise.resolve(new Map([[item?.id ?? '', news(item?.id ?? '')]])),
    );
  };

  it('asks for the rows on screen while the list is open, once they stay 300 ms', async () => {
    const { guide, catalogue, clock } = await setup();
    answering(catalogue);
    guide.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    guide.open();
    guide.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS - 1);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    clock.advance(1);
    expect(asked(catalogue)).toEqual(['1', '2', '3']);
    await flush();
    // By each channel's ItemKey: two accounts' channels may share an ID.
    expect([...guide.programmes.get().keys()]).toEqual(
      listOf('100')
        .slice(0, 3)
        .map((item) => keyOf(item)),
    );
  });

  it('a row that leaves, another list or the list closing aborts its request', async () => {
    const { guide, catalogue, clock } = await setup();
    catalogue.nowNext.mockReturnValue(new Promise(() => undefined));
    guide.open();
    await flush();
    guide.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    guide.visible({ start: 1, end: 4 });
    expect(signals(catalogue)).toEqual([true, false, false]);
    // Another category: its list reports its own rows; until then nothing is asked.
    guide.openCategories();
    guide.select('101');
    expect(signals(catalogue)).toEqual([true, true, true]);
    await flush();
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(3);
    guide.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    expect(asked(catalogue).slice(3)).toEqual(['11', '12']);
    guide.close();
    expect(signals(catalogue).slice(3)).toEqual([true, true]);
    // The list gone from the screen (the categories in its place on touch): nothing more.
    guide.open();
    guide.visible(null);
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(5);
  });

  it('Favourites asks for every channel; another list only those with an EPG ID', async () => {
    const saved = listOf('102')[2] as ItemSummary;
    const store = fakeLibraryStore([favourite(saved, 1)]);
    // Channel 1 without an EPG ID: nothing to ask for.
    const plain: ItemSummary = { ...(listOf('100')[0] as ItemSummary) };
    delete (plain as { epgChannelId?: string }).epgChannelId;
    const entries = [plain, ...listOf('100').slice(1)].map((item) => ({
      item,
      itemKey: keyOf(item),
    }));
    const item: PlayContext = {
      ...handed('100', 1),
      zapList: { listId: 'category:100', entries, index: 1 },
    };
    const { guide, catalogue, clock } = await setup({ item, store });
    guide.open();
    guide.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    expect(asked(catalogue)).toEqual(['2', '3']);
    guide.openCategories();
    guide.select(FAVOURITES_ID);
    guide.visible({ start: 0, end: 1 });
    clock.advance(EPG_DELAY_MS);
    expect(asked(catalogue).slice(2)).toEqual(['23']);
  });

  it('the lines’ clock moves on at each minute while open; a 5-min-old row is asked again', async () => {
    const { guide, catalogue, clock } = await setup();
    answering(catalogue);
    /** Open for `ms`, an input every 5 s so the 10-s count never closes it. */
    const stayOpen = async (ms: number): Promise<void> => {
      for (let spent = 0; spent < ms; spent += 5_000) {
        guide.input();
        clock.advance(Math.min(5_000, ms - spent));
        await flush();
      }
    };
    clock.advance(55_000);
    guide.open();
    expect(guide.now.get()).toBe(55_000);
    guide.visible({ start: 0, end: 1 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    await stayOpen(5_000);
    expect(guide.now.get()).toBe(MINUTE);
    await stayOpen(EPG_KEEP_MS + MINUTE);
    expect(asked(catalogue)).toEqual(['1', '1']);
    guide.close();
    const at = guide.now.get();
    clock.advance(5 * MINUTE);
    expect(guide.now.get()).toBe(at);
    expect(clock.pending()).toBe(0);
  });
});

describe('across the accounts (US-67b; ADR-0020 §4.8)', () => {
  const NEWS = group('News', 1, [MONDAY, BACKUP]);
  const SPORTS = group('Sports', 2, [BACKUP, SPARE]);
  const ROWS = [row(source(1, MONDAY), source(1, BACKUP)), row(source(3, BACKUP))];
  const SPORTS_ROWS = [row(source(4, SPARE)), row(source(5, BACKUP), source(5, SPARE))];

  /** Grouped Live TV handed over row `index` of News; its lists answer at once. */
  async function grouped(
    index = 0,
    copies?: GuideGrouped['copies'],
  ): Promise<Setup & { readonly lists: FakeLists; readonly zap: GuideGrouped['zap'] }> {
    const lists = fakeLists();
    lists.rail.mockResolvedValue({ groups: [NEWS, SPORTS], notes: [] });
    lists.channels.mockResolvedValue({ rows: SPORTS_ROWS, notes: [] });
    lists.favourites.mockResolvedValue([row(source(7, SPARE, { epg: false }))]);
    const zap = createGroupedZapLists();
    const entries = zapEntriesWith(ROWS);
    zap.keep(entries, ROWS);
    const chosen = ROWS[index]?.sources[0];
    if (chosen === undefined) throw new Error('no such row');
    const item: PlayContext = {
      accountId: chosen.accountId,
      item: chosen.item,
      itemKey: chosen.itemKey,
      zapList: { listId: `group:${NEWS.key}`, entries, index },
    };
    const set = await setup({ item, grouped: { lists, zap, ...(copies && { copies }) } });
    return { ...set, lists, zap };
  }

  it('shows the entry’s rows in their order; the categories are grouped Live TV’s, Favourites first', async () => {
    const { guide, catalogue } = await grouped();
    guide.open();
    expect(titles(guide.channels.get())).toEqual(['Channel 1', 'Channel 3']);
    await flush();
    expect(railIds(guide)).toEqual([FAVOURITES_ID, NEWS.key, SPORTS.key]);
    expect(guide.category.get()?.name).toBe('News');
    expect(catalogue.categories).not.toHaveBeenCalled();
  });

  it('another entry’s rows, read across its accounts; a row of another account tunes from it', async () => {
    const { guide, lists, tune, catalogue, zap } = await grouped();
    guide.open();
    await flush();
    guide.select(SPORTS.key);
    await flush();
    expect(lists.channels).toHaveBeenLastCalledWith(SPORTS, expect.anything());
    expect(catalogue.items).not.toHaveBeenCalled();
    const state = guide.channels.get();
    if (state.s !== 'ready') throw new Error('not ready');
    const second = state.list.entries[1];
    if (second === undefined) throw new Error('no second row');
    guide.choose(second);
    expect(tune.mock.lastCall?.[0]).toMatchObject({
      accountId: BACKUP.id,
      itemKey: source(5, BACKUP).itemKey,
      zapList: { listId: `group:${SPORTS.key}`, index: 1 },
    });
    // Kept with its rows: a failure there finds its other sources at once (§4.9).
    expect(zap.rowsOf(state.list.entries)).toBe(SPORTS_ROWS);
  });

  it('Favourites across the accounts, from the libraries', async () => {
    const { guide } = await grouped();
    guide.open();
    await flush();
    guide.select(FAVOURITES_ID);
    expect(titles(guide.channels.get())).toEqual(['Channel 7']);
  });

  it('a favourite’s sheet finds it in another account and plays it there, and goes back (US-72)', async () => {
    const finder = fakeCopies();
    const { guide, tune } = await grouped(0, finder.load);
    guide.open();
    await flush();
    const shown = (): ZapEntry => {
      const state = guide.channels.get();
      const entry = state.s === 'ready' ? state.list.entries[0] : undefined;
      if (entry === undefined) throw new Error('no row');
      return entry;
    };
    const { signal } = new AbortController();
    // A category's row is looked for too, but in the accounts that it has (CORE-21c).
    guide.sheet.across?.more?.(shown(), signal);
    await flush();
    expect(finder.asked.map(({ exclude }) => exclude)).toEqual([[MONDAY.id, BACKUP.id]]);
    guide.select(FAVOURITES_ID);
    const favourite = shown();
    const found = guide.sheet.across?.more?.(favourite, signal);
    await flush();
    finder.answer(copy(7, BACKUP));
    const [elsewhere] = found?.get().sources ?? [];
    if (elsewhere === undefined) throw new Error('nothing found');
    guide.sheet.across?.playFrom(favourite, elsewhere);
    expect(tune.mock.lastCall?.[0]).toMatchObject({ accountId: BACKUP.id, zapList: { index: 0 } });
    guide.open();
    const [first] = guide.sheet.across?.sourcesOf(shown()) ?? [];
    if (first === undefined) throw new Error('the row lost its source');
    guide.sheet.across?.playFrom(shown(), first);
    expect(tune.mock.lastCall?.[0]).toMatchObject({ accountId: SPARE.id });
  });

  it('a row’s star is the row’s: one of its sources; OK sets the first source’s', async () => {
    const { guide, lists, toast } = await grouped();
    const first = ROWS[0];
    if (first === undefined) throw new Error('no row');
    lists.starred.set((each) => each.key === first.key);
    expect(guide.starred.get()(source(1, MONDAY).itemKey)).toBe(true);
    expect(guide.starred.get()(source(3, BACKUP).itemKey)).toBe(false);
    guide.open();
    const state = guide.channels.get();
    const entry = state.s === 'ready' ? state.list.entries[1] : undefined;
    if (entry === undefined) throw new Error('no second row');
    guide.toggleFavourite(entry);
    expect(lists.setFavourite).toHaveBeenLastCalledWith(ROWS[1], true);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.added' });
  });

  it('now/next of each row from its own account, never the catalogue of the channel handed (AC8)', async () => {
    const { guide, lists, catalogue, clock } = await grouped();
    guide.open();
    guide.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(lists.nowNext.mock.calls.map(([id, [item]]) => [id, item?.id])).toEqual([
      [MONDAY.id, '1001'],
      [BACKUP.id, '2003'],
    ]);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
  });

  it('a list that isn’t a grouped entry’s stays one account’s, whatever the lists', async () => {
    const lists = fakeLists();
    const { guide, catalogue } = await setup({
      grouped: { lists, zap: createGroupedZapLists() },
    });
    guide.open();
    await flush();
    expect(catalogue.categories).toHaveBeenCalledTimes(1);
    expect(lists.rail).not.toHaveBeenCalled();
  });
});
