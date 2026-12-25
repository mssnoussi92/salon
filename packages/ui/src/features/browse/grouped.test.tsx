// Movies and Series across the accounts on screen (US-69 AC3, AC7, AC8, AC10; ADR-0020 §11, §12.2;
// 05 §4.7, §4.16), through the real shell, engine and virtualiser: one rail, one account's grid, the
// source switch with keys, a mouse and touch, what the address says, the accounts left out, a source
// that fails, the phone's lines, and one account's screen as before, in English and French.
import type { GroupedRail } from '@salon/core/app';
import { fail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { languagesEn } from '../languages/messages.en.ts';
import { liveEn } from '../live/messages.en.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import {
  BACKUP,
  fakeTitles,
  favourite,
  filmOf,
  filmsOf,
  group,
  member,
  MONDAY,
  note,
  railSoFar,
  SPARE,
  together,
  type FakeTitles,
  type Together,
} from './grouped.test-support.ts';
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import { browseFr } from './messages.fr.ts';
import {
  cached,
  categories,
  deferred,
  fakeCatalogue,
  films,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type BrowseOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

const ACTION = group('Action', { n: 1, in: [MONDAY, BACKUP, SPARE] });
const DRAMA = group('Drama', { n: 2, in: [MONDAY] });
const WESTERNS = group('Westerns', { n: 3, in: [BACKUP] });
const RAIL: GroupedRail = { groups: [ACTION, DRAMA, WESTERNS], notes: [] };

/** Every list answered: two films from the account in use, three from Backup, four from Spare. */
function answering(rail: GroupedRail = RAIL): Together {
  const titles = fakeTitles();
  titles.rail.mockResolvedValue(rail);
  give(titles);
  return together({ titles });
}

function give(titles: FakeTitles): void {
  const saved = [MONDAY, BACKUP, SPARE];
  titles.items.mockImplementation((of) => {
    const at = saved.findIndex(({ id }) => id === of.accountId);
    return Promise.resolve(filmsOf(saved[at] ?? MONDAY, at + 2));
  });
}

const start = (all: Together, options: BrowseOptions = {}): Promise<Browse> =>
  startBrowse({ ...options, accounts: all });

/** Bidi isolates are for the eye only. */
const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '');
const main = (b: Browse): string => plain(b.host.querySelector('main')?.textContent);
const heading = (b: Browse): string => plain(b.host.querySelector('main h1')?.textContent);
const railNames = (b: Browse): string[] =>
  [...b.host.querySelectorAll('main nav [data-focus-index]')].map((row) => plain(row.textContent));
const posters = (b: Browse): string[] =>
  b.posters().map((poster) => poster.querySelector('[dir="auto"]')?.textContent ?? '');
const statuses = (b: Browse): string[] =>
  [...b.host.querySelectorAll('main [role="status"] p, main p[role="status"]')].map((each) =>
    plain(each.textContent),
  );
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const choices = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="menu"] button'),
];
const lastRoute = (b: Browse): string | undefined => b.writes[b.writes.length - 1];

/** "From: Backup ▾", when the toolbar has it. */
const findSwitch = (b: Browse, label = browseEn['browse.source']): HTMLButtonElement | undefined =>
  [...b.host.querySelectorAll<HTMLButtonElement>('main button[aria-haspopup="menu"]')].find(
    (button) => plain(button.textContent).startsWith(label),
  );
function sourceSwitch(b: Browse, label?: string): HTMLButtonElement {
  const found = findSwitch(b, label);
  if (found === undefined) throw new Error('no source switch');
  return found;
}

/** What the closed switch says: its label and its value. */
const shownIn = (b: Browse, label?: string): string =>
  plain(sourceSwitch(b, label).textContent).replace(/\s?:\s?/, ': ');

/** Opens the switch with a click and chooses its `n`th row. */
async function choose(b: Browse, n: number, label?: string): Promise<void> {
  sync(() => sourceSwitch(b, label).click());
  sync(() => choices()[n]?.click());
  await settle();
}

/** The phone's layout: under 600 wide. */
const phone = (): void =>
  void vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

describe('TV and desktop', () => {
  it('one rail over the accounts, the account in use’s films, and the switch in the toolbar', async () => {
    const b = await start(answering(), { uiMode: 'tv' });
    expect(railNames(b)).toEqual(['Action', 'Drama', 'Westerns']);
    expect(heading(b)).toBe('Action · 2 films');
    expect(posters(b)).toEqual(['Film 1 of Trial Monday', 'Film 2 of Trial Monday']);
    const from = sourceSwitch(b);
    expect(shownIn(b)).toBe('From: Trial Monday');
    expect(plain(from.getAttribute('aria-label'))).toBe(
      'Source: Trial Monday. 3 sources for this category.',
    );
    expect(from.getAttribute('aria-expanded')).toBe('false');
    expect(lastRoute(b)).toBe('#/movies/c/1001');
    expect(b.catalogue.categories).not.toHaveBeenCalled();
    expect(b.catalogue.items).not.toHaveBeenCalled();
  });

  it('by keys: Up from the grid is the switch, OK opens it on the source shown, another opens its films', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv' });
    b.press('ok');
    await settle();
    b.press('up');
    expect(b.focused()).toBe('source');
    b.press('ok');
    await settle();
    expect(plain(dialog()?.textContent)).toContain(browseEn['browse.source.title']);
    expect(choices().map((each) => plain(each.textContent))).toEqual([
      'Trial Monday',
      'Backup',
      'Spare',
    ]);
    expect(choices().map((each) => each.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(choices()[0]);
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    b.press('down');
    b.press('ok');
    await settle();
    // The list on screen went first, and the focus stays on the switch.
    expect(dialog()).toBeNull();
    expect(b.posters()).toEqual([]);
    expect(b.focused()).toBe('source');
    sync(() => b.clock.advance(500));
    expect(main(b)).toContain('Loading Action from “Backup”…');
    answer.resolve(filmsOf(BACKUP, 3));
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Backup');
    expect(b.focused()).toBe('source');
    expect(shownIn(b)).toBe('From: Backup');
    expect(lastRoute(b)).toBe(`#/movies/c/2001?acc=${BACKUP.id}`);
    // Down is its first film.
    b.press('down');
    expect(b.index()).toBe(0);
    expect(b.focused()).toContain('grid-');
  });

  it('Back in the open switch changes nothing', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv' });
    sync(() => sourceSwitch(b).click());
    b.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(all.titles.items).toHaveBeenCalledOnce();
  });

  it('on the TV’s stage: 300 ms after the key is up; Right opens it at once and goes in (UI-21)', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv', tvStage: true });
    const { items } = all.titles;
    items.mockClear();
    b.press('down');
    b.clock.advance(999);
    expect(items).not.toHaveBeenCalled();
    b.press('down', 'up');
    b.clock.advance(299);
    expect(items).not.toHaveBeenCalled();
    b.clock.advance(1);
    expect(items).toHaveBeenCalledOnce();
    await settle();
    expect(heading(b)).toContain('Drama');
    b.press('down');
    b.press('down', 'up');
    b.press('right');
    await settle();
    expect(heading(b)).toContain('Westerns');
    expect(b.focused()).toContain('grid');
  });

  it('an account with two categories in the entry: the rows and the closed switch say which', async () => {
    const twice = group('Action', [
      member(MONDAY, 1, 'Action'),
      member(SPARE, 1, 'Action'),
      member(SPARE, 9, 'FR | Action'),
    ]);
    const b = await start(answering({ groups: [twice], notes: [] }));
    sync(() => sourceSwitch(b).click());
    expect(choices().map((each) => plain(each.textContent))).toEqual([
      'Trial Monday',
      'Spare · Action',
      'Spare · FR | Action',
    ]);
    sync(() => choices()[2]?.click());
    await settle();
    expect(shownIn(b)).toBe('From: Spare · FR | Action');
    expect(lastRoute(b)).toBe(`#/movies/c/3009?acc=${SPARE.id}`);
  });

  it('one source: nothing to choose; named in plain words when it is another account’s', async () => {
    const b = await start(answering());
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(heading(b)).toBe('Drama · 2 films');
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).not.toContain('From:');
    sync(() => b.rows()[2]?.click());
    await settle();
    expect(heading(b)).toBe('Westerns · 3 films');
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).toContain('From: Backup');
  });

  it('⋯ hides the entry on every account that has it; the next one opens', async () => {
    const all = answering();
    const b = await start(all);
    sync(() => b.button(languagesEn['languages.options']).click());
    await settle();
    all.titles.hide.mockImplementation(() => {
      all.titles.rail.mockResolvedValue({ groups: [DRAMA, WESTERNS], notes: [] });
      return Promise.resolve();
    });
    sync(() => b.button(languagesEn['languages.options.hide']).click());
    await settle();
    expect(all.titles.hide).toHaveBeenCalledExactlyOnceWith(ACTION);
    expect(railNames(b)).toEqual(['Drama', 'Westerns']);
    expect(heading(b)).toBe('Drama · 2 films');
  });

  it('another film’s page and Back: the source, the place, the address', async () => {
    const all = answering();
    const b = await start(all, {
      details: { open: (shell) => shell.navigate('/settings/languages') },
    });
    await choose(b, 2);
    expect(posters(b)).toHaveLength(4);
    sync(() => b.posters()[3]?.click());
    await settle();
    expect(lastRoute(b)).toBe('#/settings/languages');
    b.press('back');
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Spare');
    expect(b.index()).toBe(3);
    expect(lastRoute(b)).toBe(`#/movies/c/3001?acc=${SPARE.id}`);
  });

  it('Series does the same, at its own address', async () => {
    const all = answering();
    const b = await start(all, { sections: [SERIES], uiMode: 'tv' });
    await choose(b, 1);
    expect(heading(b)).toBe('Action · 3 series');
    expect(lastRoute(b)).toBe(`#/series/c/2001?acc=${BACKUP.id}`);
  });

  it('Favourites first, every library’s, with no source to choose', async () => {
    const all = answering();
    all.titles.favourites.mockResolvedValue([
      favourite(BACKUP, filmOf(BACKUP, 1, { id: '7' })),
      favourite(MONDAY, filmOf(MONDAY, 1, { id: '7' })),
    ]);
    const b = await start(all);
    expect(railNames(b)[0]).toContain(browseEn['browse.favourites']);
    expect(posters(b)).toEqual(['Film 1 of Backup', 'Film 1 of Trial Monday']);
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).not.toContain('From:');
    expect(all.titles.items).not.toHaveBeenCalled();
  });
});

describe('a desktop window too narrow for one line', () => {
  /** The rail fits (900 wide), the toolbar's line doesn't (1,280). */
  const narrow = (): void =>
    void vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query === '(min-width: 900px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

  it('by keys: Up from the grid is the switch, then ⋯ over it, then the header; Right is Sort ▾', async () => {
    narrow();
    const b = await start(answering());
    b.press('ok');
    await settle();
    expect(b.index()).toBe(0);
    b.press('up');
    expect(b.focused()).toBe('source');
    b.press('right');
    expect(b.focused()).toBe('sort');
    b.press('up');
    expect(b.focused()).toBe('options');
    b.press('down');
    expect(b.focused()).toBe('sort');
    b.press('left');
    b.press('left');
    expect(b.focused()).toBe('rail');
  });

  it('while others are read, the one source already has its place', async () => {
    narrow();
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    const whole = deferred<GroupedRail>();
    all.titles.rail.mockReturnValue(whole.promise);
    const b = await start(all);
    railSoFar(all.titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    await settle();
    expect(main(b)).toContain('From: Trial Monday');
    whole.resolve(RAIL);
    await settle();
    expect(shownIn(b)).toBe('From: Trial Monday');
  });

  it('one account chosen: the toolbar as before, on one line', async () => {
    narrow();
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached(films(4)));
    const all = answering();
    all.grouped.set(false);
    const b = await start(all, { catalogue });
    b.press('ok');
    await settle();
    b.press('up');
    expect(b.focused()).toBe('sort');
    b.press('up');
    expect(b.focused()).not.toBe('options');
  });
});

describe('routes (§12.2)', () => {
  it('/movies/c/:catId?acc= opens that account’s category in its entry', async () => {
    const all = answering();
    const b = await start(all, { root: '/home' });
    await b.open(`/movies/c/3001?acc=${SPARE.id}`);
    expect(heading(b)).toBe('Action · 4 films');
    expect(shownIn(b)).toBe('From: Spare');
    expect(lastRoute(b)).toBe(`#/movies/c/3001?acc=${SPARE.id}`);
    expect(b.focused()).toContain('grid-');
  });
});

describe('accounts that are slow, or down (AC10)', () => {
  it('the foot says others are still read, then who didn’t answer; the grid stays as it was', async () => {
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    const whole = deferred<GroupedRail>();
    all.titles.rail.mockReturnValue(whole.promise);
    const b = await start(all);
    railSoFar(all.titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    await settle();
    sync(() => b.clock.advance(500));
    expect(statuses(b)).toEqual([liveEn['live.awaiting']]);
    expect(findSwitch(b)).toBeUndefined();
    const before = b.posters();
    whole.resolve({
      groups: [group('Action', { n: 1, in: [MONDAY, BACKUP] }), WESTERNS],
      notes: [note(SPARE)],
    });
    await settle();
    expect(statuses(b)).toEqual(['“Spare” didn’t answer.']);
    expect(railNames(b)).toEqual(['Action', 'Westerns']);
    expect(b.posters()).toEqual(before);
    expect(shownIn(b)).toBe('From: Trial Monday');
    expect(all.titles.items).toHaveBeenCalledOnce();
  });

  it('the account in use late: the open switch is on the one on screen, and OK there changes nothing', async () => {
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    const whole = deferred<GroupedRail>();
    all.titles.rail.mockReturnValue(whole.promise);
    const b = await start(all, { uiMode: 'tv' });
    railSoFar(all.titles, { groups: [group('Action', { n: 1, in: [BACKUP] })], notes: [] });
    sync(() => b.clock.advance(PARTIAL_WAIT_MS));
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Backup');
    whole.resolve(RAIL);
    await settle();
    expect(shownIn(b)).toBe('From: Backup');
    b.press('ok');
    await settle();
    b.press('up');
    expect(b.focused()).toBe('source');
    b.press('ok');
    await settle();
    expect(choices().map((each) => plain(each.textContent))).toEqual([
      'Trial Monday',
      'Backup',
      'Spare',
    ]);
    expect(choices().map((each) => each.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(document.activeElement).toBe(choices()[1]);
    b.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(shownIn(b)).toBe('From: Backup');
    expect(posters(b)[0]).toBe('Film 1 of Backup');
    expect(all.titles.items).toHaveBeenCalledOnce();
  });

  it('a source that fails is named, about its account, and the switch still opens another', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv' });
    all.titles.items.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    await choose(b, 1);
    expect(shownIn(b)).toBe('From: Backup');
    expect(main(b)).toContain('Couldn’t load Action from “Backup”');
    await choose(b, 2);
    expect(posters(b)[0]).toBe('Film 1 of Spare');
    all.titles.items.mockRejectedValueOnce(fail('AUTH_REFUSED', 'load-category'));
    await choose(b, 1);
    // The condition's own title: the toolbar names the account, and the panel's actions are its own.
    expect(shownIn(b)).toBe('From: Backup');
    sync(() => b.button(labelFor('replace')).click());
    await settle();
    expect(lastRoute(b)).toBe(`#/accounts/${BACKUP.id}/replace`);
  });

  it('Try again reads the same source again', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv' });
    all.titles.items.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    await choose(b, 1);
    sync(() => b.button(labelFor('retry')).click());
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Backup');
  });

  it('no category list came: the panel in place of the screen, about the first account', async () => {
    const all = together({ titles: fakeTitles() });
    all.titles.rail.mockRejectedValue(fail('PROVIDER_DOWN', 'load-categories'));
    const b = await start(all);
    expect(b.host.querySelector('main nav')).toBeNull();
    expect(main(b)).toContain(browseEn['browse.movie.failed']);
    expect(main(b)).toContain('From “Trial Monday”');
    all.titles.rail.mockResolvedValue(RAIL);
    give(all.titles);
    sync(() => b.button(labelFor('retry')).click());
    await settle();
    expect(railNames(b)).toHaveLength(3);
    expect(main(b)).not.toContain('From “');
  });
});

describe('touch', () => {
  it('the switch under Category ▾; its sources in a sheet; a tap opens another', async () => {
    phone();
    const b = await start(answering(), { uiMode: 'touch' });
    expect(shownIn(b)).toBe('From: Trial Monday');
    sync(() => sourceSwitch(b).click());
    await settle();
    expect(plain(dialog()?.textContent)).toContain(browseEn['browse.source.title']);
    sync(() => choices()[1]?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(posters(b)[0]).toBe('Film 1 of Backup');
  });

  it('while others are read, one source already has its line, and keeps it until another entry opens', async () => {
    phone();
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    const whole = deferred<GroupedRail>();
    all.titles.rail.mockReturnValue(whole.promise);
    const b = await start(all, { uiMode: 'touch' });
    railSoFar(all.titles, { groups: [DRAMA, group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    await settle();
    expect(main(b)).toContain('From: Trial Monday');
    whole.resolve({ groups: [DRAMA, ACTION], notes: [] });
    await settle();
    expect(main(b)).toContain('From: Trial Monday');
    expect(findSwitch(b)).toBeUndefined();
    const open = async (name: string): Promise<void> => {
      sync(() => sourceSwitch(b, browseEn['browse.category']).click());
      await settle();
      sync(() => b.button(name).click());
      await settle();
    };
    await open('Action');
    expect(findSwitch(b)).toBeDefined();
    await open('Drama');
    expect(main(b)).not.toContain('From:');
  });
});

describe('one account’s screen (AC8)', () => {
  const own = (): ReturnType<typeof fakeCatalogue> => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached(films(4)));
    return catalogue;
  };

  it('one chosen in the view: today’s screen and requests, no source, the section’s address', async () => {
    const all = answering();
    all.view.set('one');
    all.grouped.set(false);
    const b = await start(all, { catalogue: own() });
    expect(railNames(b)).toEqual(['Category 1', 'Category 2']);
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).not.toContain('From');
    expect(all.titles.rail).not.toHaveBeenCalled();
    expect(all.titles.items).not.toHaveBeenCalled();
    expect(b.writes).toEqual(['#/movies']);
  });

  // The others expired, or are out: Live TV names the account left, so do Movies and Series.
  for (const [name, section] of [
    ['Movies', MOVIES],
    ['Series', SERIES],
  ] as const) {
    it(`one alone taking part under All accounts: ${name} says whose it is, in place, in every layout`, async () => {
      for (const uiMode of ['tv', 'desktop', 'touch'] as const) {
        if (uiMode === 'touch') phone();
        const all = answering();
        const b = await start(all, { uiMode, sections: [section], catalogue: own() });
        expect(main(b)).not.toContain('From “');
        sync(() => all.grouped.set(false));
        await settle();
        expect(main(b)).toContain('From “Trial Monday”');
        // The account chosen in the view: the chooser says which, no line here.
        sync(() => all.view.set('one'));
        expect(main(b)).not.toContain('From “');
        stopBrowses();
      }
    });
  }

  it('one alone taking part, none of its categories shown: named above the panel too', async () => {
    const all = answering();
    all.grouped.set(false);
    const catalogue = own();
    catalogue.categories.mockResolvedValue(cached([]));
    const b = await start(all, { locale: 'fr-FR', catalogue });
    expect(main(b)).toContain('Depuis «\u00a0Trial Monday\u00a0»');
    expect(main(b)).toContain(browseFr['browse.movie.none']);
  });

  it('chosen while the screen is open: in place, and back', async () => {
    const all = answering();
    const b = await start(all, { catalogue: own() });
    await choose(b, 1);
    sync(() => all.grouped.set(false));
    await settle();
    expect(railNames(b)).toEqual(['Category 1', 'Category 2']);
    expect(findSwitch(b)).toBeUndefined();
    expect(lastRoute(b)).toBe('#/movies');
    sync(() => all.grouped.set(true));
    await settle();
    expect(railNames(b)).toEqual(['Action', 'Drama', 'Westerns']);
  });

  it('one saved account writes no address of its own', async () => {
    const b = await startBrowse({ catalogue: own() });
    sync(() => b.rows()[1]?.click());
    await settle();
    expect(b.writes).toEqual(['#/movies']);
  });
});

describe('French', () => {
  it('the switch, its name, its title, the loading and the failure', async () => {
    const all = answering();
    const b = await start(all, { locale: 'fr-FR', uiMode: 'tv' });
    const from = sourceSwitch(b, 'Depuis');
    expect(shownIn(b, 'Depuis')).toBe('Depuis: Trial Monday');
    expect(plain(from.getAttribute('aria-label'))).toMatch(
      /^Source\s: Trial Monday\. 3 sources pour cette catégorie\.$/,
    );
    sync(() => from.click());
    expect(plain(dialog()?.textContent)).toContain(browseFr['browse.source.title']);
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    sync(() => choices()[1]?.click());
    await settle();
    sync(() => b.clock.advance(PARTIAL_WAIT_MS));
    expect(main(b)).toMatch(/Chargement de Action depuis «\sBackup\s»…/);
    answer.reject(fail('PROVIDER_DOWN', 'load-category'));
    await settle();
    expect(main(b)).toMatch(/Impossible de charger Action depuis «\sBackup\s»/);
  });
});
