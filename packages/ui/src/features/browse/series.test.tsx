// Series (US-32; S11, 05 §4.7, §5.4): the Movies template (US-26, tested in browse.test.tsx) on
// the Series tab, in the real shell, header, focus engine and virtualiser. What is the section's
// own: series categories and one category's series only (AC1), its words in both languages, a
// chosen series (US-33's page, or a toast until it exists, never the player), and Movies and Series
// side by side as the root registers them: each its own category, place and sort order, both
// orders kept in the host's one record.
import type { Category, ItemSummary } from '@salon/core/domain';
import { appError, AppFailure, itemKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en.ts';
import { installDom, pageElements, type Dom } from '../../virtual/test-support.tsx';
import { wordsFor } from '../errors/test-support.ts';
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import { browseFr } from './messages.fr.ts';
import {
  ACCOUNT,
  cached,
  categories,
  fakeCatalogue,
  fakeLibrary,
  fakePrefs,
  films,
  seriesList,
  settle,
  show,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type FakeCatalogue,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

/**
 * A catalogue that answers at once: series categories and series for the series kind, film
 * categories and films for the film kind, whichever category is asked.
 */
function lists(
  cats: readonly Category[] = categories(3, 'series'),
  list: readonly ItemSummary[] = seriesList(4),
): FakeCatalogue {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockImplementation((kind) =>
    Promise.resolve(cached(kind === 'series' ? [...cats] : categories(2))),
  );
  catalogue.items.mockImplementation((kind) =>
    Promise.resolve(cached(kind === 'series' ? [...list] : films(5))),
  );
  return catalogue;
}

const titles = (b: Browse): string[] =>
  b.posters().map((poster) => poster.querySelector('[dir="auto"]')?.textContent ?? '');

const heading = (b: Browse): string | null | undefined =>
  b.host.querySelector('main h1')?.textContent;

/** The toolbar's Select by its label (Sort, or the phone's Category). */
function select(b: Browse, label: string): HTMLButtonElement {
  const found = [...b.host.querySelectorAll('main button[aria-haspopup="menu"]')].find(
    (button) => button.textContent?.includes(label) === true,
  );
  if (!(found instanceof HTMLButtonElement)) throw new Error(`no ${label} ▾`);
  return found;
}

/** Opens Sort ▾ and chooses `name`. */
async function sortBy(b: Browse, name: string): Promise<void> {
  sync(() => select(b, browseEn['browse.sort']).click());
  const option = [...document.querySelectorAll('[role="menu"] button')].find(
    (button) => button.textContent?.includes(name) === true,
  );
  if (!(option instanceof HTMLButtonElement)) throw new Error(`no option ${name}`);
  sync(() => option.click());
  await settle();
}

describe('the Series tab (US-32 AC1)', () => {
  it('lists the series categories, then only the first category’s series, the rail in focus', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, sections: [SERIES] });
    expect(catalogue.categories).toHaveBeenCalledExactlyOnceWith('series', {
      priority: 'user',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('series', '100', expect.anything());
    expect(b.host.querySelector('main nav')?.getAttribute('aria-label')).toBe(
      browseEn['browse.series.categories'],
    );
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(titles(b)).toEqual(['Series 1', 'Series 2', 'Series 3', 'Series 4']);
    expect(heading(b)).toBe('Category 1 · 4 series');
    expect(b.focused()).toBe('rail');
    // The header's Series tab is the selected one (UI-07).
    expect(b.button('Series').getAttribute('aria-current')).toBe('page');
  });

  it('the rail selects on focus after 350 ms; OK moves into the grid, Up reaches Sort', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, sections: [SERIES] });
    b.press('down');
    b.clock.advance(350);
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('series', '101', expect.anything());
    b.press('ok');
    await settle();
    expect(b.focused()).toBe('grid-101-provider');
    b.press('up');
    expect(b.focused()).toBe('sort');
    expect(catalogue.items).toHaveBeenCalledTimes(2);
  });

  it('`/series/c/:catId` opens that category with the focus in its grid', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, sections: [SERIES], root: '/home' });
    await b.open('/series/c/102');
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('series', '102', expect.anything());
    expect(b.rows()[2]?.getAttribute('aria-current')).toBe('true');
    expect(b.focused()).toBe('grid-102-provider');
  });

  it('a revalidation of the series category swaps it; a film category’s with the same ID does nothing', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, sections: [SERIES] });
    catalogue.revalidate({
      ref: { store: 'items', kind: 'movie', categoryId: '100' },
      changed: true,
    });
    expect(catalogue.items).toHaveBeenCalledOnce();
    catalogue.items.mockResolvedValue(cached(seriesList(6)));
    catalogue.revalidate({
      ref: { store: 'items', kind: 'series', categoryId: '100' },
      changed: true,
    });
    await settle();
    expect(b.posters()).toHaveLength(6);
  });

  it('the posters carry the library’s markers under the series’ own keys', async () => {
    const library = fakeLibrary(
      new Map([
        [
          itemKeyOf(ACCOUNT.libraryKey, 'series', '1'),
          { fav: false, progress: 'watched' as const },
        ],
      ]),
    );
    const b = await startBrowse({ catalogue: lists(), library, sections: [SERIES] });
    const watched = `[aria-label="${en['components.watched']}"]`;
    expect(b.posters()[0]?.querySelector(watched)).not.toBeNull();
    expect(b.posters()[1]?.querySelector(watched)).toBeNull();
  });

  it('TV: the focus info line names the series, its year and rating; 5,000 series within 1,500 elements', async () => {
    const list = [
      show('1', { title: 'A Long Series Title', year: 2021, rating: 8.14 }),
      ...seriesList(4999, 2),
    ];
    const b = await startBrowse({
      catalogue: lists(categories(20, 'series'), list),
      sections: [SERIES],
      uiMode: 'tv',
    });
    b.press('ok');
    await settle();
    const info = b.host.querySelector('main p[aria-hidden="true"]')?.textContent ?? '';
    expect(info).toContain('A Long Series Title');
    expect(info).toContain('2021');
    expect(info).toContain('★ 8.1');
    // The line follows the focus: a row down (6 columns on TV) is the seventh series.
    b.press('down');
    expect(b.index()).toBe(6);
    expect(b.host.querySelector('main p[aria-hidden="true"]')?.textContent).toBe('Series 7');
    expect(pageElements()).toBeLessThanOrEqual(1500);
  });
});

describe('the words of series', () => {
  it('in French: the count, the rail’s name and the category sheet’s title', async () => {
    const b = await startBrowse({
      catalogue: lists(categories(2, 'series'), seriesList(1)),
      sections: [SERIES],
      locale: 'fr-FR',
    });
    expect(heading(b)).toBe('Category 1 · 1 série');
    expect(b.host.querySelector('main nav')?.getAttribute('aria-label')).toBe(
      browseFr['browse.series.categories'],
    );
    stopBrowses();
    const c = await startBrowse({
      catalogue: lists(categories(2, 'series'), seriesList(3)),
      sections: [SERIES],
      locale: 'fr-FR',
      uiMode: 'touch',
    });
    expect(c.text()).toContain('3 séries');
    sync(() => select(c, browseFr['browse.category']).click());
    await settle();
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe(
      browseFr['browse.series.categories'],
    );
  });

  it('no series category at the provider, and series categories that didn’t load, say series', async () => {
    const b = await startBrowse({ catalogue: lists([]), sections: [SERIES] });
    expect(b.text()).toContain(browseEn['browse.series.none']);
    stopBrowses();
    const catalogue = lists();
    catalogue.categories.mockRejectedValue(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-categories')),
    );
    const c = await startBrowse({ catalogue, sections: [SERIES] });
    expect(c.text()).toContain(browseEn['browse.series.failed']);
    // 05 §4.14.2: "The provider didn’t answer in time." (US-51a).
    expect(c.text()).toContain(
      wordsFor(appError('PROVIDER_UNREACHABLE', 'load-categories')).sentence,
    );
    expect(catalogue.items).not.toHaveBeenCalled();
  });
});

describe('a chosen series', () => {
  it('opens its page (US-33) with the series the list knows', async () => {
    const details = { open: vi.fn(() => true) };
    const list = seriesList(3);
    const b = await startBrowse({
      catalogue: lists(categories(1, 'series'), list),
      details,
      sections: [SERIES],
    });
    sync(() => b.posters()[2]?.click());
    expect(details.open).toHaveBeenCalledExactlyOnceWith(
      b.shell.context.navigation,
      list[2],
      undefined,
      undefined,
    );
    expect(b.playback.play).not.toHaveBeenCalled();
  });

  it('before its page exists: never the player; a toast says the page is coming, the focus stays', async () => {
    const b = await startBrowse({ catalogue: lists(), sections: [SERIES] });
    b.press('ok');
    await settle();
    b.press('right');
    b.press('ok');
    b.press('ok', 'up');
    await settle();
    expect(b.playback.play).not.toHaveBeenCalled();
    expect(b.writes.some((hash) => hash.startsWith('#/play/'))).toBe(false);
    expect(b.text()).toContain(browseEn['browse.series.soon']);
    expect(b.focused()).toBe('grid-100-provider');
    expect(b.index()).toBe(1);
  });

  it('an opener that declines a series (the film page) leaves it to the toast', async () => {
    const details = { open: vi.fn(() => false) };
    const b = await startBrowse({ catalogue: lists(), details, sections: [SERIES] });
    sync(() => b.posters()[0]?.click());
    await settle();
    expect(details.open).toHaveBeenCalledOnce();
    expect(b.playback.play).not.toHaveBeenCalled();
    expect(b.text()).toContain(browseEn['browse.series.soon']);
  });
});

describe('Movies and Series side by side', () => {
  it('each keeps its own category and place across tab switches (05 §5.5)', async () => {
    const catalogue = lists(categories(3, 'series'), seriesList(8));
    const b = await startBrowse({ catalogue, sections: [MOVIES, SERIES] });
    // Movies: the second category, its third film.
    b.press('down');
    b.press('ok');
    await settle();
    b.press('right');
    b.press('right');
    // Series: the third category, its second series.
    await b.open('/series');
    b.press('down');
    b.press('down');
    b.press('ok');
    await settle();
    b.press('right');
    expect(b.focused()).toBe('grid-102-provider');
    await b.open('/movies');
    expect(heading(b)).toBe('Category 2 · 5 films');
    expect(b.focused()).toBe('grid-101-provider');
    expect(b.index()).toBe(2);
    await b.open('/series');
    expect(heading(b)).toBe('Category 3 · 8 series');
    expect(b.focused()).toBe('grid-102-provider');
    expect(b.index()).toBe(1);
    expect(catalogue.items.mock.calls.map(([kind, id]) => `${kind} ${id}`)).toEqual([
      'movie 100',
      'movie 101',
      'series 100',
      'series 102',
      'movie 101',
      'series 102',
    ]);
  });

  it('each keeps its own sort order, both kept in the host’s one record', async () => {
    const prefs = fakePrefs({
      libraryKey: ACCOUNT.libraryKey,
      sort: { live: 'a-z' },
      showAdult: true,
      updatedAt: 0,
    });
    const list = [
      show('1', { title: 'Bravo', rating: 6 }),
      show('2', { title: 'Alpha', rating: 9 }),
    ];
    const b = await startBrowse({
      catalogue: lists(categories(1, 'series'), list),
      prefs,
      sections: [MOVIES, SERIES],
      root: '/series',
    });
    await sortBy(b, browseEn['browse.sort.az']);
    expect(titles(b)).toEqual(['Alpha', 'Bravo']);
    await b.open('/movies');
    expect(select(b, browseEn['browse.sort']).textContent).toContain(
      browseEn['browse.sort.provider'],
    );
    await sortBy(b, browseEn['browse.sort.rating']);
    expect(prefs.stored()).toEqual({
      libraryKey: ACCOUNT.libraryKey,
      sort: { live: 'a-z', series: 'a-z', movie: 'rating' },
      showAdult: true,
      updatedAt: expect.any(Number) as number,
    });
    await b.open('/series');
    expect(select(b, browseEn['browse.sort']).textContent).toContain(browseEn['browse.sort.az']);
    expect(titles(b)).toEqual(['Alpha', 'Bravo']);
  });
});
