// The TV's Home (S09, US-16; UI-14; 05 §4.5, §2.17, §5.4) in the real shell, frame, focus engine, kit and
// virtualiser: the first Home and its five tiles; the row "Continue" by date with the channel watched last;
// what the wall says; Down, Up and Back between the rows and the table's edge; the evening grid by keys, its
// 20 rows five at a time, what is asked and when; the plates when nobody says what is on; OK; the wheel; the
// slow library; French. happy-dom with UI-04's viewport stubs; what stands where is
// tv-home.browser.test.tsx's. Placeholders only.
import { itemKeyOf, type Programme } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import { HOME_SLOW_MS } from './home-model.ts';
import {
  ACCOUNT,
  LIBRARY_KEY,
  badgeIndex,
  episode,
  favourite,
  inProgress,
  lastChannel,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  untimed,
  type HomeHarness,
  type HomeOptions,
} from './test-support.tsx';

afterEach(stopHome);

const MINUTE = 60_000;
/** The device's own hour, whatever its zone. */
const EVENING = new Date(2026, 0, 5, 21, 14).getTime();
const FILM = inProgress('movie', '1', { positionSec: 600, durationSec: 3000, updatedAt: 9 });
const EPISODE = inProgress('episode', '5', {
  positionSec: 2280,
  durationSec: 3000,
  season: 2,
  episode: 4,
  seriesId: '40',
  updatedAt: 8,
});
const CHANNELS = [favourite('live', '7'), favourite('live', '8')];
const MOVIES = [favourite('movie', '2', { year: 2019 }), favourite('movie', '4')];
const SERIES = [favourite('series', '3')];
const programme = (title: string, from: number, minutes: number): Programme => ({
  channelId: 'guide',
  title,
  start: EVENING + from * MINUTE,
  end: EVENING + (from + minutes) * MINUTE,
});
const PROGRAMMES = {
  '7': [programme('The news', -14, 30), programme('The interview', 16, 45)],
  '8': [programme('The match', -34, 80)],
};
const ALL: HomeOptions = {
  at: EVENING,
  continueWatching: [FILM, EPISODE],
  live: CHANNELS,
  movie: MOVIES,
  series: SERIES,
  programmes: PROGRAMMES,
};
const START = 's/row.continue';
const key = (id: string) => itemKeyOf(LIBRARY_KEY, 'live', id);
const part = (id: string, of = 'now'): string => `s/evening.${key(id)}.${of}`;

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  sync(() => undefined);
};
/** The rows have rested, and their channels have answered. */
async function answer(s: HomeHarness): Promise<void> {
  sync(() => s.clock.advance(EPG_DELAY_MS));
  await flush();
}
const tableTop = (s: HomeHarness): string | null | undefined =>
  s.host.querySelector('[data-top]')?.getAttribute('data-top');
const asked = (s: HomeHarness): string[] =>
  s.catalogue.nowNext.mock.calls.flatMap(([items]) => items.map(({ id }) => id));

describe('a first-time household (05 §4.5 item 3)', () => {
  it('sees the greeting, what will wait there, and the five tiles, the first one focused', async () => {
    const s = await startHome({ at: EVENING });
    expect(s.wall()).toEqual(['Good evening', 'What you start watching will wait for you here']);
    expect(s.tiles()).toEqual(['Live TV', 'Movies', 'Series', 'Accounts', 'Settings']);
    expect(s.titles()).toEqual([]);
    expect(s.focused()).toBe('s/tile.live');
    expect(tableTop(s)).toBe('678');
    // One catalogue call, in the background: the live categories (US-16 AC1).
    expect(s.catalogue.categories).toHaveBeenCalledExactlyOnceWith('live', {
      priority: 'background',
    });
  });

  it('moves along the tiles, and OK opens the section', async () => {
    const s = await startHome();
    s.press('right');
    expect(s.focused()).toBe('s/tile.movies');
    s.press('ok');
    await vi.waitFor(() => expect(s.path()).toBe('/movies'));
  });

  it('Back goes to the first tile before it leaves (05 §5.2 row 10)', async () => {
    const s = await startHome();
    s.press('right');
    s.press('right');
    s.press('back');
    expect(s.focused()).toBe('s/tile.live');
    expect(s.path()).toBe('/home');
  });

  it('Up reaches the top line, whose focus leaves the wall as it is', async () => {
    const s = await startHome({ at: EVENING });
    s.press('up');
    expect(s.focused()).not.toMatch(/^s\//);
    expect(s.wall()[0]).toBe('Good evening');
  });

  it('in French, and with no library at all', async () => {
    const s = await startHome({ at: EVENING, locale: 'fr-FR', noLibrary: true });
    expect(s.wall()).toEqual(['Bonsoir', 'Ce que vous commencez vous attendra ici']);
    expect(s.focused()).toBe('s/tile.live');
  });

  it('a single favourite takes the tiles away', async () => {
    const s = await startHome();
    sync(() => s.library.movie.set(MOVIES));
    expect(s.tiles()).toEqual([]);
    expect(s.onTable()).toBe('movies');
    expect(tableTop(s)).toBe('376');
    await vi.waitFor(() => expect(s.focused()).toBe('s/row.movies'));
  });
});

describe('the row "Continue" (J1)', () => {
  const NEXT: HomeOptions = {
    ...ALL,
    records: [played(episode('41', 1, 2), 2990, 20)],
    seriesDetails: [seriesDetail('41')],
  };

  it('is one row by date: the next episode of last night’s series first, the channel second', async () => {
    const s = await startHome({ ...NEXT, lastChannel: lastChannel('9') });
    expect(s.cards('continue')).toEqual(['Series 41', 'Channel 9', 'Film 1', 'Episode 5']);
    expect(s.titles()).toEqual(['Continue', 'Tonight', 'Favourite films', 'Favourite series']);
    expect(s.focused()).toBe(START);
    expect(document.activeElement).toBe(s.card('Series 41'));
  });

  it('a card has no words on it; its name says them all', async () => {
    const s = await startHome(NEXT);
    expect(s.names('continue')).toEqual([
      'Series 41, Season 1, episode 3',
      'Film 1, 40 min left',
      'Episode 5, Season 2, episode 4, 12 min left',
    ]);
    expect(s.card('Film 1').querySelector('[style*="--at: 0.2;"]')).not.toBeNull();
    expect(s.card('Series 41').querySelector('[style*="--at"]')).toBeNull();
    sync(() => s.library.continueWatching.set([untimed(EPISODE)]));
    expect(s.names('continue')).toContain('Episode 5, Season 2, episode 4');
  });

  it('OK plays it: from where it stopped, or the next episode from its start', async () => {
    const s = await startHome(NEXT);
    s.press('ok');
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({
      accountId: ACCOUNT.id,
      itemKey: itemKeyOf(LIBRARY_KEY, 'episode', '41-1x3'),
      seriesId: '41',
    });
    expect(s.player.play.mock.lastCall?.[1].startAtSec).toBeUndefined();
    s.press('right');
    s.press('right');
    s.press('ok');
    expect(s.player.play.mock.lastCall?.[1]).toMatchObject({
      itemKey: EPISODE.itemKey,
      startAtSec: 2280,
    });
  });

  it('a next episode known late stands after the card the remote is on, which keeps the focus', async () => {
    const s = await startHome({ ...ALL, seriesDetails: [seriesDetail('41')] });
    s.press('right');
    const on = document.activeElement;
    sync(() => s.library.lastEpisodes.set([played(episode('41', 1, 2), 2990, 20)]));
    await flush();
    expect(s.cards('continue')).toEqual(['Film 1', 'Episode 5', 'Series 41']);
    expect(document.activeElement).toBe(on);
    expect(s.wall()[0]).toBe('Episode 5');
  });

  it('a film saved before clean titles shows a clean one, its year and its chips (US-29b)', async () => {
    const raw = 'FR - Film 1 (2021) [مترجم] 4K';
    const s = await startHome({
      continueWatching: [inProgress('movie', '1', { snapshot: { title: raw } })],
      movie: [favourite('movie', '1', { title: raw })],
    });
    expect(s.names('continue')).toEqual(['Film 1, 40 min left, French, Subtitled']);
    expect(s.names('movies')).toEqual(['Film 1 2021, French, Subtitled']);
    expect(s.wall()[1]).toMatch(/^2021, 50 min, ends at /);
  });
});

describe('the wall', () => {
  it('says the card the remote is on in the same press: its name, its facts, when it ends', async () => {
    const s = await startHome(ALL);
    expect(s.wall()).toEqual(['Film 1', '50 min, ends at 21:54']);
    s.press('right');
    expect(s.wall()).toEqual(['Episode 5', 'Season 2, episode 4, ends at 21:26']);
    // The hour moves on with the clock while nothing plays.
    sync(() => s.clock.advance(MINUTE));
    expect(s.wall()[1]).toBe('Season 2, episode 4, ends at 21:27');
  });

  it('in French', async () => {
    const s = await startHome({ ...ALL, locale: 'fr-FR' });
    s.press('right');
    expect(s.wall()).toEqual(['Episode 5', 'Saison 2, épisode 4, fin à 21:26']);
    expect(s.titles()).toEqual(['Continuer', 'Ce soir', 'Films favoris', 'Séries favorites']);
  });

  it('keeps the last card’s words while the remote is in the top line', async () => {
    const s = await startHome(ALL);
    s.press('right');
    s.press('up');
    expect(s.focused()).not.toMatch(/^s\//);
    expect(s.wall()[0]).toBe('Episode 5');
  });

  it('says a favourite film with its year, on one line', async () => {
    const s = await startHome(ALL);
    s.press('down');
    s.press('down');
    s.press('down');
    expect(s.wall()).toEqual(['Film 2', '2019']);
  });
});

describe('from row to row (05 §4.5, §5.4)', () => {
  it('one Down opens the evening on the first channel’s programme now; Up folds it down', async () => {
    const s = await startHome(ALL);
    expect(tableTop(s)).toBe('678');
    expect(s.onTable()).toBe('continue');
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe(part('7'));
    expect(tableTop(s)).toBe('376');
    expect(s.onTable()).toBe('evening');
    s.press('up');
    expect(tableTop(s)).toBe('678');
    // The card it left.
    expect(document.activeElement).toBe(s.card('Episode 5'));
  });

  it('past the last channel the films, then the series, one row on the table at a time', async () => {
    const s = await startHome(ALL);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i += 1) {
      s.press('down');
      seen.push(s.onTable());
    }
    expect(seen).toEqual(['evening', 'evening', 'movies', 'series']);
    expect(s.host.querySelectorAll('[data-row-id][data-on]')).toHaveLength(1);
    s.press('down');
    expect(s.focused()).toBe('s/row.series');
    s.press('up');
    expect(s.onTable()).toBe('movies');
  });

  it('Back goes to the first card, wherever the remote was', async () => {
    const s = await startHome(ALL);
    s.press('right');
    for (let i = 0; i < 3; i += 1) s.press('down');
    s.press('back');
    expect(s.onTable()).toBe('continue');
    expect(tableTop(s)).toBe('678');
    expect(document.activeElement).toBe(s.card('Film 1'));
  });

  it('the Android app: from the top line too, Back goes to the first card, and leaves from there (J5)', async () => {
    vi.stubEnv('SALON_ANDROID', '1');
    const exit = vi.fn(() => true);
    const s = await startHome({ ...ALL, exit });
    s.press('right');
    sync(() => s.engine.focus('header'));
    expect(s.focused()).toMatch(/^header\//);
    s.press('back');
    expect(s.focused()).toBe(START);
    expect(document.activeElement).toBe(s.card('Film 1'));
    expect(exit).not.toHaveBeenCalled();
    s.press('back');
    expect(exit).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });

  it('a click where Down goes opens the evening, for a cursor', async () => {
    const s = await startHome(ALL);
    const below = [...s.host.querySelectorAll('button')].find((b) => b.textContent === 'Tonight');
    sync(() => below?.click());
    expect(s.onTable()).toBe('evening');
  });

  it('the wheel goes down a row, and never out of Home', async () => {
    const s = await startHome(ALL);
    const wheel = (deltaY: number): void => {
      s.clock.advance(300);
      sync(
        () =>
          void s.host
            .querySelector('main')
            ?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY })),
      );
    };
    wheel(120);
    expect(s.onTable()).toBe('evening');
    wheel(-120);
    wheel(-120);
    expect(s.focused()).toBe(START);
  });

  it('a card asks for its picture only once its row has been on the table', async () => {
    const image = 'http://provider.example:8080/images/2.jpg';
    const s = await startHome({ ...ALL, movie: [favourite('movie', '2', { image })] });
    const asks = (): boolean =>
      s.card('Film 2').querySelector('img')?.getAttribute('src') === image;
    expect(asks()).toBe(false);
    for (let i = 0; i < 3; i += 1) s.press('down');
    await flush();
    sync(() => s.clock.advance(300));
    expect(asks()).toBe(true);
  });
});

describe('a row that is not on the table', () => {
  /** Rows out of sight with a key that Tab would go to, scrolling the page to it. */
  const reachable = (s: HomeHarness): (string | null)[] =>
    [...s.host.querySelectorAll('[data-row-id][aria-hidden="true"]')]
      .filter((row) =>
        [...row.querySelectorAll<HTMLElement>('button, a, input, [tabindex]')].some(
          (el) => el.tabIndex !== -1,
        ),
      )
      .map((row) => row.getAttribute('data-row-id'));
  const rows = (s: HomeHarness): (string | null)[] =>
    [...s.host.querySelectorAll('[data-row-id]')].map((row) => row.getAttribute('data-row-id'));

  it.each([
    { says: 'the evening’s grid', programmes: PROGRAMMES, second: 'evening' },
    { says: 'the plates', programmes: {}, second: 'channels' },
  ])('cannot take the browser’s focus, with $says', async ({ programmes, second }) => {
    const s = await startHome({ ...ALL, programmes });
    expect(reachable(s)).toEqual([]);
    s.press('down');
    await answer(s);
    await vi.waitFor(() => expect(rows(s)).toEqual(['continue', second, 'movies', 'series']));
    // Each row in turn on the table, down then up: every other one has been there and is out of sight.
    const seen = new Set<string | undefined>();
    for (const way of ['down', 'down', 'down', 'up', 'up', 'up', 'up'] as const) {
      s.press(way);
      seen.add(s.onTable());
      expect(s.host.querySelectorAll('[data-row-id][aria-hidden="true"] button')).not.toHaveLength(
        0,
      );
      expect(reachable(s)).toEqual([]);
    }
    expect(seen.size).toBe(4);
  });
});

describe('the evening grid (05 §2.17)', () => {
  it('asks for nothing before it is on the table, then for its rows and the last channel', async () => {
    const s = await startHome({ ...ALL, lastChannel: lastChannel('9') });
    await answer(s);
    expect(asked(s)).toEqual([]);
    s.press('down');
    await answer(s);
    expect(asked(s).sort()).toEqual(['7', '8', '9']);
  });

  it('the wall says the programme, its channel and its end; then the next one, then the channel', async () => {
    const s = await startHome(ALL);
    s.press('down');
    expect(s.wall()).toEqual(['Channel 7', 'Live TV']);
    await answer(s);
    // The programme came under the remote: the same control, the same focus.
    expect(s.focused()).toBe(part('7'));
    expect(s.wall()).toEqual(['The news', 'Channel 7, ends at 21:30']);
    s.press('right');
    expect(s.focused()).toBe(part('7', 'next'));
    expect(s.wall()).toEqual(['The interview', 'Channel 7, 21:30 – 22:15']);
    s.press('right');
    expect(s.focused()).toBe(part('7', 'next'));
    s.press('left');
    s.press('left');
    expect(s.focused()).toBe(part('7', 'plate'));
    expect(s.wall()).toEqual(['Channel 7', 'The news, ends at 21:30']);
    s.press('down');
    expect(s.focused()).toBe(part('8'));
    expect(s.wall()).toEqual(['The match', 'Channel 8, ends at 22:00']);
  });

  it('OK plays the channel, with the favourites to zap through', async () => {
    const s = await startHome(ALL);
    s.press('down');
    await answer(s);
    s.press('down');
    s.press('ok');
    const ctx = s.player.play.mock.lastCall?.[1];
    expect(ctx?.itemKey).toBe(key('8'));
    expect(ctx?.zapList).toMatchObject({ listId: 'favourites', index: 1 });
  });

  /** The sheet's rows, as they say. */
  const sheetRows = (): (string | null)[] =>
    [...document.querySelectorAll('[role="dialog"] button')].map((row) => row.textContent);

  it('OK on what comes next, or on the plate, opens the channel’s sheet; Back returns there', async () => {
    const s = await startHome(ALL);
    s.press('down');
    await answer(s);
    for (const [arrow, of] of [
      ['right', 'next'],
      ['left', 'now'],
      ['left', 'plate'],
    ] as const) {
      s.press(arrow);
      expect(s.focused()).toBe(part('7', of));
      if (of === 'now') continue;
      s.press('ok');
      expect(sheetRows()).toEqual(['Watch the channel now', 'Remove from Favourites']);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('The interview');
      expect(document.activeElement?.textContent).toBe('Watch the channel now');
      expect(s.player.play).not.toHaveBeenCalled();
      s.press('back');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(s.focused()).toBe(part('7', of));
    }
    s.press('ok');
    s.press('ok');
    const ctx = s.player.play.mock.lastCall?.[1];
    expect(ctx?.itemKey).toBe(key('7'));
    expect(ctx?.zapList).toMatchObject({ listId: 'favourites', index: 0 });
  });

  it('a channel taken out of the favourites in its sheet leaves; the remote stays in the evening', async () => {
    const s = await startHome(ALL);
    s.press('down');
    await answer(s);
    s.press('left');
    s.press('ok');
    s.press('down');
    s.press('ok');
    await flush();
    expect(s.host.querySelectorAll('[data-row]')).toHaveLength(1);
    expect(s.focused()).toContain(`s/evening.${key('8')}.`);
    expect(document.body.textContent).toContain('Channel removed from Favourites');
  });

  it('has 20 rows at most, five on the table: it asks for those, and goes by row', async () => {
    const live = Array.from({ length: 24 }, (_, i) => favourite('live', String(i + 1)));
    const programmes = Object.fromEntries(
      live.map((_, i) => [String(i + 1), [programme(`Show ${String(i + 1)}`, -10, 60)]]),
    );
    const s = await startHome({ at: EVENING, live, programmes });
    const there = (): number[] =>
      [...s.host.querySelectorAll('[data-row]')].flatMap((row, i) =>
        row.hasAttribute('data-off') ? [] : [i + 1],
      );
    expect(s.host.querySelectorAll('[data-row]')).toHaveLength(20);
    await answer(s);
    expect(asked(s)).toEqual(['1', '2', '3', '4', '5']);
    for (let i = 0; i < 5; i += 1) s.press('down');
    expect(s.focused()).toBe(part('6'));
    expect(there()).toEqual([2, 3, 4, 5, 6]);
    s.press('up');
    expect(there()).toEqual([2, 3, 4, 5, 6]);
    await answer(s);
    expect(asked(s)).toEqual(['1', '2', '3', '4', '5', '6']);
    s.press('back');
    expect(s.focused()).toBe(part('1'));
    expect(there()).toEqual([1, 2, 3, 4, 5]);
  });

  it('the minute moves the line and asks for nothing', async () => {
    const s = await startHome(ALL);
    s.press('down');
    await answer(s);
    const calls = s.catalogue.nowNext.mock.calls.length;
    sync(() => s.clock.advance(MINUTE));
    await flush();
    expect(s.catalogue.nowNext.mock.calls).toHaveLength(calls);
  });

  it('nobody says what is on: one row of plates, the remote on the same channel', async () => {
    const s = await startHome({ ...ALL, programmes: {} });
    s.press('down');
    s.press('down');
    await answer(s);
    await vi.waitFor(() =>
      expect(s.titles()).toEqual([
        'Continue',
        'Favourite channels',
        'Favourite films',
        'Favourite series',
      ]),
    );
    expect(s.onTable()).toBe('channels');
    expect(s.focused()).toBe('s/row.channels');
    expect(document.activeElement).toBe(s.card('Channel 8'));
    expect(s.wall()).toEqual(['Channel 8', 'Live TV']);
    s.press('ok');
    expect(s.player.play.mock.lastCall?.[1].itemKey).toBe(key('8'));
  });

  it('24 channels nobody says anything of: 20 plates, and the wall names the one the remote is on', async () => {
    const many = Array.from({ length: 24 }, (_, i) =>
      favourite('live', String(i + 1), {}, 100 - i),
    );
    const s = await startHome({ live: many, programmes: {} });
    await answer(s);
    await vi.waitFor(() => expect(s.onTable()).toBe('channels'));
    for (let i = 0; i < 30; i += 1) s.press('right');
    expect(s.wall()).toEqual(['Channel 20', 'Live TV']);
  });

  it('keeps its plates from one visit to the next', async () => {
    const s = await startHome(ALL);
    const plates = (): Element[] => [
      ...s.host.querySelectorAll('[data-row] [data-focus-id$=".plate"] > *'),
    ];
    expect(plates()).toEqual([]);
    s.press('down');
    await answer(s);
    const first = plates();
    expect(first).toHaveLength(CHANNELS.length);
    s.press('up');
    expect(plates()).toEqual(first);
    s.press('down');
    expect(plates().every((plate, i) => plate === first[i])).toBe(true);
  });

  it('is "On now" before 18:00', async () => {
    const s = await startHome({ ...ALL, at: EVENING - 6 * 60 * MINUTE });
    expect(s.titles()[1]).toBe('On now');
  });
});

describe('the channel watched last (h5a)', () => {
  const WITH: HomeOptions = {
    ...ALL,
    lastChannel: lastChannel('9'),
    programmes: { ...PROGRAMMES, '9': [programme('The match', -30, 60)] },
  };

  it('asks what it shows once the remote is on its card, and says it', async () => {
    const s = await startHome(WITH);
    await answer(s);
    expect(asked(s)).toEqual([]);
    s.press('right');
    expect(s.wall()).toEqual(['Channel 9', 'Live TV']);
    await answer(s);
    expect(asked(s)).toEqual(['9']);
    expect(s.wall()).toEqual(['The match', 'Channel 9, ends at 21:44']);
    expect(s.names('continue')[1]).toBe('Channel 9, The match, ends at 21:44');
    expect(s.card('Channel 9').querySelector('[style*="--at: 0.5;"]')).not.toBeNull();
    expect(s.card('Channel 9').textContent).toContain('ends at 21:44');
  });

  it('OK plays it', async () => {
    const s = await startHome(WITH);
    s.press('right');
    s.press('ok');
    expect(s.player.play.mock.lastCall?.[1].itemKey).toBe(key('9'));
  });
});

describe('the favourites', () => {
  it('a film opens its page; Back comes back to it', async () => {
    const s = await startHome(ALL);
    for (let i = 0; i < 3; i += 1) s.press('down');
    s.press('right');
    s.press('ok');
    await vi.waitFor(() => expect(s.heading()).toBe('Film page'));
    expect(s.path()).toBe('/movie/4');
    s.press('back');
    await vi.waitFor(() => expect(s.focused()).toBe('s/row.movies'));
    expect(s.onTable()).toBe('movies');
    expect(document.activeElement).toBe(s.card('Film 4'));
  });

  it('a film has its watched tick or its thread from the badge index (US-31)', async () => {
    const at = (id: string) => itemKeyOf(LIBRARY_KEY, 'movie', id);
    const s = await startHome({
      movie: MOVIES,
      badges: new Map([
        [at('2'), { fav: true, progress: 'watched' as const }],
        [at('4'), { fav: true, progress: 'inProgress' as const, pct: 0.3 }],
      ]),
    });
    expect(s.names('movies')).toEqual(['Film 2 2019, Watched', 'Film 4, In progress']);
    expect(s.card('Film 4').querySelector('[style*="--at: 0.3;"]')).not.toBeNull();
    sync(() =>
      s.library.badges.set(badgeIndex(new Map([[at('4'), { fav: true, progress: 'watched' }]]))),
    );
    expect(s.names('movies')).toEqual(['Film 2 2019', 'Film 4, Watched']);
  });

  it('follow the library: the last one removed takes its row, and the focus goes on', async () => {
    const s = await startHome({ movie: MOVIES, series: SERIES });
    expect(s.onTable()).toBe('movies');
    sync(() => s.library.movie.set([]));
    await flush();
    expect(s.onTable()).toBe('series');
    expect(s.focused()).toBe('s/row.series');
  });
});

describe('performance (04 §7.3)', () => {
  it('a key press along a row or between two reads no layout of theirs', async () => {
    const s = await startHome(ALL);
    s.dom.reset();
    s.press('right');
    s.press('down');
    s.press('down');
    s.press('up');
    // The wall's title alone fits itself to its place (wall.tsx), by its box and its lines.
    const its = ['clientHeight', 'scrollHeight', 'getBoundingClientRect', 'getComputedStyle'];
    expect([...s.dom.reads.keys()].filter((name) => !its.includes(name))).toEqual([]);
  });
});

describe('a slow library (05 §4.15.1)', () => {
  it('shows nothing at first, a skeleton row after 500 ms, then the rows with the focus', async () => {
    const s = await startHome({ ...ALL, loaded: false });
    const main = () => s.host.querySelector('main');
    expect(tableTop(s)).toBe('678');
    expect(main()?.querySelector('[aria-busy="true"]')).toBeNull();
    sync(() => s.clock.advance(HOME_SLOW_MS));
    expect(main()?.textContent).toContain('Loading your favourites…');
    sync(() => s.library.state.set({ ...s.library.state.get(), loaded: true }));
    expect(main()?.querySelector('[aria-busy="true"]')).toBeNull();
    expect(s.titles()[0]).toBe('Continue');
    await vi.waitFor(() => expect(s.focused()).toBe(START));
  });
});
