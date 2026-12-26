// Favourites in the Movies and Series rails (US-39 AC2; 05 §4.7, §4.15.2) in the real shell,
// header, focus engine and virtualiser, over the real LibraryService (CORE-11b) and a store in
// memory: first in the rail while it has items, opened first, from the saved details with no
// catalogue request, in the order added; the rail waiting for the host's library; the visibility
// rule; a favourite opening its page; an emptied Favourites and its words; Series; the phone's
// sheet; French. Placeholders only.
import type { Category, ItemSummary } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { FAVOURITES_ID } from '../live/lists.ts';
import { liveEn } from '../live/messages.en.ts';
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  fakeLanguages,
  favouriteOf,
  film,
  films,
  settle,
  show,
  startBrowse,
  stopBrowses,
  sync,
  testLibrary,
  type Browse,
  type FakeCatalogue,
} from './test-support.tsx';
import type { ItemOpener } from './types.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  vi.unstubAllGlobals();
  dom.restore();
});

/** A catalogue that answers at once with these categories and, for any category, these items. */
function lists(
  cats: readonly Category[] = categories(3),
  list: readonly ItemSummary[] = films(4),
): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached([...cats]));
  catalogue.items.mockResolvedValue(cached([...list]));
  return catalogue;
}

const titles = (b: Browse): string[] =>
  b.posters().map((poster) => poster.querySelector('[dir="auto"]')?.textContent ?? '');
const names = (b: Browse): string[] => b.rows().map((row) => row.textContent ?? '');
const heading = (b: Browse): string => b.heading();

/** Two favourite films: Film 7 added first, then Film 3 (with a poster and a year). */
const TWO = [
  favouriteOf(film('7'), 10),
  favouriteOf(film('3', { year: 2019, image: 'http://images.example/poster/3.jpg' }), 20),
];

describe('Favourites first in the rail (05 §4.7)', () => {
  it('heads the rail and opens first, from the saved details, in the order added, with no request', async () => {
    const catalogue = lists();
    const library = testLibrary({ favourites: TWO });
    const b = await startBrowse({ catalogue, library: library.service });
    expect(names(b)).toEqual(['Favourites', 'Category 1', 'Category 2', 'Category 3']);
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(b.rows()[0]?.querySelector('use')?.getAttribute('href')).toContain('#star-filled');
    expect(titles(b)).toEqual(['Film 7', 'Film 3']);
    expect(heading(b)).toBe('Favourites · 2 films');
    expect(catalogue.items).not.toHaveBeenCalled();
    // The first visit's focus: its first film (05 §4.7); Left, the categories, on Favourites.
    expect(b.focused()).toContain('grid-');
    expect(b.index()).toBe(0);
    b.press('left');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
    // Down then OK: the provider's first category, loaded as before.
    b.press('down');
    b.press('ok');
    await settle();
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('movie', '100', expect.anything());
    expect(heading(b)).toBe('Category 1 · 4 films');
  });

  it('is absent with no favourite film; another kind’s favourites don’t count', async () => {
    const library = testLibrary({ favourites: [favouriteOf(show('5'), 1)] });
    const b = await startBrowse({ catalogue: lists(), library: library.service });
    expect(names(b)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(heading(b)).toBe('Category 1 · 4 films');
  });

  it('waits for the host’s library, so the rail doesn’t shift under the focus', async () => {
    const library = testLibrary({ favourites: TWO, hold: true });
    const catalogue = lists();
    const b = await startBrowse({ catalogue, library: library.service });
    expect(names(b).some((name) => name.startsWith('Category'))).toBe(false);
    expect(catalogue.items).not.toHaveBeenCalled();
    await library.release();
    expect(names(b)[0]).toBe('Favourites');
    expect(titles(b)).toEqual(['Film 7', 'Film 3']);
    expect(catalogue.items).not.toHaveBeenCalled();
  });

  it('leaves out a favourite the household’s choices hide; none left, no Favourites', async () => {
    const languages = fakeLanguages();
    const hiddenOne = favouriteOf(film('8', { categoryIds: ['101'] }), 5);
    const library = testLibrary({ favourites: [hiddenOne, ...TWO], languages });
    const b = await startBrowse({ catalogue: lists(), library: library.service, languages });
    expect(titles(b)).toEqual(['Film 8', 'Film 7', 'Film 3']);
    languages.hidden.add('100');
    languages.changed();
    await settle();
    expect(titles(b)).toEqual(['Film 8']);
    languages.hidden.add('101');
    languages.changed();
    await settle();
    // Still selected, so it stays with its words (05 §4.15.2); a new visit has none.
    expect(names(b)[0]).toBe('Favourites');
    expect(b.text()).toContain(browseEn['browse.movie.favourites.empty']);
  });

  it('OK on a favourite opens its page with what the library saved', async () => {
    const open = vi.fn<ItemOpener['open']>(() => true);
    const library = testLibrary({ favourites: TWO });
    const b = await startBrowse({
      uiMode: 'tv',
      catalogue: lists(),
      library: library.service,
      details: { open },
    });
    b.press('right');
    expect(b.focused()).toBe(`grid-${encodeURIComponent(FAVOURITES_ID)}-provider`);
    b.press('right');
    b.press('ok');
    b.press('ok', 'up');
    await settle();
    expect(open).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        kind: 'movie',
        id: '3',
        title: 'Film 3',
        year: 2019,
        image: 'http://images.example/poster/3.jpg',
      }),
      // Favourites mix categories: the film's own is its list in the player (US-70 AC2).
      undefined,
      undefined,
    );
  });

  it('one saved before clean titles is drawn and opened with a clean one (US-29b)', async () => {
    const open = vi.fn<ItemOpener['open']>(() => true);
    const raw = 'FR - Film 5 (2021) [مترجم] 4K';
    const library = testLibrary({
      favourites: [favouriteOf(film('5', { name: raw, title: raw }), 10)],
    });
    const b = await startBrowse({
      uiMode: 'desktop',
      catalogue: lists(),
      library: library.service,
      details: { open },
    });
    expect(titles(b)).toEqual(['Film 5']);
    expect(b.posters()[0]?.textContent).toContain('2021');
    // Its name's marks are its chips.
    expect(b.posters()[0]?.textContent).toContain('French, Subtitled');
    sync(() => b.posters()[0]?.click());
    await settle();
    // Its page gets both, so ☆ saves both: the title clean, the raw name beside it.
    expect(open.mock.calls[0]?.[1]).toMatchObject({ name: raw, title: 'Film 5', year: 2021 });
    // Nothing was written for it.
    expect(library.stored.size).toBe(0);
  });

  it('follows the library: the last one removed shows "No favourite films yet", then leaves with the selection', async () => {
    const library = testLibrary({ favourites: [TWO[0]!] });
    const b = await startBrowse({ catalogue: lists(), library: library.service });
    expect(titles(b)).toEqual(['Film 7']);
    await library.service.setFavourite(TWO[0]!, false);
    await settle();
    expect(names(b)[0]).toBe('Favourites');
    expect(b.posters()).toHaveLength(0);
    expect(b.text()).toContain(browseEn['browse.movie.favourites.empty']);
    // Down, and the 350 ms selection on focus: Favourites leaves the rail, the focus stays on
    // that category, now the rail's first row, and doesn't go into its grid.
    b.press('down');
    b.clock.advance(350);
    await settle();
    expect(names(b)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(heading(b)).toBe('Category 1 · 4 films');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
  });

  it('TV: back on an emptied Favourites, Down stays in the rail (no later-visit restore)', async () => {
    const library = testLibrary({ favourites: [TWO[0]!] });
    const b = await startBrowse({ uiMode: 'tv', catalogue: lists(), library: library.service });
    // Into Favourites' grid, OK on its film (the player stands in for its page), removed there.
    b.press('right');
    b.press('ok');
    b.press('ok', 'up');
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/play/movie/7');
    await library.service.setFavourite(TWO[0]!, false);
    b.press('back');
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/movies');
    expect(names(b)[0]).toBe('Favourites');
    expect(b.text()).toContain(browseEn['browse.movie.favourites.empty']);
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
    // Down: the next category, selected 300 ms after the key is up; the focus stays on it in the rail.
    b.press('down');
    b.press('down', 'up');
    b.clock.advance(300);
    await settle();
    expect(heading(b)).toBe('Category 1 · 4 films');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
    // The next Down moves through the rail, not the grid.
    b.press('down');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(1);
  });

  it('desktop: back on an emptied Favourites, a click on a category keeps the focus where it is', async () => {
    const library = testLibrary({ favourites: [TWO[0]!] });
    const b = await startBrowse({ catalogue: lists(), library: library.service });
    sync(() => b.posters()[0]?.click());
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/play/movie/7');
    await library.service.setFavourite(TWO[0]!, false);
    b.press('back');
    await settle();
    expect(b.text()).toContain(browseEn['browse.movie.favourites.empty']);
    expect(b.focused()).toBe('rail');
    // No arrow pressed: the emptied list itself spent the restore.
    sync(() => b.rows()[2]?.click());
    await settle();
    expect(heading(b)).toBe('Category 2 · 4 films');
    expect(b.focused()).toBe('rail');
  });

  it('a later visit: an arrow in the rail before the remembered grid is there keeps the focus in the rail', async () => {
    const catalogue = lists();
    // Category 2's films, remembered, never come; Category 1's come at once.
    const slow = new Promise<never>(() => undefined);
    catalogue.items.mockImplementation((_kind, id) =>
      id === '101' ? slow : Promise.resolve(cached(films(4))),
    );
    const b = await startBrowse({ uiMode: 'tv', catalogue, root: '/home' });
    await b.open('/movies/c/101');
    expect(heading(b)).toBe('Category 2');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(1);
    b.press('up');
    b.press('up', 'up');
    b.clock.advance(300);
    await settle();
    expect(heading(b)).toBe('Category 1 · 4 films');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
  });

  it('a later visit comes back to Favourites, empty or not; a first one with none skips it', async () => {
    const library = testLibrary({ favourites: [TWO[0]!] });
    const b = await startBrowse({
      catalogue: lists(),
      library: library.service,
      sections: [MOVIES, SERIES],
    });
    expect(heading(b)).toBe('Favourites · 1 film');
    await b.open('/series');
    await library.service.setFavourite(TWO[0]!, false);
    await b.open('/movies');
    expect(names(b)[0]).toBe('Favourites');
    expect(b.text()).toContain(browseEn['browse.movie.favourites.empty']);
  });
});

describe('Series, the phone and French', () => {
  it('Series has its own Favourites, its count in series', async () => {
    const library = testLibrary({
      favourites: [favouriteOf(show('5'), 1), favouriteOf(film('7'), 2)],
    });
    const b = await startBrowse({
      catalogue: lists(categories(2, 'series'), []),
      library: library.service,
      sections: [SERIES],
    });
    expect(names(b)).toEqual(['Favourites', 'Category 1', 'Category 2']);
    expect(titles(b)).toEqual(['Series 5']);
    expect(heading(b)).toBe('Favourites · 1 series');
  });

  it('the phone: the title and the first chip read Favourites; the whole list has it first, with its star', async () => {
    const library = testLibrary({ favourites: TWO });
    const b = await startBrowse({ uiMode: 'touch', catalogue: lists(), library: library.service });
    expect(heading(b)).toBe('Favourites · 2 films');
    const chip = b.host.querySelector('[data-focus-id$="/chips"] button');
    expect(chip?.textContent).toContain('Favourites');
    expect(chip?.getAttribute('aria-current')).toBe('true');
    sync(() => b.button(liveEn['live.category.all']).click());
    await settle();
    expect(names(b)[0]).toBe('Favourites');
    expect(b.rows()[0]?.querySelector('use')?.getAttribute('href')).toContain('#star-filled');
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(heading(b)).toBe('Category 1 · 4 films');
  });

  it('French words', async () => {
    const library = testLibrary({ favourites: TWO });
    const b = await startBrowse({ catalogue: lists(), library: library.service, locale: 'fr-FR' });
    expect(names(b)[0]).toBe('Favoris');
    expect(heading(b)).toBe('Favoris · 2 films');
  });
});
