// Favourite channels in Live TV's model (US-25), over the real LibraryService (CORE-11b) and a
// store in memory: Favourites first in the rail only when it has channels, once the host's
// library is read; its rows from the saved details, in the order added, with no category request;
// the star's record (the category's tags and adult flag, never a URL); a removed star keeping its
// row until the category is left; a failed save; now/next for the favourites on screen; and play
// from Favourites with the favourites as the zap list. Placeholders only.
import type { LibraryService } from '@salon/core/app';
import { itemKeyOf, type Category, type ItemSummary } from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AppContext, Overlays, RouteParams } from '../../shell/types.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import type { PlayerLauncher } from '../player/types.ts';
import { FAVOURITES_ID } from './lists.ts';
import { createLiveModel, type LiveModel } from './live-model.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import {
  ACCOUNT,
  cached,
  categories,
  channels,
  fakeCatalogue,
  fakeLanguages,
  fakeLibraryStore,
  favourite,
  testLibrary,
  type FakeCatalogue,
  type FakeLanguages,
  type FakeLibraryStore,
} from './test-support.tsx';
import type { LiveAccount, LiveShared } from './types.ts';

/** Lets the catalogue's and the library's answers reach the model. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Setup {
  readonly model: LiveModel;
  readonly catalogue: FakeCatalogue;
  readonly languages: FakeLanguages;
  readonly library: LibraryService;
  readonly store: FakeLibraryStore;
  readonly clock: ManualClock;
  readonly shared: LiveShared;
  readonly play: Mock<PlayerLauncher['play']>;
  readonly toast: Mock<Overlays['showToast']>;
  readonly active: WritableStore<LiveAccount | null>;
}

const models: LiveModel[] = [];
const libraries: LibraryService[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
  for (const library of libraries.splice(0)) library.dispose();
});

interface SetupOptions {
  readonly store?: FakeLibraryStore;
  readonly categories?: readonly Category[];
  readonly shared?: LiveShared;
  readonly saved?: unknown;
  readonly params?: RouteParams;
  readonly languages?: FakeLanguages;
}

/** The channels of category 100: "Channel 1" to "Channel 5". */
const LIST = channels(5);
const channel = (n: number): ItemSummary => {
  const found = LIST[n - 1];
  if (found === undefined) throw new Error(`no channel ${String(n)}`);
  return found;
};

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...(options.categories ?? categories(3))]));
  catalogue.items.mockResolvedValue(cached([...LIST]));
  const languages = options.languages ?? fakeLanguages();
  const clock = manualClock();
  const play = vi.fn<PlayerLauncher['play']>(() => true);
  const toast = vi.fn<Overlays['showToast']>(() => () => undefined);
  const active = writable<LiveAccount | null>(ACCOUNT);
  const shared: LiveShared = options.shared ?? {
    session: { active },
    player: { play, lastChannel: () => null },
    visit: null,
    salon: null,
    chosen: null,
    lists: null,
  };
  const store = options.store ?? fakeLibraryStore();
  const library = testLibrary(store, shared.session.active, languages.service, clock);
  libraries.push(library);
  const ctx = {
    clock,
    services: { catalogue, languages: languages.service, library },
    navigation: { navigate: () => true, back: () => true },
    overlays: { showToast: toast },
    i18n: { translator: writable({ t: (key: string) => key }) },
  } as unknown as AppContext;
  const model = createLiveModel(ctx, shared, options.params ?? {});
  if (options.saved !== undefined) model.restore?.(options.saved);
  models.push(model);
  await flush();
  await flush();
  return { model, catalogue, languages, library, store, clock, shared, play, toast, active };
}

const railIds = (model: LiveModel): string[] => {
  const rail = model.rail.get();
  return rail.s === 'ready' ? rail.shown.map((category) => category.id) : [];
};
const titles = (model: LiveModel): string[] => model.channels.get().map((c) => c.title);

describe('Favourites in the rail (US-19 AC5, 05 §4.6, §4.15.2)', () => {
  it('first when it has channels; Live opens on it, from the saved details, with no category request', async () => {
    const store = fakeLibraryStore([favourite(channel(4), 20), favourite(channel(2), 10)]);
    const { model, catalogue } = await setup({ store });
    expect(railIds(model)).toEqual([FAVOURITES_ID, '100', '101', '102']);
    expect(model.selected.get()?.id).toBe(FAVOURITES_ID);
    // In the order they were added (US-25 AC2), from the saved details (AC3).
    expect(titles(model)).toEqual(['Channel 2', 'Channel 4']);
    expect(model.channels.get()[0]).toMatchObject({ kind: 'live', id: '2', num: 2 });
    expect(catalogue.items).not.toHaveBeenCalled();
    expect(model.listId.get()).toBe('channels-%3Afavourites');
  });

  it('absent with no favourite; the first star puts it first, and the selection stays', async () => {
    const { model, catalogue } = await setup();
    expect(railIds(model)).toEqual(['100', '101', '102']);
    expect(model.selected.get()?.id).toBe('100');
    model.toggleFavourite(channel(3));
    await flush();
    expect(railIds(model)).toEqual([FAVOURITES_ID, '100', '101', '102']);
    expect(model.selected.get()?.id).toBe('100');
    expect(catalogue.items).toHaveBeenCalledOnce();
    model.select(FAVOURITES_ID);
    expect(titles(model)).toEqual(['Channel 3']);
  });

  it('waits for the host’s library the first time, so Live opens on Favourites', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1)], { hold: true });
    const { model, catalogue } = await setup({ store });
    expect(model.rail.get()).toEqual({ s: 'loading' });
    expect(catalogue.items).not.toHaveBeenCalled();
    store.release();
    await flush();
    expect(railIds(model)[0]).toBe(FAVOURITES_ID);
    expect(model.selected.get()?.id).toBe(FAVOURITES_ID);
    expect(catalogue.items).not.toHaveBeenCalled();
  });

  it('a favourite the rule hides is left out; none left, no Favourites', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1, { categoryIds: ['101'] })]);
    const languages = fakeLanguages();
    const { model } = await setup({ store, languages });
    model.select('100');
    expect(railIds(model)[0]).toBe(FAVOURITES_ID);
    languages.hide(['101']);
    expect(railIds(model)).toEqual(['100', '102']);
  });

  it('Back and the next visit open on Favourites, on the channel last focused', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1), favourite(channel(2), 2)]);
    const first = await setup({ store });
    first.model.select('101');
    await flush();
    first.model.select(FAVOURITES_ID);
    first.model.remember(first.model.channels.get()[1] ?? null);
    const saved = first.model.snapshot?.();
    const back = await setup({ store, saved, params: { catId: '102' } });
    expect(back.model.selected.get()?.id).toBe(FAVOURITES_ID);
    expect(back.model.entryIndex()).toBe(1);
    first.model.dispose();
    expect(first.shared.visit).toMatchObject({ categoryId: FAVOURITES_ID, channelId: '2' });
    const next = await setup({ store, shared: first.shared });
    expect(next.model.selected.get()?.id).toBe(FAVOURITES_ID);
    expect(next.model.entryIndex()).toBe(1);
  });
});

describe('the star (US-25 AC1)', () => {
  it('stores the channel with its category’s tags and adult flag, never a stream URL', async () => {
    const adult: Category = {
      kind: 'live',
      id: '200',
      name: 'Night',
      order: 9,
      adult: true,
      langTags: ['fr'],
    };
    const { model, store, library, toast } = await setup({
      categories: [...categories(2), adult],
    });
    model.select('200');
    await flush();
    const star = model.starred.get();
    expect(star(channel(2))).toBe(false);
    model.toggleFavourite(channel(2));
    await flush();
    expect(model.starred.get()(channel(2))).toBe(true);
    const key = itemKeyOf(ACCOUNT.libraryKey, 'live', '2');
    expect(library.isFavourite(key)).toBe(true);
    // Exactly the frozen snapshot's facts: no stream URL, no credential (US-08 AC5).
    expect(store.stored.get(key)).toEqual({
      itemKey: key,
      libraryKey: ACCOUNT.libraryKey,
      kind: 'live',
      snapshot: { title: 'Channel 2', num: 2, categoryIds: ['100'], langTags: ['fr'], adult: true },
      addedAt: expect.any(Number) as number,
      updatedAt: expect.any(Number) as number,
    });
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.added' });
    model.toggleFavourite(channel(2));
    await flush();
    expect(library.isFavourite(key)).toBe(false);
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.removed' });
  });

  it('a save that fails puts the star back and says so', async () => {
    const { model, store, toast } = await setup();
    store.failWrites = true;
    model.toggleFavourite(channel(1));
    await flush();
    expect(model.starred.get()(channel(1))).toBe(false);
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.unsaved' });
    expect(railIds(model)).toEqual(['100', '101', '102']);
  });

  it('inside Favourites, a removed star keeps its row (☆) until the category is left', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1), favourite(channel(2), 2)]);
    const { model } = await setup({ store });
    const [one] = model.channels.get();
    if (one === undefined) throw new Error('no row');
    model.toggleFavourite(one);
    await flush();
    expect(titles(model)).toEqual(['Channel 1', 'Channel 2']);
    expect(model.starred.get()(one)).toBe(false);
    // The same key undoes it, in place.
    model.toggleFavourite(one);
    await flush();
    expect(titles(model)).toEqual(['Channel 1', 'Channel 2']);
    expect(model.starred.get()(one)).toBe(true);
    // Both removed: Favourites stays while selected, then leaves the rail.
    for (const row of model.channels.get()) model.toggleFavourite(row);
    await flush();
    expect(titles(model)).toEqual(['Channel 1', 'Channel 2']);
    expect(railIds(model)[0]).toBe(FAVOURITES_ID);
    model.select('101');
    expect(railIds(model)).toEqual(['100', '101', '102']);
  });

  it('a favourite added meanwhile joins the end of Favourites', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1)]);
    const { model, library } = await setup({ store });
    await library.toggleFavourite({
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', '5'),
      libraryKey: ACCOUNT.libraryKey,
      kind: 'live',
      snapshot: { title: 'Channel 5', num: 5, categoryIds: ['100'] },
    });
    expect(titles(model)).toEqual(['Channel 1', 'Channel 5']);
  });

  it('no library: no star, no Favourites', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached([...LIST]));
    const ctx = {
      clock: manualClock(),
      services: { catalogue },
      navigation: { navigate: () => true, back: () => true },
    } as unknown as AppContext;
    const active = writable<LiveAccount | null>(ACCOUNT);
    const model = createLiveModel(
      ctx,
      {
        session: { active },
        player: { play: vi.fn(), lastChannel: () => null },
        visit: null,
        salon: null,
        chosen: null,
        lists: null,
      },
      {},
    );
    models.push(model);
    await flush();
    expect(model.stars).toBe(false);
    expect(railIds(model)).toEqual(['100', '101']);
    model.toggleFavourite(channel(1));
    expect(model.starred.get()(channel(1))).toBe(false);
  });
});

describe('watching from Favourites', () => {
  it('plays with the favourites as the zap list (US-25 AC2), each with its own hint', async () => {
    const store = fakeLibraryStore([
      favourite(channel(3), 1, { langTags: ['ar'] }),
      favourite(channel(1), 2),
    ]);
    const { model, play } = await setup({ store });
    const [, second] = model.channels.get();
    if (second === undefined) throw new Error('no row');
    model.play(second);
    const ctx = play.mock.lastCall?.[1];
    expect(ctx).toMatchObject({
      accountId: ACCOUNT.id,
      item: { id: '1' },
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'live', '1'),
      zapList: { listId: 'favourites', index: 1 },
    });
    expect(ctx).not.toHaveProperty('langHint');
    expect(ctx?.zapList?.entries.map((entry) => entry.item.id)).toEqual(['3', '1']);
    expect(ctx?.zapList?.entries[0]?.langHint).toEqual(['ar']);
    model.play(model.channels.get()[0] ?? channel(1));
    expect(play.mock.lastCall?.[1]).toMatchObject({ langHint: ['ar'], zapList: { index: 0 } });
  });

  it('asks now/next for every favourite on screen: the saved details hold no EPG ID', async () => {
    const store = fakeLibraryStore([favourite(channel(1), 1), favourite(channel(2), 2)]);
    const { model, catalogue, clock } = await setup({ store });
    model.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext.mock.calls.map(([asked]) => asked[0]?.id)).toEqual(['1', '2']);
  });
});
