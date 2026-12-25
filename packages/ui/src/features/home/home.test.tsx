// Home (S09, US-16; 05 §4.5, §5.4, §5.3 rule 4, §4.15) in the real shell, header, focus engine,
// kit and virtualiser: the first-run Home, the rows in order with the empty ones hidden, the
// cards' words, the focus map (first card, Down and Up between rows, Up to the tabs), OK on a card
// and on a tile, the mouse, the anchored scrolling (TV's track and header slide, the desktop's page
// scroll, the TV's page moved by the wheel), the slow library's skeleton, and French. happy-dom with
// UI-04's viewport stubs; placeholders only.
import { itemKeyOf } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HeaderModel } from '../../shell/header/header-model.ts';
import virtualStyles from '../../virtual/virtual.module.css';
import { HOME_SLOW_MS } from './home-model.ts';
import homeCss from './home.module.css?raw';
import styles from './home.module.css';
import {
  ACCOUNT,
  badgeIndex,
  favourite,
  inProgress,
  LIBRARY_KEY,
  startHome,
  stopHome,
  sync,
  untimed,
  type HomeHarness,
} from './test-support.tsx';

afterEach(stopHome);

const FILM = inProgress('movie', '1', { positionSec: 600, durationSec: 3000 });
const EPISODE = inProgress('episode', '5', {
  positionSec: 2280,
  durationSec: 3000,
  season: 2,
  episode: 4,
  seriesId: '40',
});
const CHANNELS = [favourite('live', '7'), favourite('live', '8')];
const MOVIES = [favourite('movie', '2', { year: 2019 })];
const SERIES = [favourite('series', '3')];
const ALL = { continueWatching: [FILM, EPISODE], live: CHANNELS, movie: MOVIES, series: SERIES };

/** The section boxes, top to bottom, at made-up offsets in the track (happy-dom lays out nothing). */
function layOut(s: HomeHarness, tops: readonly number[]): void {
  const sections = [...s.track().querySelectorAll('section')];
  sections.forEach((section, i) => {
    Object.defineProperty(section, 'offsetTop', { configurable: true, get: () => tops[i] ?? 0 });
  });
  s.dom.resize();
  s.dom.frames();
}

/** A card's words, its no-break spaces as spaces ("40 min" keeps its number with its unit). */
const words = (card: Element): string => (card.textContent ?? '').replace(/\s/g, ' ');

const collapsed = (s: HomeHarness): boolean =>
  (s.shell.context.header as HeaderModel).collapsed.get();

/** The declarations of the rule whose selector is exactly `selector` in `css`, one per entry. */
function declarations(css: string, selector: string): string[] {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) return [];
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return body
    .split(';')
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration !== '');
}

describe('a first-time household', () => {
  it('sees the browse tiles first, under "Start here", and what will appear', async () => {
    const s = await startHome();
    expect(s.heading()).toBe('Home');
    expect(s.titles()).toEqual(['Start here']);
    expect(s.tiles()).toEqual(['Live TV', 'Movies', 'Series', 'Settings']);
    expect(s.host.querySelector('main')?.textContent).toContain(
      'Favourites and anything you start watching will appear here.',
    );
    expect(s.focused()).toBe('s/tile.live');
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

  it('Up from the tiles reaches the tabs', async () => {
    const s = await startHome();
    s.press('up');
    expect(s.focused()).not.toMatch(/^s\//);
    expect(s.host.querySelector('header')?.contains(document.activeElement)).toBe(true);
  });

  it('in French', async () => {
    const s = await startHome({ locale: 'fr-FR' });
    expect(s.heading()).toBe('Accueil');
    expect(s.titles()).toEqual(['Pour commencer']);
    expect(s.host.querySelector('main')?.textContent).toContain(
      'Vos favoris et ce que vous commencez à regarder apparaîtront ici.',
    );
  });

  it('with no library at all: the same first-run Home', async () => {
    const s = await startHome({ noLibrary: true });
    expect(s.titles()).toEqual(['Start here']);
    expect(s.focused()).toBe('s/tile.live');
  });
});

describe('the rows', () => {
  it('in 05 §4.5 order, the tiles last under "Browse", with no sentence', async () => {
    const s = await startHome(ALL);
    expect(s.titles()).toEqual([
      'Continue watching',
      'Favourite channels',
      'Favourite films',
      'Favourite series',
      'Browse',
    ]);
    expect(s.cards('continue')).toEqual(['Film 1', 'Episode 5']);
    expect(s.cards('channels')).toEqual(['Channel 7', 'Channel 8']);
    expect(s.cards('movies')).toEqual(['Film 2']);
    expect(s.cards('series')).toEqual(['Series 3']);
    expect(s.host.querySelector('main')?.textContent).not.toContain('will appear here');
  });

  it('a favourite film shows its watched tick or progress bar from the badge index (US-31)', async () => {
    const movies = [favourite('movie', '2'), favourite('movie', '4'), favourite('movie', '6')];
    const s = await startHome({
      movie: movies,
      badges: new Map([
        [itemKeyOf(LIBRARY_KEY, 'movie', '2'), { fav: true, progress: 'watched' as const }],
        [
          itemKeyOf(LIBRARY_KEY, 'movie', '4'),
          { fav: true, progress: 'inProgress' as const, pct: 0.3 },
        ],
      ]),
    });
    const watched = s.card('Film 2');
    expect(watched.querySelector('[aria-label="Watched"]')).not.toBeNull();
    expect(watched.querySelector('[style*="--at"]')).toBeNull();
    const started = s.card('Film 4');
    expect(started.querySelector('[style*="--at: 0.3;"]')).not.toBeNull();
    expect(started.textContent).toContain('In progress');
    expect(s.card('Film 6').querySelector('[aria-label="Watched"], [style*="--at"]')).toBeNull();
    // A film watched to its end while Home is open: its tick at once.
    sync(() =>
      s.library.badges.set(
        badgeIndex(
          new Map([[itemKeyOf(LIBRARY_KEY, 'movie', '6'), { fav: true, progress: 'watched' }]]),
        ),
      ),
    );
    expect(s.card('Film 6').querySelector('[aria-label="Watched"]')).not.toBeNull();
    expect(s.card('Film 2').querySelector('[aria-label="Watched"]')).toBeNull();
  });

  it('hides the empty rows (05 §4.15.2)', async () => {
    const s = await startHome({ movie: MOVIES });
    expect(s.titles()).toEqual(['Favourite films', 'Browse']);
  });

  it('follows the library: a new favourite adds its row, the last one removed hides it', async () => {
    const s = await startHome({ movie: MOVIES });
    sync(() => s.library.series.set(SERIES));
    expect(s.titles()).toEqual(['Favourite films', 'Favourite series', 'Browse']);
    sync(() => s.library.movie.set([]));
    expect(s.titles()).toEqual(['Favourite series', 'Browse']);
  });

  it('words a card: what is left, the episode, the year', async () => {
    const s = await startHome(ALL);
    expect(words(s.card('Film 1'))).toContain('40 min left');
    expect(words(s.card('Episode 5'))).toContain('S02E04 · 12 min left');
    expect(words(s.card('Film 2'))).toContain('2019');
    // No known duration: the episode's place alone, and no bar.
    sync(() => s.library.continueWatching.set([FILM, untimed(EPISODE)]));
    expect(words(s.card('Episode 5'))).toContain('S02E04');
    expect(words(s.card('Episode 5'))).not.toContain('left');
    expect(s.card('Episode 5').querySelector('[style*="--at"]')).toBeNull();
    expect(s.card('Film 1').querySelector('[style*="--at"]')).not.toBeNull();
  });

  it('a film saved before clean titles shows a clean one, its year and its chips (US-29b)', async () => {
    const raw = 'FR - Film 1 (2021) [مترجم] 4K';
    const s = await startHome({
      continueWatching: [inProgress('movie', '1', { snapshot: { title: raw } })],
      movie: [favourite('movie', '1', { title: raw })],
    });
    expect(s.cards('continue')).toEqual(['Film 1']);
    expect(s.cards('movies')).toEqual(['Film 1']);
    const cards = [...s.host.querySelectorAll('main [aria-label^="Film 1"], main button')];
    expect(cards.some((card) => card.textContent?.includes('French, Subtitled'))).toBe(true);
    expect(cards.some((card) => words(card as HTMLElement).includes('2021'))).toBe(true);
    expect(s.host.textContent).not.toContain('4K');
  });

  it('in French', async () => {
    const s = await startHome({ ...ALL, locale: 'fr-FR' });
    expect(s.titles()).toEqual([
      'Reprendre la lecture',
      'Chaînes favorites',
      'Films favoris',
      'Séries favorites',
      'Parcourir',
    ]);
    expect(words(s.card('Film 1'))).toContain('Il reste 40 min');
    expect(words(s.card('Episode 5'))).toContain('S02E04 · il reste 12 min');
  });
});

describe('the focus map (05 §5.4)', () => {
  it('starts on the first card of the first row; Down and Up move between rows', async () => {
    const s = await startHome(ALL);
    expect(s.focused()).toBe('s/row.continue');
    expect(document.activeElement).toBe(s.card('Film 1'));
    s.press('down');
    expect(s.focused()).toBe('s/row.channels');
    expect(document.activeElement).toBe(s.card('Channel 7'));
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('s/row.series');
    s.press('down');
    expect(s.focused()).toBe('s/tile.live');
    s.press('up');
    expect(s.focused()).toBe('s/row.series');
  });

  it('a row is entered again on the card it left', async () => {
    const s = await startHome(ALL);
    s.press('right');
    expect(document.activeElement).toBe(s.card('Episode 5'));
    s.press('down');
    s.press('up');
    expect(document.activeElement).toBe(s.card('Episode 5'));
  });

  it('Up from the first row reaches the tabs', async () => {
    const s = await startHome(ALL);
    s.press('up');
    expect(s.host.querySelector('header')?.contains(document.activeElement)).toBe(true);
  });
});

describe('OK', () => {
  it('on Continue watching plays from where it stopped', async () => {
    const s = await startHome(ALL);
    s.press('right');
    s.press('ok');
    expect(s.player.play).toHaveBeenCalledTimes(1);
    expect(s.player.play.mock.calls[0]?.[1]).toMatchObject({
      accountId: ACCOUNT.id,
      itemKey: EPISODE.itemKey,
      startAtSec: 2280,
      seriesId: '40',
    });
  });

  it('on a favourite channel plays it, with the favourites to zap through', async () => {
    const s = await startHome(ALL);
    s.press('down');
    s.press('right');
    s.press('ok');
    const ctx = s.player.play.mock.calls[0]?.[1];
    expect(ctx?.itemKey).toBe(CHANNELS[1]?.itemKey);
    expect(ctx?.zapList).toMatchObject({ listId: 'favourites', index: 1 });
  });

  it('on a favourite film opens its page when it exists', async () => {
    const s = await startHome({ ...ALL, details: true });
    s.press('down');
    s.press('down');
    s.press('ok');
    await vi.waitFor(() => expect(s.heading()).toBe('Film page'));
    expect(s.path()).toBe('/movie/2');
  });
});

describe('the mouse and touch', () => {
  it('a click on a card plays it; a click on a tile opens its section', async () => {
    const s = await startHome({ ...ALL, mode: 'desktop' });
    sync(() => s.card('Film 1').click());
    expect(s.player.play.mock.calls[0]?.[1].itemKey).toBe(FILM.itemKey);
    const tile = [...s.host.querySelectorAll('button')].find((b) => b.textContent === 'Series');
    sync(() => tile?.click());
    await vi.waitFor(() => expect(s.path()).toBe('/series'));
  });

  it('touch: the same rows and tiles, a tap plays', async () => {
    const s = await startHome({ ...ALL, mode: 'touch', viewport: { inline: 412, block: 300 } });
    expect(s.titles()).toHaveLength(5);
    sync(() => s.card('Channel 8').click());
    expect(s.player.play.mock.calls[0]?.[1].itemKey).toBe(CHANNELS[1]?.itemKey);
  });

  // The owner's review (PR #72): with UI-04's `.native { overscroll-behavior: contain }` on the rails,
  // a vertical swipe or wheel that started on a card stopped at the rail, and Home, mostly rails,
  // looked stuck on the phone and the laptop. happy-dom has no cascade or scroll chaining: this
  // checks Home's rule (two classes, so it outranks `.native` in any sheet order) and that it
  // matches every rail Home renders.
  it.each(['touch', 'desktop'] as const)(
    '%s: a vertical swipe or wheel on a rail scrolls the page, a horizontal one the rail',
    async (mode) => {
      expect(declarations(homeCss, '.rail > .railViewport')).toEqual([
        'overscroll-behavior-block: auto',
        'overscroll-behavior-inline: contain',
      ]);
      const s = await startHome({ ...ALL, mode });
      const viewports = [...s.host.querySelectorAll(`.${String(virtualStyles.native)}`)];
      expect(viewports).toHaveLength(4);
      for (const viewport of viewports) {
        expect(viewport.classList.contains(String(styles.railViewport))).toBe(true);
        expect(viewport.parentElement?.classList.contains(String(styles.rail))).toBe(true);
      }
    },
  );
});

describe('anchored scrolling (05 §5.3 rule 4)', () => {
  it('TV: the focused row moves to the top and the header slides away below the first row', async () => {
    const s = await startHome(ALL);
    layOut(s, [0, 400, 800, 1200, 1600]);
    expect(collapsed(s)).toBe(false);
    s.press('down');
    // 400 px down, less the 2rem the slid header leaves above the safe area.
    expect(s.track().style.transform).toBe('translateY(-368px)');
    expect(collapsed(s)).toBe(true);
    s.press('down');
    expect(s.track().style.transform).toBe('translateY(-768px)');
    s.press('up');
    s.press('up');
    expect(s.track().style.transform).toBe('');
    expect(collapsed(s)).toBe(false);
  });

  it('TV: a key press reads no layout (04 §7.3)', async () => {
    const s = await startHome(ALL);
    layOut(s, [0, 400, 800, 1200, 1600]);
    s.press('down');
    s.dom.reset();
    s.press('down');
    s.press('right');
    s.press('up');
    expect(s.dom.total()).toBe(0);
  });

  it('TV, without an arrow: the wheel moves it by px to its end, until the next arrow', async () => {
    const s = await startHome(ALL);
    layOut(s, [24, 424, 824, 1224, 1624]);
    Object.defineProperty(s.track(), 'offsetHeight', { configurable: true, value: 2000 });
    const wheel = (deltaY: number): void =>
      sync(() => void s.track().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY })));
    const transform = (): string => s.track().style.transform;
    const focus = s.focused();
    // The header's slide, 176 px, is the first of them.
    wheel(100);
    expect(collapsed(s)).toBe(true);
    expect(transform()).toBe('');
    wheel(600);
    expect(transform()).toBe('translateY(-524px)');
    // The end: 54 px over the bottom of the 768 px window.
    wheel(5000);
    expect(transform()).toBe('translateY(-1110px)');
    // What loads meanwhile doesn't pull it back to the focus, which stayed where it was.
    s.dom.resize();
    s.dom.frames();
    expect(transform()).toBe('translateY(-1110px)');
    expect(s.focused()).toBe(focus);
    s.press('down');
    expect(transform()).toBe('translateY(-368px)');
    wheel(-5000);
    expect(transform()).toBe('');
    expect(collapsed(s)).toBe(false);
    // An arrow with nowhere to go shows the focus again all the same.
    wheel(5000);
    s.press('left');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(transform()).toBe('translateY(-368px)');
  });

  it('desktop: keys scroll the page to the focused row; the pointer moves nothing', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const s = await startHome({ ...ALL, mode: 'desktop' });
    layOut(s, [100, 500, 900, 1300, 1700]);
    scrollTo.mockClear();
    s.press('down');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 400, behavior: 'smooth' });
    s.press('up');
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' });
    expect(s.track().style.transform).toBe('');
    scrollTo.mockClear();
    sync(() => s.card('Channel 8').dispatchEvent(new MouseEvent('mousemove', { bubbles: true })));
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });
});

describe('a slow library (05 §4.15.1)', () => {
  it('shows nothing at first, a skeleton row after 500 ms, then the rows with the focus', async () => {
    const s = await startHome({ ...ALL, loaded: false });
    const main = () => s.host.querySelector('main');
    expect(s.titles()).toEqual([]);
    expect(main()?.querySelector('[aria-busy="true"]')).toBeNull();
    s.clock.advance(HOME_SLOW_MS);
    expect(main()?.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(main()?.textContent).toContain('Loading your favourites…');
    sync(() => s.library.state.set({ ...s.library.state.get(), loaded: true }));
    expect(main()?.querySelector('[aria-busy="true"]')).toBeNull();
    expect(s.titles()[0]).toBe('Continue watching');
    await vi.waitFor(() => expect(s.focused()).toBe('s/row.continue'));
  });
});
