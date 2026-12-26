// The Movies browse screen (US-26; S11, 05 §4.7, §5.4) in the real shell, header, focus engine and
// virtualiser: one category at a time (AC1), the rail that selects on focus, the way into the grid
// and back, the sort and its memory (AC3), the byte guard's panel (AC5), the loading and failure
// states (05 §4.14, §4.15), a chosen film, the phone's category sheet, the element budget with
// 5,000 films (AC4's DOM part; its timings are measured in the browser, see the PR).
import type { Category, ItemSummary } from '@salon/core/domain';
import { appError, AppFailure, itemKeyOf } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en.ts';
import { installDom, pageElements, pass, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { browseEn } from './messages.en.ts';
import { browseFr } from './messages.fr.ts';
import type { ItemOpener } from './types.ts';
import {
  ACCOUNT,
  cached,
  categories,
  deferred,
  fakeCatalogue,
  fakeLanguages,
  fakeLibrary,
  fakePrefs,
  film,
  films,
  plain,
  settle,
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

/** A catalogue that answers at once with these categories and, for any category, these films. */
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

const names3 = ['Category 1', 'Category 2', 'Category 3'];
const names = (b: Browse): string[] => b.rows().map((row) => row.textContent ?? '');

/** Opens Sort ▾ and chooses `name`. */
async function sortBy(b: Browse, name: string): Promise<void> {
  sync(() => b.select(browseEn['browse.sort']).click());
  const option = [...document.querySelectorAll('[role="menu"] button')].find(
    (button) => button.textContent?.includes(name) === true,
  );
  if (!(option instanceof HTMLButtonElement)) throw new Error(`no option ${name}`);
  sync(() => option.click());
  await settle();
}

describe('the rail and the grid', () => {
  it('first visit: the first category open, only its films loaded, the first poster in focus (AC1, 05 §4.7)', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    expect(catalogue.categories).toHaveBeenCalledExactlyOnceWith('movie', {
      priority: 'user',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('movie', '100', expect.anything());
    expect(names(b)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(titles(b)).toEqual(['Film 1', 'Film 2', 'Film 3', 'Film 4']);
    expect(b.heading()).toBe('Category 1 · 4 films');
    expect(b.focused()).toBe('grid-100-provider');
    expect(b.index()).toBe(0);
  });

  it('the rail selects on focus after 350 ms; a quick pass loads only where it stops (UX-7)', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    b.press('left');
    b.press('down');
    b.clock.advance(200);
    b.press('down');
    b.clock.advance(349);
    expect(catalogue.items).toHaveBeenCalledOnce();
    b.clock.advance(1);
    await settle();
    expect(catalogue.items).toHaveBeenCalledTimes(2);
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '102', expect.anything());
    expect(b.rows()[2]?.getAttribute('aria-current')).toBe('true');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(2);
  });

  it('OK selects at once and moves into the grid; toward inline-start from column 1 returns to the rail', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    b.press('left');
    b.press('down');
    b.press('ok');
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '101', expect.anything());
    expect(b.focused()).toBe('grid-101-provider');
    expect(b.index()).toBe(0);
    b.press('right');
    expect(b.index()).toBe(1);
    b.press('left');
    b.press('left');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(1);
    // Right from the rail: the grid, at the poster it left.
    b.press('right');
    expect(b.focused()).toBe('grid-101-provider');
  });

  it('Up from the grid’s first row reaches the keys of the wall’s line, then the header; Down comes back', async () => {
    const b = await startBrowse({ catalogue: lists() });
    expect(b.focused()).toBe('grid-100-provider');
    b.press('up');
    expect(b.focused()).toBe('wall/sort');
    b.press('down');
    expect(b.focused()).toBe('grid-100-provider');
    b.press('up');
    b.press('up');
    expect(b.engine.focused.get()?.id.startsWith('header')).toBe(true);
  });

  it('a click on a category selects it at once and keeps the focus where it is', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    sync(() => b.rows()[2]?.click());
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '102', expect.anything());
    expect(b.heading()).toBe('Category 3 · 4 films');
  });

  it('the route’s category opens with the focus in its grid (05 §5.4 later visits)', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    await b.open('/movies/c/102');
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '102', expect.anything());
    expect(b.focused()).toBe('grid-102-provider');
    expect(b.index()).toBe(0);
  });

  it('the accounts’ view changed: Movies opens as on a first visit (US-69 AC10)', async () => {
    const b = await startBrowse({ catalogue: lists(categories(3), films(12)), root: '/home' });
    await b.open('/movies');
    b.press('left');
    b.press('down');
    b.press('ok');
    await settle();
    b.press('right');
    // From another tab too: what Movies remembers goes with the view it was made under.
    await b.open('/home');
    sync(() => {
      b.shell.context.navigation.reopen();
    });
    await settle();
    await b.open('/movies');
    expect(b.rows()[0]?.getAttribute('aria-current')).toBe('true');
    expect(b.focused()).toBe('grid-100-provider');
    expect(b.index()).toBe(0);
  });

  it('back on the tab: the category and the poster where it was left (05 §5.5)', async () => {
    const catalogue = lists(categories(3), films(12));
    const b = await startBrowse({ catalogue, root: '/home' });
    await b.open('/movies');
    b.press('left');
    b.press('down');
    b.press('ok');
    await settle();
    b.press('right');
    b.press('right');
    expect(b.index()).toBe(2);
    await b.open('/home');
    await b.open('/movies');
    expect(b.rows()[1]?.getAttribute('aria-current')).toBe('true');
    expect(b.focused()).toBe('grid-101-provider');
    expect(b.index()).toBe(2);
  });

  it('a revalidation of the selected category swaps its films in place; another’s does nothing', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue });
    catalogue.revalidate({
      ref: { store: 'items', kind: 'movie', categoryId: '101' },
      changed: true,
    });
    catalogue.revalidate({
      ref: { store: 'items', kind: 'series', categoryId: '100' },
      changed: true,
    });
    catalogue.revalidate({
      ref: { store: 'items', kind: 'movie', categoryId: '100' },
      changed: false,
    });
    expect(catalogue.items).toHaveBeenCalledOnce();
    catalogue.items.mockResolvedValue(cached(films(6)));
    catalogue.revalidate({
      ref: { store: 'items', kind: 'movie', categoryId: '100' },
      changed: true,
    });
    await settle();
    expect(b.posters()).toHaveLength(6);
    catalogue.categories.mockResolvedValue(cached(categories(5)));
    catalogue.revalidate({ ref: { store: 'categories', kind: 'movie' }, changed: true });
    await settle();
    expect(b.rows()).toHaveLength(5);
    expect(catalogue.items).toHaveBeenCalledTimes(2);
  });

  it('the rail leaves out the categories the household hides, and follows its choices (US-63 AC8)', async () => {
    const catalogue = lists();
    const languages = fakeLanguages(['100']);
    const b = await startBrowse({ catalogue, languages });
    expect(names(b)).toEqual(['Category 2', 'Category 3']);
    expect(catalogue.items).toHaveBeenCalledExactlyOnceWith('movie', '101', expect.anything());
    languages.hidden.clear();
    languages.changed();
    expect(names(b)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(b.rows()[1]?.getAttribute('aria-current')).toBe('true');
    expect(catalogue.items).toHaveBeenCalledOnce();
    // The selected category hidden: the first one shown takes its place.
    languages.hidden.add('101');
    languages.changed();
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '100', expect.anything());
    // Every category hidden: where to choose them.
    for (const id of ['100', '102']) languages.hidden.add(id);
    languages.changed();
    expect(b.text()).toContain(browseEn['browse.hidden']);
  });

  it('the posters show the library’s watched tick and progress (CORE-11b)', async () => {
    const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'movie', id);
    const library = fakeLibrary(
      new Map([
        [key('1'), { fav: false, progress: 'watched' as const }],
        [key('2'), { fav: false, progress: 'inProgress' as const, pct: 0.4 }],
      ]),
    );
    const b = await startBrowse({ catalogue: lists(), library });
    const [first, second, third] = b.posters();
    const watched = `[aria-label="${en['components.watched']}"]`;
    expect(first?.querySelector(watched)).not.toBeNull();
    expect(second?.querySelector(watched)).toBeNull();
    expect(second?.querySelector('[style*="--at: 0.4;"]')).not.toBeNull();
    expect(third?.querySelector('[style*="--at"]')).toBeNull();
  });

  it('5,000 films in TV mode: at most 1,500 elements, and the position pill (AC4)', async () => {
    const catalogue = lists(categories(30), films(5000));
    const b = await startBrowse({ catalogue, uiMode: 'tv' });
    expect(pageElements()).toBeLessThanOrEqual(1500);
    b.press('down');
    pass(b, dom, 3_000, 'down');
    const at = b.index() ?? 0;
    expect(at).toBeGreaterThan(100);
    expect(b.text()).toContain(`${String(at + 1)} of 5,000`);
    expect(pageElements()).toBeLessThanOrEqual(1500);
    // Back from deep in the grid: to the open section in the top line, the screen stays, its view at its
    // top; Down leads back to the place (05 §5.2 row 7).
    b.press('back');
    expect(b.engine.focused.get()?.id).toBe('header/tab.movies');
    expect(b.host.querySelectorAll('[data-scrolled]')).toHaveLength(0);
    b.press('down');
    expect(b.focused()).toBe('grid-100-provider');
    expect(b.index()).toBe(at);
    // Down held from the top line, whose key-up the grid never sees: it races again.
    b.press('back');
    b.press('down');
    b.press('down');
    pass(b, dom, 3_000, 'down');
    expect(b.index() ?? 0).toBeGreaterThan(at);
  });
});

describe('sorting (AC3)', () => {
  const list = [
    film('1', { title: 'Charlie', rating: 5, addedAt: 300 }),
    film('2', { title: 'alpha', rating: 9, addedAt: 100 }),
    film('3', { title: 'Bravo', addedAt: 200 }),
  ];

  it('applies at once in each order, and is kept for the host with its other choices', async () => {
    const prefs = fakePrefs({
      libraryKey: ACCOUNT.libraryKey,
      sort: { live: 'a-z' },
      showAdult: true,
      contentLanguages: { fr: true, ar: false, en: false, sub: false },
      updatedAt: 0,
    });
    const b = await startBrowse({ catalogue: lists(categories(2), list), prefs });
    expect(titles(b)).toEqual(['Charlie', 'alpha', 'Bravo']);
    expect(b.select(browseEn['browse.sort']).textContent).toContain(
      browseEn['browse.sort.provider'],
    );
    await sortBy(b, browseEn['browse.sort.az']);
    expect(titles(b)).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(b.select(browseEn['browse.sort']).textContent).toContain(browseEn['browse.sort.az']);
    expect(prefs.stored()).toEqual({
      libraryKey: ACCOUNT.libraryKey,
      sort: { live: 'a-z', movie: 'a-z' },
      showAdult: true,
      contentLanguages: { fr: true, ar: false, en: false, sub: false },
      updatedAt: expect.any(Number) as number,
    });
    await sortBy(b, browseEn['browse.sort.rating']);
    expect(titles(b)).toEqual(['alpha', 'Charlie', 'Bravo']);
    await sortBy(b, browseEn['browse.sort.added']);
    expect(titles(b)).toEqual(['Charlie', 'Bravo', 'alpha']);
    expect(prefs.stored()?.sort).toEqual({ live: 'a-z', movie: 'added' });
  });

  it('a new order is its own grid, entered at its top', async () => {
    const b = await startBrowse({ catalogue: lists(categories(2), list) });
    b.press('right');
    expect(b.index()).toBe(1);
    // The menu was opened from the grid (a click); its grid is gone, so the focus enters the new one.
    await sortBy(b, browseEn['browse.sort.az']);
    expect(b.focused()).toBe('grid-100-a-z');
    expect(b.index()).toBe(0);
    b.press('right');
    b.press('up');
    expect(b.focused()).toBe('wall/sort');
    b.press('down');
    expect(b.focused()).toBe('grid-100-a-z');
    expect(b.index()).toBe(1);
  });

  it('the stored order of the host applies when the screen opens', async () => {
    const prefs = fakePrefs({
      libraryKey: ACCOUNT.libraryKey,
      sort: { movie: 'rating' },
      showAdult: false,
      updatedAt: 0,
    });
    const b = await startBrowse({ catalogue: lists(categories(2), list), prefs });
    await settle();
    expect(titles(b)).toEqual(['alpha', 'Charlie', 'Bravo']);
    expect(b.select(browseEn['browse.sort']).textContent).toContain(browseEn['browse.sort.rating']);
  });

  it('the menu has its own title, apart from the select’s label: "Trier par", not "Tri" (CHORE-UI-9)', async () => {
    for (const [locale, words] of [
      ['en-GB', browseEn],
      ['fr-FR', browseFr],
    ] as const) {
      const b = await startBrowse({ catalogue: lists(categories(2), list), locale });
      sync(() => b.select(words['browse.sort']).click());
      await settle();
      const menu = document.querySelector('[role="menu"]');
      const title = document.getElementById(menu?.getAttribute('aria-labelledby') ?? 'none');
      expect(title?.textContent, locale).toBe(words['browse.sort.title']);
      expect(words['browse.sort.title']).not.toBe(words['browse.sort']);
      b.press('back');
      stopBrowses();
    }
    expect(browseFr['browse.sort.title']).toBe('Trier par');
  });

  it('a choice the device couldn’t keep still applies, and a toast says so', async () => {
    const prefs = fakePrefs();
    prefs.setSourcePrefs.mockRejectedValue(new Error('the store is full'));
    const b = await startBrowse({ catalogue: lists(categories(2), list), prefs });
    await sortBy(b, browseEn['browse.sort.az']);
    expect(titles(b)).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(b.text()).toContain(browseEn['browse.sort.unsaved']);
  });
});

describe('the TV: Sort in the accounts’ sheet (J3; AC3)', () => {
  const list = [
    film('1', { title: 'Charlie', rating: 5, addedAt: 300 }),
    film('2', { title: 'alpha', rating: 9, addedAt: 100 }),
    film('3', { title: 'Bravo', addedAt: 200 }),
  ];
  /** The posters' names: the title alone, without a year. */
  const shown = (b: Browse): string[] =>
    b.posters().map((poster) => plain(poster.getAttribute('aria-label')));

  it('the four orders, one chosen, under the category’s name and its number of films', async () => {
    const prefs = fakePrefs();
    const b = await startBrowse({ uiMode: 'tv', catalogue: lists(categories(2), list), prefs });
    // No key stands over the films.
    expect(b.host.querySelector('main [aria-haspopup]')).toBeNull();
    expect([plain(b.choices()?.heading), b.choices()?.note]).toEqual(['Category 1', '3 films']);
    const sort = () => b.choices()?.rows.find(({ id }) => id === 'sort');
    expect(sort()?.options?.map(({ label, chosen }) => [label, chosen])).toEqual([
      [browseEn['browse.sort.provider'], true],
      [browseEn['browse.sort.added'], false],
      [browseEn['browse.sort.az'], false],
      [browseEn['browse.sort.rating'], false],
    ]);
    for (const [name, titles] of [
      ['browse.sort.az', ['alpha', 'Bravo', 'Charlie']],
      ['browse.sort.rating', ['alpha', 'Charlie', 'Bravo']],
      ['browse.sort.added', ['Charlie', 'Bravo', 'alpha']],
      ['browse.sort.provider', ['Charlie', 'alpha', 'Bravo']],
    ] as const) {
      // The sheet opens from the top line.
      b.press('up');
      await b.pick('sort', browseEn[name]);
      expect(shown(b)).toEqual(titles);
      expect(sort()?.value).toBe(browseEn[name]);
      // The new order is its own grid: Down goes to its top.
      b.press('down');
      expect([b.focused()?.startsWith('grid-100-'), b.index()]).toEqual([true, 0]);
    }
    expect(prefs.stored()?.sort).toEqual({ movie: 'provider' });
  });
});

describe('loading and failures (05 §4.14, §4.15)', () => {
  it('placeholders and "Loading ‹name›…" while the films load; after 8 s, Cancel', async () => {
    const catalogue = lists();
    const answer = deferred<ReturnType<typeof cached<ItemSummary[]>>>();
    catalogue.items.mockReturnValue(answer.promise);
    const b = await startBrowse({ catalogue });
    expect(b.posters()).toHaveLength(0);
    expect(b.text()).toContain(browseEn['browse.loading']('Category 1'));
    expect(b.text()).not.toContain(browseEn['browse.slow']);
    b.clock.advance(8000);
    expect(b.text()).toContain(browseEn['browse.slow']);
    sync(() => b.button(browseEn['browse.cancel']).click());
    expect(b.text()).toContain(browseEn['browse.failed.cancelled']);
    expect(b.text()).toContain(browseEn['browse.failed']('Category 1'));
    // The answer after Cancel changes nothing; Try again loads again.
    answer.resolve(cached(films(2)));
    await settle();
    expect(b.posters()).toHaveLength(0);
    catalogue.items.mockResolvedValue(cached(films(2)));
    sync(() => b.button(browseEn['browse.retry']).click());
    await settle();
    expect(b.posters()).toHaveLength(2);
  });

  it('a failed category says why in the grid area; the rail stays usable; Try again loads it again', async () => {
    const catalogue = lists();
    const error = appError('PROVIDER_DOWN', 'load-category', { httpStatus: 521 });
    catalogue.items.mockRejectedValue(new AppFailure(error));
    const b = await startBrowse({ catalogue });
    // The error table's words (US-51a), the category naming what failed: "(521)" in the sentence.
    expect(b.text()).toContain(browseEn['browse.failed']('Category 1'));
    expect(b.text()).toContain(wordsFor(error, {}).sentence);
    expect(b.text()).toContain('(521)');
    expect(b.rows()).toHaveLength(3);
    catalogue.items.mockResolvedValue(cached(films(3)));
    sync(() => b.button(browseEn['browse.retry']).click());
    await settle();
    expect(catalogue.items).toHaveBeenCalledTimes(2);
    expect(b.posters()).toHaveLength(3);
  });

  it('CATEGORY_TOO_LARGE on TV: the TV’s words and Back only, to the rail on the category (AC5)', async () => {
    const catalogue = lists();
    catalogue.items.mockRejectedValue(
      new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 41_000_000 })),
    );
    const b = await startBrowse({ catalogue, uiMode: 'tv' });
    const words = wordsFor(appError('CATEGORY_TOO_LARGE', 'load-category'), { tv: true });
    expect(words.title).toBe('This category is too big to open on this TV');
    expect(b.text()).toContain(words.title);
    expect(b.text()).toContain(words.sentence);
    expect(() => b.button(browseEn['browse.retry'])).toThrow();
    expect(b.focused()).toBe('back');
    b.press('ok');
    b.press('ok', 'up');
    expect(b.focused()).toBe('rail');
    expect(b.index()).toBe(0);
  });

  it('CATEGORY_TOO_LARGE elsewhere names the device; the phone’s Back is the screen’s', async () => {
    const catalogue = lists();
    catalogue.items.mockRejectedValue(
      new AppFailure(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 41_000_000 })),
    );
    const b = await startBrowse({ catalogue, uiMode: 'touch', root: '/home' });
    await b.open('/movies');
    expect(b.text()).toContain(wordsFor(appError('CATEGORY_TOO_LARGE', 'load-category')).title);
    sync(() => b.button(labelFor('back')).click());
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/home');
  });

  it('the categories didn’t load: the panel in place of the screen, and Try again', async () => {
    const catalogue = lists();
    catalogue.categories.mockRejectedValue(
      new AppFailure(appError('DEVICE_OFFLINE', 'load-categories')),
    );
    const b = await startBrowse({ catalogue });
    expect(b.text()).toContain(browseEn['browse.movie.failed']);
    expect(b.text()).toContain(wordsFor(appError('DEVICE_OFFLINE', 'load-categories')).sentence);
    expect(catalogue.items).not.toHaveBeenCalled();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    sync(() => b.button(browseEn['browse.retry']).click());
    await settle();
    expect(b.rows()).toHaveLength(2);
    expect(b.posters()).toHaveLength(4);
  });

  it('no film categories at the provider says so; an empty category says so', async () => {
    const b = await startBrowse({ catalogue: lists([]) });
    expect(b.text()).toContain(browseEn['browse.movie.none']);
    stopBrowses();
    const c = await startBrowse({ catalogue: lists(categories(1), []) });
    expect(c.text()).toContain(browseEn['browse.empty']);
  });
});

describe('a chosen film', () => {
  it('plays (US-42) until the detail page is given (US-27)', async () => {
    const list = films(3);
    const b = await startBrowse({ catalogue: lists(categories(1), list) });
    sync(() => b.posters()[1]?.click());
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/play/movie/2');
    expect(b.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: list[1],
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', '2'),
    });
  });

  it('Back from the player: the category and the poster as they were (05 §5.5)', async () => {
    const catalogue = lists(categories(3), films(8));
    const b = await startBrowse({ catalogue });
    b.press('left');
    b.press('down');
    b.press('down');
    b.press('ok');
    await settle();
    b.press('right');
    b.press('right');
    b.press('ok');
    b.press('ok', 'up');
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/play/movie/3');
    b.press('back');
    await settle();
    expect(b.writes[b.writes.length - 1]).toBe('#/movies');
    expect(b.rows()[2]?.getAttribute('aria-current')).toBe('true');
    expect(b.focused()).toBe('grid-102-provider');
    expect(b.index()).toBe(2);
  });

  it('opens its detail page when one is given, with the grid it is in (US-70 AC2)', async () => {
    const details = { open: vi.fn(() => true) };
    const list = films(2);
    const b = await startBrowse({ catalogue: lists(categories(1), list), details });
    sync(() => b.posters()[1]?.click());
    expect(details.open).toHaveBeenCalledWith(b.shell.context.navigation, list[1], undefined, {
      listId: 'category:100',
      entries: list.map((item) => ({
        item,
        itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', item.id),
      })),
      index: 1,
    });
    expect(b.playback.play).not.toHaveBeenCalled();
  });

  it('the grid handed over is the one on screen: its sort, and without what it hides (AC2)', async () => {
    const details = { open: vi.fn<ItemOpener['open']>(() => true) };
    const languages = fakeLanguages(['900']);
    const list = [
      film('1', { title: 'Zebra' }),
      film('2', { title: 'Mango' }),
      film('3', { title: 'Hidden', adult: true, categoryIds: ['900'] }),
      film('4', { title: 'Apple' }),
    ];
    const b = await startBrowse({ catalogue: lists(categories(2), list), details, languages });
    await sortBy(b, browseEn['browse.sort.az']);
    expect(titles(b)).toEqual(['Apple', 'Mango', 'Zebra']);
    sync(() => b.posters()[1]?.click());
    const handed = details.open.mock.calls[0]?.[3];
    expect(handed?.entries.map((entry) => entry.item.title)).toEqual(['Apple', 'Mango', 'Zebra']);
    expect(handed?.index).toBe(1);
  });
});

describe('the phone (05 §4.7)', () => {
  const chips = (b: Browse): HTMLButtonElement[] => [
    ...b.host.querySelectorAll<HTMLButtonElement>('[data-focus-id$="/chips"] button'),
  ];

  it('the title is the open category; a chip opens another', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, uiMode: 'touch' });
    expect(b.host.querySelector('main nav')).toBeNull();
    const title = (): string => plain(b.host.querySelector('header p')?.textContent);
    expect(title()).toBe('Category 1');
    expect(chips(b).map((chip) => chip.textContent)).toEqual(names3);
    expect(chips(b)[0]?.getAttribute('aria-current')).toBe('true');
    sync(() => chips(b)[2]?.click());
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '102', expect.anything());
    expect(title()).toBe('Category 3');
    expect(chips(b)[2]?.getAttribute('aria-current')).toBe('true');
  });

  it('the key after the chips opens the whole list, with a filter; a choice closes it', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, uiMode: 'touch' });
    sync(() => b.button(en['live.category.all']).click());
    await settle();
    expect(document.querySelector('[role="dialog"] input')).not.toBeNull();
    expect(names(b)).toEqual(names3);
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '101', expect.anything());
  });

  it('⋯: the category and its number of films, then Sort; an order chosen applies and closes both sheets', async () => {
    const list = [film('1', { title: 'Zebra' }), film('2', { title: 'Mango' })];
    const b = await startBrowse({ catalogue: lists(categories(2), list), uiMode: 'touch' });
    await b.more();
    const sheet = document.querySelector('[role="dialog"]');
    expect(plain(sheet?.textContent)).toContain('Category 1');
    expect(sheet?.textContent).toContain('2 films');
    expect(sheet?.textContent).toContain(browseEn['browse.sort.provider']);
    // Without the household's choices to write to there is nothing to hide with.
    expect(sheet?.textContent).not.toContain(en['languages.options.hide']);
    b.press('back');
    await b.more(browseEn['browse.sort.title']);
    expect(b.focused()).toBe('choices-sort.provider');
    sync(() => b.button(browseEn['browse.sort.az']).click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(titles(b)).toEqual(['Mango', 'Zebra']);
  });

  it('the Fold opened: the slot’s key has the open category’s name; held sideways, the list’s', async () => {
    const b = await startBrowse({
      catalogue: lists(),
      uiMode: 'touch',
      viewport: { width: 884, height: 1104 },
    });
    expect(chips(b)).toHaveLength(0);
    const slot = b.host.querySelector<HTMLButtonElement>('[data-focus-id$="/slot"] button');
    expect(plain(slot?.textContent)).toBe('Category 1');
    sync(() => slot?.click());
    await settle();
    expect(names(b)).toEqual(names3);
    stopBrowses();
    const c = await startBrowse({
      catalogue: lists(),
      uiMode: 'touch',
      viewport: { width: 882, height: 344 },
    });
    sync(() => c.button(en['live.category.all']).click());
    await settle();
    expect(names(c)).toEqual(names3);
  });
});

describe('a laptop’s window too narrow for two columns', () => {
  it('has the open category as a key, which opens the list', async () => {
    const catalogue = lists();
    const b = await startBrowse({ catalogue, viewport: { width: 700, height: 800 } });
    expect(b.host.querySelector('main nav')).toBeNull();
    expect(b.focused()).toBe('grid-100-provider');
    b.press('up');
    expect(b.focused()).toBe('category');
    sync(() => b.select(en['live.category']).click());
    await settle();
    expect(names(b)).toEqual(names3);
    sync(() => b.rows()[2]?.click());
    await settle();
    expect(catalogue.items).toHaveBeenLastCalledWith('movie', '102', expect.anything());
  });
});
