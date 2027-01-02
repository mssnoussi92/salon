// Salon's own categories in Movies and Series, of the TV, the laptop, the Fold and the phone (US-72 PR 8;
// ADR-0024; 05 §4.7), through the real shell, engine and virtualiser: the rail by default, the years, a
// country under its entry, the providers' list one step away and back, one card for each title, an entry
// that still gets cards, one that is empty, one that needs the home server, accounts that never answer,
// Hide, and Back from a film. Placeholders only: every name is made up.
import { appError, fail } from '@salon/core/domain';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAIL_STEP_MS } from '../../shell/tv/rail.ts';
import { installDom, pass, type Dom } from '../../virtual/test-support.tsx';
import { languagesEn } from '../languages/messages.en.ts';
import { SLOW_MS } from '../live/live-view.ts';
import { liveEn } from '../live/messages.en.ts';
import { liveFr } from '../live/messages.fr.ts';
import { railOf } from '../live/salon.test-support.ts';
import {
  BACKUP,
  fakeTitles,
  favourite,
  filmsOf,
  group,
  MONDAY,
  note,
  sharedFilm,
  SPARE,
  starsOf,
  together,
  type Together,
} from './grouped.test-support.ts';
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import {
  cardFor,
  fakeSalonTitles,
  genres,
  titlesEntry,
  titlesOf,
  yearOf,
  type FakeSalonTitles,
} from './salon.test-support.ts';
import {
  plain,
  settle,
  show,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type BrowseOptions,
} from './test-support.tsx';
import type { ItemOpener } from './types.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

const FOLD = { width: 884, height: 1104 };
const YEAR = titlesEntry('movie/all/2026', null);
const TOP = titlesEntry('movie/all/top', null);
const ACTION = titlesEntry('movie/ar/action', 1, ['eg', 'ma']);
const COMEDY = titlesEntry('movie/fr/comedy', 2);
const ENTRIES = [YEAR, TOP, ACTION, COMEDY];
const WAY = liveEn['live.salon.to.provider'];
const BACK = liveEn['live.salon.to.salon'];

const FILMS = [
  cardFor(sharedFilm(MONDAY, 90), [MONDAY, BACKUP]),
  ...filmsOf(MONDAY, 29).map((item) => cardFor(item)),
];

/** Every entry answered: thirty films in each, one in both accounts, two under Egypt. */
function answered(): FakeSalonTitles {
  const salon = fakeSalonTitles(railOf(ENTRIES));
  for (const { category } of ENTRIES) salon.setTitles(category.id, titlesOf(FILMS));
  salon.setTitles('movie/ar/action/eg', titlesOf(FILMS.slice(0, 2)));
  return salon;
}

/** The accounts, whose own list has two categories. */
function accounts(): Together {
  const titles = fakeTitles();
  titles.rail.mockResolvedValue({
    groups: [group('Westerns', { n: 3, in: [MONDAY] }), group('Dramas', { n: 4, in: [BACKUP] })],
    notes: [],
  });
  titles.items.mockImplementation(({ accountId }) =>
    Promise.resolve(filmsOf(accountId === MONDAY.id ? MONDAY : BACKUP, 3)),
  );
  return together({ titles });
}

const start = (
  salon: FakeSalonTitles,
  options: BrowseOptions = {},
  all: Together = accounts(),
): Promise<Browse> => startBrowse({ ...options, accounts: all, salon });

/** A row's name: whole, its language with it; under an entry, as it is written there. */
const nameOn = (each: Element): string =>
  /under/i.test(`${each.className} ${each.parentElement?.className ?? ''}`)
    ? plain(each.textContent)
    : plain(each.getAttribute('aria-label') ?? each.textContent);
const railNames = (b: Browse): string[] =>
  [...b.host.querySelectorAll('main nav [data-focus-index]')].map(nameOn);
const main = (b: Browse): string => plain(b.host.querySelector('main')?.textContent);
const wall = (b: Browse): string => plain(b.wall()?.textContent);
const click = async (target: HTMLElement): Promise<void> => {
  sync(() => target.click());
  await settle();
};
const row = (b: Browse, name: string): HTMLElement => {
  const found = [...b.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]')].find(
    (each) => nameOn(each) === name,
  );
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};
/** One press on the remote, let go at once; then the rail opens what it is on. */
const press = async (b: Browse, ...keys: readonly ('up' | 'down' | 'left' | 'right' | 'ok')[]) => {
  for (const key of keys) {
    b.press(key);
    b.press(key, 'up');
    await settle();
  }
};
const rested = async (b: Browse): Promise<void> => {
  b.clock.advance(RAIL_STEP_MS);
  await settle();
};
const hasSort = (b: Browse): boolean => b.host.querySelector('[data-focus-id$="/sort"]') !== null;

describe('the rail', () => {
  it.each(['tv', 'desktop'] as const)(
    'the %s: the years first, then a language’s entries, the countries under the open one, the providers’ last',
    async (uiMode) => {
      const b = await start(answered(), { uiMode });
      expect(railNames(b)).toEqual([
        'Films 2026',
        'Top rated',
        'Arabic · Action',
        'French · Comedy',
        WAY,
      ]);
      expect(b.heading()).toBe('Films 2026 · 30 films');
      await click(row(b, 'Arabic · Action'));
      expect(railNames(b).slice(2, 5)).toEqual(['Arabic · Action', 'Egypt', 'Morocco']);
      await click(row(b, 'Egypt'));
      expect(b.heading()).toBe('Arabic · Action · Egypt · 2 films');
    },
  );

  it('the phone: the entries are the chips, in French; the Fold: behind the open one’s key', async () => {
    const salon = answered();
    const b = await start(salon, { uiMode: 'touch', locale: 'fr-FR' });
    expect(b.button('Films 2026').getAttribute('aria-current')).toBe('true');
    await click(b.button('Arabe · Action'));
    expect(b.heading()).toBe('Arabe · Action · 30 films');
    expect(b.button(liveFr['live.salon.to.provider.short'])).toBeDefined();
    stopBrowses();
    const fold = await start(answered(), { uiMode: 'touch', viewport: FOLD });
    const key = [...fold.host.querySelectorAll('button')].find((each) =>
      plain(each.textContent).startsWith('Films 2026'),
    );
    await click(key as HTMLElement);
    expect(fold.rows().map(nameOn)).toContain('French · Comedy');
  });

  it.each(['tv', 'desktop'] as const)(
    'the %s: Left opens the languages, as in Live TV; from a year, the first entry of one',
    async (uiMode) => {
      const salon = answered();
      const b = await start(salon, { uiMode });
      await press(b, 'left');
      expect(b.focused()).toBe('rail');
      await press(b, 'left');
      expect(b.focused()).toBe('languages-list');
      expect(salon.asked).toHaveLength(1);
      await press(b, 'down', 'right');
      expect(b.focused()).toBe('rail');
      expect(railNames(b)[b.index() ?? -1]).toBe('French · Comedy');
      expect(salon.asked[1]).toBe('movie/fr/comedy');
      await press(b, 'left');
      b.press('back');
      await settle();
      expect([b.focused(), railNames(b)[b.index() ?? -1]]).toEqual(['rail', 'French · Comedy']);
    },
  );

  it('Series: its own entries, by its own words', async () => {
    const salon = fakeSalonTitles(railOf([titlesEntry('series/ar/ramadan', 1)]));
    salon.setTitles('series/ar/ramadan', titlesOf([cardFor(show('1'))]));
    const b = await start(salon, { sections: [SERIES] });
    expect(railNames(b)).toEqual(['Arabic · Ramadan', WAY]);
    expect(b.heading()).toBe('Arabic · Ramadan · 1 series');
  });

  it('one title is one card, whichever accounts have it; Favourites are first, each once', async () => {
    const all = accounts();
    all.stars.set([starsOf(...cardFor(sharedFilm(MONDAY, 90), [MONDAY, BACKUP]).sources)]);
    const salon = answered();
    const b = await start(salon, {}, all);
    expect(railNames(b)[0]).toBe('Favourites');
    expect(b.heading()).toBe('Films 2026 · 30 films');
    await click(row(b, 'Favourites'));
    expect(b.heading()).toBe('Favourites · 1 film');
  });

  it('a chunk that didn’t load, or the household’s choice: the providers’ lists, as before', async () => {
    const before = await startBrowse({ accounts: accounts() });
    expect(railNames(before)).toEqual(['Westerns', 'Dramas']);
    stopBrowses();
    const salon = answered();
    salon.view.mockReturnValue('provider');
    const b = await start(salon);
    expect(railNames(b)).toEqual([BACK, 'Westerns', 'Dramas']);
  });

  it('a route of a provider’s category opens the entry that has it (ADR-0020 §12.2)', async () => {
    const b = await start(answered(), { root: '/movies' });
    await b.open(`/movies/c/${String(BACKUP.from + 2)}?acc=${BACKUP.id}`);
    expect(b.heading()).toBe('French · Comedy · 30 films');
  });
});

describe('the providers’ list, one step away', () => {
  it('there and back, each where it was left', async () => {
    const salon = answered();
    const b = await start(salon);
    await click(row(b, 'French · Comedy'));
    expect(salon.sections.now).toBe(1);
    await click(row(b, WAY));
    // The home server prepares an index for Salon's categories alone.
    expect(salon.sections.now).toBe(0);
    expect(railNames(b)).toEqual([BACK, 'Westerns', 'Dramas']);
    expect(b.heading()).toBe('Westerns · 3 films');
    await click(row(b, 'Dramas'));
    await click(row(b, BACK));
    expect(b.heading()).toBe('French · Comedy · 30 films');
    await click(row(b, WAY));
    expect(b.heading()).toBe('Dramas · 3 films');
  });

  it('the TV: OK alone opens it, and the focus is in the new list, never in the header', async () => {
    const b = await start(answered(), { uiMode: 'tv' });
    expect(b.focused()).toMatch(/^grid-/);
    await press(b, 'left', 'down', 'down', 'down');
    await rested(b);
    await press(b, 'down');
    await rested(b);
    expect(railNames(b)[b.index() ?? -1]).toBe(WAY);
    expect(wall(b)).toContain(`${WAY}${liveEn['live.salon.way']}`);
    // Right goes to the films that are there.
    await press(b, 'right');
    expect(b.focused()).toMatch(/^grid-/);
    expect(railNames(b)[0]).toBe('Films 2026');
    await press(b, 'left', 'down', 'ok');
    expect(railNames(b)).toEqual([BACK, 'Westerns', 'Dramas']);
    expect(b.focused()).toMatch(/^grid-/);
    await press(b, 'left', 'up', 'ok');
    expect(railNames(b)[0]).toBe('Films 2026');
    expect(b.heading()).toBe('French · Comedy · 30 films');
    expect(b.focused()).toMatch(/^grid-/);
  });
});

describe('an entry that still gets cards', () => {
  const coming = titlesOf(FILMS, { read: 2, lists: 9, rest: 'below' });

  it('“and more”, how far it is, and no Sort: an order over a part would move the cards', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', coming);
    const b = await start(salon);
    expect(b.heading()).toBe('Films 2026 · 30 films and more');
    expect(main(b)).toContain('Lists read: 2 of 9');
    expect(hasSort(b)).toBe(false);
    salon.setTitles('movie/all/2026', titlesOf(FILMS));
    await settle();
    expect(b.heading()).toBe('Films 2026 · 30 films');
    expect(b.select('Sort').textContent).toContain(browseEn['browse.salon.order']);
  });

  it('what the home server gives has no number of lists to say', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf(FILMS, { read: 0, lists: 3, rest: 'below' }));
    const b = await start(salon);
    expect(b.heading()).toBe('Films 2026 · 30 films and more');
    expect(main(b)).not.toContain('Lists read');
  });

  it('the device’s bound: how many are here, and where the others are', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf(FILMS, { read: 4, lists: 9, rest: 'over' }));
    const b = await start(salon);
    expect(main(b)).toContain(browseEn['browse.movie.over']('30'));
  });

  it('nothing yet and something on its way: it loads, and says nothing of being empty', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf([], { read: 1, lists: 9, rest: 'coming' }));
    const b = await start(salon);
    expect(b.heading()).toBe('Films 2026');
    expect(main(b)).not.toContain(browseEn['browse.salon.empty.year']('2026'));
  });

  it('the person going down is told to the core, which asks for the next ones', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', coming);
    const b = await start(salon, { uiMode: 'tv' });
    await press(b, 'right', 'down', 'down');
    expect(Math.max(...salon.kept)).toBeGreaterThan(12);
    while (b.focused() !== 'rail') await press(b, 'left');
    expect(salon.settled).toHaveBeenCalled();
    expect(salon.kept[salon.kept.length - 1]).toBe(0);
  });

  it('the TV: “and more” on the wall and in the position pill, no Sort in the sheet; then all of it', async () => {
    const many = filmsOf(MONDAY, 600).map((item) => cardFor(item));
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf(many, { read: 2, lists: 9, rest: 'below' }));
    const b = await start(salon, { uiMode: 'tv' });
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual(['hide']);
    b.press('down');
    pass(b, dom, 2_000, 'down');
    expect(b.text()).toContain(`${String((b.index() ?? 0) + 1)} of 600 and more`);
    b.press('down', 'up');
    // As the source of the keys does.
    document.documentElement.removeAttribute(KEY_REPEAT_ATTRIBUTE);
    b.press('back');
    sync(() => b.clock.advance(200));
    expect(wall(b)).toContain('600 films and more');
    salon.setTitles('movie/all/2026', titlesOf(many));
    await settle();
    expect(wall(b)).toMatch(/600 films$/);
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual(['sort', 'hide']);
  });

  it('Sort once it is whole: by name; another entry is in Salon’s order again', async () => {
    const salon = answered();
    const b = await start(salon);
    const titles = (): string[] => b.posters().slice(0, 2).map(nameOn);
    expect(titles()[0]).toContain('Shared 90');
    await click(b.select('Sort'));
    await click(b.button('A–Z'));
    expect(titles()[0]).toContain('Film 1 of');
    await click(row(b, 'French · Comedy'));
    expect(b.select('Sort').textContent).toContain(browseEn['browse.salon.order']);
    expect(titles()[0]).toContain('Shared 90');
  });
});

describe('the genres under a year', () => {
  const FIRST = ['Films 2026', 'Action', 'Comedy', 'Top rated'];
  const counted = (): FakeSalonTitles => {
    const salon = answered();
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    salon.setTitles('movie/all/2026/action', titlesOf(FILMS.slice(0, 4)));
    salon.setTitles('movie/all/2026/comedy', titlesOf([]));
    return salon;
  };

  it('they come once counted; one opens its own films, whole by its name, and the year is a step back', async () => {
    const salon = answered();
    const b = await start(salon, { uiMode: 'desktop' });
    expect(railNames(b).slice(0, 2)).toEqual(['Films 2026', 'Top rated']);
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    await settle();
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
    salon.setTitles('movie/all/2026/action', titlesOf(FILMS.slice(0, 4)));
    await click(row(b, 'Action'));
    expect(salon.asked.slice(-1)).toEqual(['movie/all/2026/action']);
    expect(b.heading()).toBe('Films 2026 · Action · 4 films');
    // Its own answer names no genre: the others stay beside it.
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
    await click(row(b, 'Films 2026'));
    expect(b.heading()).toBe('Films 2026 · 30 films');
    // Another entry has none of them, and the year finds them again at once.
    await click(row(b, 'Top rated'));
    expect(railNames(b).slice(0, 2)).toEqual(['Films 2026', 'Top rated']);
    await click(row(b, 'Films 2026'));
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
  });

  it('the TV, keys alone: Down to a genre, and one without a film says so', async () => {
    const b = await start(counted(), { uiMode: 'tv' });
    await press(b, 'left', 'down');
    await rested(b);
    expect(b.heading()).toBe('Films 2026 · Action · 4 films');
    await press(b, 'down');
    await rested(b);
    expect(b.heading()).toBe('Films 2026 · Comedy · 0 films');
    expect(main(b)).toContain(browseEn['browse.salon.empty']);
    expect(main(b)).not.toContain('No films from 2026 yet.');
  });

  it('the TV: those that come late don’t push down the row that one is on', async () => {
    const salon = answered();
    const b = await start(salon, { uiMode: 'tv' });
    await press(b, 'left', 'down');
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    await settle();
    expect(railNames(b).slice(0, 2)).toEqual(['Films 2026', 'Top rated']);
    // Back on the year before the other one opens: they come.
    await press(b, 'up');
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
  });

  /** The accounts still answer: other entries are on their way. */
  const early = async (uiMode: 'tv' | 'desktop'): Promise<[FakeSalonTitles, Browse]> => {
    const salon = answered();
    salon.setRail(railOf(ENTRIES, { settled: false, waiting: [BACKUP] }));
    const b = await start(salon, { uiMode });
    b.clock.advance(SLOW_MS);
    await settle();
    return [salon, b];
  };

  it('the TV: a late answer in the same visit, while the rail still fills: the focus stays on the year', async () => {
    const [salon, b] = await early('tv');
    await press(b, 'left');
    const other = titlesEntry('movie/en/action', 5);
    salon.setRail(
      railOf([YEAR, other, TOP, ACTION, COMEDY], { settled: false, waiting: [BACKUP] }),
    );
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    await settle();
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
    expect(plain(b.host.querySelector('main nav .is-focused')?.textContent)).toBe('Films 2026');
    await press(b, 'down');
    await rested(b);
    expect(b.heading()).toContain('Films 2026 · Action');
  });

  it('a late answer under the mouse waits, and comes once it has left', async () => {
    const [salon, b] = await early('desktop');
    const nav = b.host.querySelector('main nav');
    const mouse = (type: string): void =>
      sync(() => void nav?.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' })));
    mouse('pointerenter');
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    await settle();
    expect(railNames(b)).not.toContain('Action');
    mouse('pointerleave');
    await settle();
    expect(railNames(b).slice(0, 4)).toEqual(FIRST);
  });

  it('a genre when the home server is away says what is missing', async () => {
    const salon = counted();
    const error = appError('COMPANION_UNAVAILABLE', 'search');
    salon.setTitles('movie/all/2026/action', { s: 'failed', accountId: MONDAY.id, error });
    const b = await start(salon, { uiMode: 'desktop' });
    await click(row(b, 'Action'));
    expect(main(b)).toContain('Couldn’t load Films 2026 · Action');
    expect(main(b)).toContain(browseEn['browse.salon.away']);
  });
});

describe('an entry without a film', () => {
  it('a year says so, and nothing goes on', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf([]));
    const b = await start(salon);
    expect(b.heading()).toBe('Films 2026 · 0 films');
    expect(main(b)).toContain('No films from 2026 yet.');
    expect(hasSort(b)).toBe(false);
    await click(row(b, 'French · Comedy'));
    salon.setTitles('movie/fr/comedy', titlesOf([]));
    await settle();
    expect(main(b)).toContain(browseEn['browse.salon.empty']);
  });

  it('an account that didn’t answer: which one, and Try again', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', titlesOf([], {}, [note(BACKUP)]));
    const b = await start(salon);
    expect(main(b)).toContain('No answer from: Backup.');
    await click(b.button(browseEn['browse.retry']));
    expect(salon.retryTitles).toHaveBeenCalled();
  });

  it('one that needs the home server says what is missing, and the others are a step away', async () => {
    const salon = answered();
    const error = appError('COMPANION_UNAVAILABLE', 'search');
    salon.setTitles('movie/all/top', { s: 'failed', accountId: MONDAY.id, error });
    const b = await start(salon, { uiMode: 'tv' });
    await press(b, 'left', 'down');
    await rested(b);
    expect(main(b)).toContain('Couldn’t load Top rated');
    expect(main(b)).toContain(browseEn['browse.salon.away']);
    expect(main(b)).not.toContain('Trial Monday');
    await press(b, 'right', 'ok');
    expect(salon.retryTitles).toHaveBeenCalledOnce();
    await press(b, 'left', 'down');
    await rested(b);
    expect(b.heading()).toBe('Arabic · Action · 30 films');
  });

  it('a provider’s failure: the account’s, by its name', async () => {
    const salon = answered();
    const { error } = fail('PROVIDER_DOWN', 'load-category');
    salon.setTitles('movie/fr/comedy', { s: 'failed', accountId: BACKUP.id, error });
    const b = await start(salon);
    await click(row(b, 'French · Comedy'));
    expect(main(b)).toContain('Couldn’t load French · Comedy');
  });
});

describe('a rail without rows', () => {
  it.each(['tv', 'touch'] as const)(
    'the %s: silent for long, it says so, and the providers’ list is a key',
    async (uiMode) => {
      const b = await start(fakeSalonTitles(), { uiMode });
      expect(main(b)).not.toContain(liveEn['live.late']);
      b.clock.advance(SLOW_MS);
      await settle();
      expect(main(b)).toContain(liveEn['live.late']);
      await click(b.button(WAY));
      expect(b.heading()).toBe('Westerns · 3 films');
    },
  );

  it('nobody answered: the failure, and Try again asks', async () => {
    const salon = fakeSalonTitles();
    const b = await start(salon);
    const { error } = fail('PROVIDER_DOWN', 'load-categories');
    salon.setRail({ s: 'failed', accountId: MONDAY.id, error });
    await settle();
    expect(main(b)).toContain(browseEn['browse.movie.failed']);
    expect(b.button(WAY)).toBeDefined();
    await click(b.button(browseEn['browse.retry']));
    expect(salon.retryRail).toHaveBeenCalledOnce();
  });

  it('“no categories are shown” only once all have answered', async () => {
    const salon = fakeSalonTitles(railOf([], { waiting: [SPARE] }));
    const b = await start(salon);
    expect(main(b)).not.toContain(browseEn['browse.hidden']);
    salon.setRail(railOf([], { notes: [note(SPARE)] }));
    await settle();
    expect(main(b)).not.toContain(browseEn['browse.hidden']);
  });
});

describe('Hide (AC12)', () => {
  it('the open entry, by the title line’s ⋯: off the rail, by its name, and the next one opens', async () => {
    const salon = answered();
    const b = await start(salon, { uiMode: 'touch' });
    await click(b.button('Arabic · Action'));
    await b.more(languagesEn['languages.options.hide']);
    expect(salon.hide).toHaveBeenCalledExactlyOnceWith('movie/ar/action');
    salon.setRail(railOf([YEAR, TOP, COMEDY]));
    await settle();
    expect(b.heading()).toBe('French · Comedy · 30 films');
    expect(plain(b.text())).toContain('Arabic · Action is off the list. Its titles stay');
  });

  it('an entry whose genre or country is open: the next entry opens, not one further down', async () => {
    const salon = answered();
    salon.setTitles('movie/all/2026', yearOf(FILMS, genres('action', 'comedy')));
    const b = await start(salon, { uiMode: 'desktop' });
    await click(row(b, 'Comedy'));
    salon.setRail(railOf([TOP, ACTION, COMEDY]));
    await settle();
    expect(b.heading()).toBe('Top rated · 30 films');
    await click(row(b, 'Arabic · Action'));
    await click(row(b, 'Egypt'));
    salon.setRail(railOf([TOP, COMEDY]));
    await settle();
    expect(b.heading()).toBe('French · Comedy · 30 films');
  });
});

describe('from a film and back', () => {
  it('Back finds the entry and the poster as they were left (05 §5.5)', async () => {
    const salon = answered();
    const opens = vi.fn<ItemOpener['open']>((pages) => pages.navigate('/settings/languages'));
    const b = await start(salon, { uiMode: 'tv', details: { open: opens } });
    await press(b, 'left', 'down', 'down', 'down');
    await rested(b);
    await press(b, 'right', 'down', 'right');
    const at = [b.focused(), b.index()];
    expect(at[1]).toBe(7);
    await press(b, 'ok');
    // The film with the list of the entry, for Next film.
    const [, item, , list] = opens.mock.lastCall ?? [];
    expect(item?.title).toBe('Film 7 of Trial Monday');
    expect([list?.index, list?.entries.length]).toEqual([7, 30]);
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect(b.heading()).toBe('French · Comedy · 30 films');
    expect([b.focused(), b.index()]).toEqual(at);
  });

  it('the cards that leave and come back: the focus is on the same poster', async () => {
    const salon = answered();
    const b = await start(salon, { uiMode: 'tv' });
    await press(b, 'right', 'down', 'right');
    const at = [b.focused(), b.index()];
    salon.setTitles('movie/all/2026', { s: 'loading' });
    await settle();
    salon.setTitles('movie/all/2026', titlesOf(FILMS));
    await settle();
    expect([b.focused(), b.index()]).toEqual(at);
  });

  it('a favourite of another account opens in its own page', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(BACKUP, sharedFilm(BACKUP, 5)))]);
    const opens = vi.fn<ItemOpener['open']>(() => true);
    const b = await start(answered(), { details: { open: opens }, sections: [MOVIES] }, all);
    await click(row(b, 'Favourites'));
    await click(b.posters()[0] as HTMLElement);
    expect(opens.mock.lastCall?.[2]).toBe(BACKUP.id);
  });
});
