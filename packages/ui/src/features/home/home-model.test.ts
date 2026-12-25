// Home's model (US-16; 05 §4.5, §4.15.1): the rows from the library and when they change, the
// skeleton after 500 ms of a slow read, the one background catalogue call, and what a card or a
// tile does (resume, the favourite channels' zap list, a detail page or its fallback). A manual
// Clock and stand-ins; placeholders only.
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import { createHomeModel, HOME_SLOW_MS, HOME_TILES } from './home-model.ts';
import {
  ACCOUNT,
  fakeCatalogue,
  fakeLibrary,
  fakeDetails,
  fakePlayer,
  favourite,
  inProgress,
  lastChannel,
  type LibraryContent,
} from './test-support.tsx';
import type { HomeAccount } from './types.ts';

function setUp(
  content: LibraryContent & {
    readonly noLibrary?: boolean;
    readonly account?: HomeAccount | null;
  } = {},
) {
  const clock = manualClock();
  const library = fakeLibrary(content);
  const catalogue = fakeCatalogue();
  const player = fakePlayer();
  const routes = ['/movie/', '/show/', '/series', '/live', '/movies', '/settings'];
  const navigate = vi.fn((path: string) => routes.some((route) => path.startsWith(route)));
  const navigation = { navigate };
  const ctx = {
    clock,
    navigation,
    services: {
      catalogue: catalogue.service,
      ...(content.noLibrary === true ? {} : { library: library.service }),
    },
  } as unknown as AppContext;
  const account = writable<HomeAccount | null>(
    content.account === undefined ? ACCOUNT : content.account,
  );
  const details = fakeDetails();
  const model = createHomeModel(ctx, { account, player, details });
  return { model, clock, library, catalogue, player, details, navigate, navigation, account };
}

describe('the rows', () => {
  it('draws the non-empty rows from the library, in order', () => {
    const cw = [inProgress('movie', '1')];
    const series = [favourite('series', '3')];
    const { model } = setUp({ continueWatching: cw, series });
    expect(model.rows.get().map((row) => row.id)).toEqual(['continue', 'series']);
    expect(model.tiles).toBe(HOME_TILES);
    expect(HOME_TILES).toEqual(['live', 'movies', 'series', 'settings']);
  });

  it('follows the library, and only when a row changes', () => {
    const { model, library } = setUp({ live: [favourite('live', '7')] });
    const seen = vi.fn();
    const stop = model.rows.subscribe(seen);
    seen.mockClear();
    // Another row's list changes: a new value.
    library.movie.set([favourite('movie', '2')]);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(model.rows.get().map((row) => row.id)).toEqual(['channels', 'movies']);
    // The same arrays again (a store that sets an equal state): nothing.
    library.movie.set(library.movie.get());
    expect(seen).toHaveBeenCalledTimes(1);
    // An emptied row goes.
    library.live.set([]);
    expect(model.rows.get().map((row) => row.id)).toEqual(['movies']);
    stop();
    model.dispose();
  });

  it('with no library (it failed to open): no rows, loaded, never the skeleton', () => {
    const { model, clock } = setUp({ noLibrary: true });
    expect(model.rows.get()).toEqual([]);
    expect(model.loaded.get()).toBe(true);
    clock.advance(HOME_SLOW_MS * 2);
    expect(model.slow.get()).toBe(false);
    expect(clock.pending()).toBe(0);
  });
});

describe('loading', () => {
  it('a quick read never shows the skeleton', () => {
    const { model, clock, library } = setUp({ loaded: false });
    expect(model.loaded.get()).toBe(false);
    clock.advance(HOME_SLOW_MS - 1);
    library.state.set({ ...library.state.get(), loaded: true });
    expect(model.loaded.get()).toBe(true);
    clock.advance(HOME_SLOW_MS);
    expect(model.slow.get()).toBe(false);
    expect(clock.pending()).toBe(0);
  });

  it('a slow read shows it after 500 ms, until the library is read', () => {
    const { model, clock, library } = setUp({ loaded: false });
    clock.advance(HOME_SLOW_MS);
    expect(model.slow.get()).toBe(true);
    library.state.set({ ...library.state.get(), loaded: true });
    expect(model.slow.get()).toBe(false);
  });

  it('dispose stops the timer', () => {
    const { model, clock } = setUp({ loaded: false });
    model.dispose();
    expect(clock.pending()).toBe(0);
  });
});

describe('the catalogue', () => {
  it('asks for the live categories only, in the background (US-16 AC1, AC4)', () => {
    const { catalogue } = setUp({ movie: [favourite('movie', '1')] });
    expect(catalogue.categories).toHaveBeenCalledExactlyOnceWith('live', {
      priority: 'background',
    });
  });

  it('a failed warm-up is ignored here: Live TV shows its own error', async () => {
    const failed = Promise.reject(new Error('offline'));
    const categories = vi.fn(() => failed);
    const ctx = {
      clock: manualClock(),
      navigation: { navigate: vi.fn() },
      services: { catalogue: { categories } },
    } as unknown as AppContext;
    const model = createHomeModel(ctx, {
      account: writable(ACCOUNT),
      player: fakePlayer(),
      details: fakeDetails(),
    });
    await expect(failed).rejects.toThrow('offline');
    expect(model.rows.get()).toEqual([]);
    model.dispose();
  });
});

describe('Continue watching', () => {
  it('OK plays from where it stopped, for the active account', () => {
    const film = inProgress('movie', '1', {
      positionSec: 754,
      snapshot: { title: 'Film 1', langTags: ['fr'] },
    });
    const { model, player, navigation } = setUp({ continueWatching: [film] });
    model.resume(film);
    expect(player.play).toHaveBeenCalledExactlyOnceWith(navigation, {
      accountId: ACCOUNT.id,
      item: { kind: 'movie', id: '1', name: 'Film 1', title: 'Film 1', categoryIds: [] },
      itemKey: film.itemKey,
      langHint: ['fr'],
      startAtSec: 754,
    });
  });

  it('a film saved before clean titles plays with a clean one, its raw name beside it (US-29b)', () => {
    const raw = 'FR - Film 1 [مترجم]';
    const film = inProgress('movie', '1', { snapshot: { title: raw, langTags: ['fr'] } });
    const { model, player } = setUp({ continueWatching: [film] });
    model.resume(film);
    // The player saves its item: from now on the record has both, and is never cleaned again.
    expect(player.play.mock.calls[0]?.[1].item).toMatchObject({ name: raw, title: 'Film 1' });
    // Its categories' tags alone: the marks are read from the name wherever it is drawn.
    expect(player.play.mock.calls[0]?.[1].langHint).toEqual(['fr']);
  });

  it('an episode carries its series', () => {
    const episode = inProgress('episode', '5', { seriesId: '40', season: 1, episode: 2 });
    const { model, player } = setUp({ continueWatching: [episode] });
    model.resume(episode);
    expect(player.play.mock.calls[0]?.[1]).toMatchObject({ seriesId: '40', startAtSec: 600 });
  });

  it("the series from the snapshot; no position when the library doesn't know one", () => {
    const episode = inProgress('episode', '6', {
      snapshot: { title: 'Episode 6', seriesId: '41' },
    });
    const { model, player } = setUp();
    model.resume(episode);
    const ctx = player.play.mock.calls[0]?.[1];
    expect(ctx?.seriesId).toBe('41');
    expect(ctx).not.toHaveProperty('startAtSec');
  });

  it('nothing plays with no active account or a damaged record', () => {
    const film = inProgress('movie', '1');
    const { model, player, account } = setUp({ continueWatching: [film] });
    model.resume({ ...film, itemKey: 'broken' as never });
    account.set(null);
    model.resume(film);
    expect(player.play).not.toHaveBeenCalled();
  });
});

describe('favourites', () => {
  it('a channel plays, with the favourite channels as its zap list', () => {
    const seven = favourite('live', '7');
    const eight = favourite('live', '8', { langTags: ['ar'] });
    const { model, player } = setUp({ live: [seven, eight] });
    model.open(eight);
    const ctx = player.play.mock.calls[0]?.[1];
    expect(ctx?.item).toMatchObject({ kind: 'live', id: '8' });
    expect(ctx?.langHint).toEqual(['ar']);
    expect(ctx?.zapList?.listId).toBe('favourites');
    expect(ctx?.zapList?.index).toBe(1);
    expect(ctx?.zapList?.entries.map((entry) => entry.item.id)).toEqual(['7', '8']);
    // The same list again: the same entries array (the controller keeps it).
    model.open(seven);
    expect(player.play.mock.calls[1]?.[1].zapList?.entries).toBe(ctx?.zapList?.entries);
    expect(player.play.mock.calls[1]?.[1].zapList?.index).toBe(0);
  });

  it('a channel no longer in the list plays alone', () => {
    const { model, player } = setUp({ live: [favourite('live', '7')] });
    model.open(favourite('live', '9'));
    expect(player.play.mock.calls[0]?.[1]).not.toHaveProperty('zapList');
  });

  it('a film or a series opens its detail page', () => {
    const { model, navigate, player } = setUp();
    model.open(favourite('movie', '2'));
    model.open(favourite('series', 'a b'));
    expect(navigate.mock.calls.map((call) => call[0])).toEqual(['/movie/2', '/show/a%20b']);
    expect(player.play).not.toHaveBeenCalled();
  });

  it('hands its item to the page, so the page has a title and a picture before its details', () => {
    const { model, details, navigation } = setUp();
    model.open(
      favourite('movie', '2', { image: 'http://provider.example:8080/2.jpg', year: 2019 }),
    );
    expect(details.movie.open).toHaveBeenCalledExactlyOnceWith(
      navigation,
      expect.objectContaining({
        kind: 'movie',
        id: '2',
        title: 'Film 2',
        year: 2019,
        image: 'http://provider.example:8080/2.jpg',
      }),
      undefined,
    );
  });

  it('a damaged record opens nothing', () => {
    const { model, navigate, player } = setUp();
    model.open({ ...favourite('movie', '2'), itemKey: 'broken' as never });
    expect(navigate).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });
});

describe('the channel watched last (J1)', () => {
  it('plays alone, or among the favourites when it is one', () => {
    const { model, player } = setUp({
      lastChannel: lastChannel('9'),
      live: [favourite('live', '7'), favourite('live', '8')],
    });
    const last = model.lastChannel.get();
    if (last === null) throw new Error('no last channel');
    model.watch(last);
    expect(player.play.mock.lastCall?.[1].item).toMatchObject({ kind: 'live', id: '9' });
    expect(player.play.mock.lastCall?.[1]).not.toHaveProperty('zapList');
    model.watch(lastChannel('8'));
    expect(player.play.mock.lastCall?.[1].zapList).toMatchObject({ index: 1 });
    expect(player.play.mock.lastCall?.[1].zapList?.entries).toHaveLength(2);
  });

  it('none without one', () => {
    expect(setUp().model.lastChannel.get()).toBeNull();
  });
});

describe('the tiles', () => {
  it('open their section, as the tab does', () => {
    const { model, navigate } = setUp();
    for (const section of HOME_TILES) model.openSection(section);
    expect(navigate.mock.calls.map((call) => call[0])).toEqual([
      '/live',
      '/movies',
      '/series',
      '/settings',
    ]);
  });
});
