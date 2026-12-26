// Movies and Series across the accounts on screen (US-69, US-71; ADR-0020 §11 to §13; 05 §4.7, §4.16),
// through the real shell, engine, virtualiser and cards (CORE-20): one rail, one card for each title,
// films that join a grid somebody looks at, with keys and a finger, From for an account that couldn't
// join, what the address says, and one account's screen as before, in English and French.
import type { GroupedRail } from '@salon/core/app';
import { fail, type ItemSummary } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, viewport, type Dom } from '../../virtual/test-support.tsx';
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
  MONDAY,
  note,
  other,
  railSoFar,
  sharedFilm,
  SPARE,
  starsOf,
  together,
  type FakeTitles,
  type SavedAccount,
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
  fakePrefs,
  films,
  plain,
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

const SAVED = [MONDAY, BACKUP, SPARE];

/** Two films of its own in the account in use, three in Backup, four in Spare, and one they all have. */
const listOf = (account: SavedAccount): ItemSummary[] => [
  ...filmsOf(account, SAVED.indexOf(account) + 2),
  sharedFilm(account, 90),
];

/** `maxCopies` 7: Spare's films don't fit with the others. */
function answering(rail: GroupedRail = RAIL, maxCopies = 10_000): Together {
  const titles = fakeTitles();
  titles.rail.mockResolvedValue(rail);
  give(titles);
  return together({ titles, maxCopies });
}
const crowded = (): Together => answering(RAIL, 7);

/** Every list answers, or as `by` says. */
function give(
  titles: FakeTitles,
  by: ReadonlyMap<SavedAccount, () => Promise<readonly ItemSummary[]>> = new Map(),
): void {
  titles.items.mockImplementation((of) => {
    const account = SAVED.find(({ id }) => id === of.accountId) ?? MONDAY;
    return by.get(account)?.() ?? Promise.resolve(listOf(account));
  });
}

const start = (all: Together, options: BrowseOptions = {}): Promise<Browse> =>
  startBrowse({ ...options, accounts: all });

/** The screen and the wall over it, which says the category, whose list it is and what loads. */
const main = (b: Browse): string => plain(b.host.textContent);
const heading = (b: Browse): string => b.heading();
const railNames = (b: Browse): string[] =>
  [...b.host.querySelectorAll('main nav [data-focus-index]')].map((row) => plain(row.textContent));
const posters = (b: Browse): string[] =>
  b
    .posters()
    // The TV's wall keeps the cells it doesn't need, hidden (virtual/DESIGN.md).
    .filter((poster) => poster.closest('[hidden]') === null)
    .map((poster) => poster.querySelector('[dir="auto"]')?.textContent ?? '');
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
  [...b.host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((button) =>
    plain(button.textContent).startsWith(label),
  );
function sourceSwitch(b: Browse, label?: string): HTMLButtonElement {
  const found = findSwitch(b, label);
  if (found === undefined) throw new Error('no source switch');
  return found;
}

/** What the closed switch says: its label and its value. */
const shownIn = (b: Browse, label?: string): string =>
  plain(sourceSwitch(b, label).textContent).replace(/\s?:\s?/g, ': ');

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
  it('one rail over the accounts, a film that all have once, and no From', async () => {
    for (const uiMode of ['tv', 'desktop'] as const) {
      const b = await start(answering(), { uiMode });
      expect(railNames(b)).toEqual(['Action', 'Drama', 'Westerns']);
      expect(heading(b)).toBe('Action · 10 films');
      expect(posters(b).filter((title) => title === 'Shared 90')).toHaveLength(1);
      expect(findSwitch(b)).toBeUndefined();
      expect(main(b)).not.toContain('From');
      expect(lastRoute(b)).toBe('#/movies/c/1001');
      expect(b.catalogue.categories).not.toHaveBeenCalled();
      expect(b.catalogue.items).not.toHaveBeenCalled();
      stopBrowses();
    }
  });

  it('by keys: Up from the grid is From, OK opens it on what is shown, the account apart opens its films', async () => {
    const all = crowded();
    const b = await start(all);
    expect(shownIn(b)).toBe('From: Together: Trial Monday, Backup');
    b.press('up');
    expect(b.focused()).toBe('wall/source');
    b.press('ok');
    await settle();
    expect(plain(dialog()?.textContent)).toContain(browseEn['browse.source.title']);
    expect(choices().map((each) => plain(each.textContent))).toEqual([
      'Together: Trial Monday, Backup',
      'Spare',
    ]);
    expect(choices().map((each) => each.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(document.activeElement).toBe(choices()[0]);
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    b.press('down');
    b.press('ok');
    await settle();
    // The list on screen went first, and the focus stays on the switch.
    expect(dialog()).toBeNull();
    expect(b.posters()).toEqual([]);
    expect(b.focused()).toBe('wall/source');
    sync(() => b.clock.advance(500));
    expect(main(b)).toContain('Loading Action from “Spare”…');
    answer.resolve(filmsOf(SPARE, 4));
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Spare');
    expect(b.focused()).toBe('wall/source');
    expect(shownIn(b)).toBe('From: Spare');
    expect(lastRoute(b)).toBe(`#/movies/c/3001?acc=${SPARE.id}`);
    // Down is its first film.
    b.press('down');
    expect(b.index()).toBe(0);
    expect(b.focused()).toContain('grid-');
  });

  it('the TV: From in the accounts’ sheet; the wall says what loads, then whose the films are (J3)', async () => {
    const all = crowded();
    const b = await start(all, { uiMode: 'tv' });
    const said = (): string => plain(b.wall()?.textContent);
    const from = () => b.choices()?.rows.find(({ id }) => id === 'from');
    expect(findSwitch(b)).toBeUndefined();
    expect(from()?.options?.map(({ label, chosen }) => [plain(label), chosen])).toEqual([
      ['Together: Trial Monday, Backup', true],
      ['Spare', false],
    ]);
    expect(said()).not.toContain('From');
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    // The sheet opens from the top line.
    b.press('up');
    await b.pick('from', 'Spare');
    expect(b.posters()).toEqual([]);
    sync(() => b.clock.advance(500));
    expect(said()).toBe('ActionLoading Action from “Spare”…');
    answer.resolve(filmsOf(SPARE, 4));
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Spare');
    expect(plain(from()?.value)).toBe('Spare');
    expect(lastRoute(b)).toBe(`#/movies/c/3001?acc=${SPARE.id}`);
    expect(said()).toBe('Action4 films · From: Spare');
    // Down goes to its first film, and the line still ends with the account.
    b.press('down');
    expect([b.focused()?.startsWith('grid-'), b.index()]).toEqual([true, 0]);
    expect(said()).toMatch(/^Film 1 of Spare.*From: Spare$/);
  });

  it('Back in the open switch changes nothing', async () => {
    const all = crowded();
    const b = await start(all);
    all.titles.items.mockClear();
    sync(() => sourceSwitch(b).click());
    b.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(all.titles.items).not.toHaveBeenCalled();
  });

  it('on the TV’s stage: 300 ms after the key is up; Right opens it at once and goes in (UI-21)', async () => {
    const all = answering();
    const b = await start(all, { uiMode: 'tv' });
    const { items } = all.titles;
    items.mockClear();
    b.press('left');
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

  it('an entry of one account: its films, and nothing says whose', async () => {
    const b = await start(answering());
    sync(() => b.rows()[2]?.click());
    await settle();
    expect(heading(b)).toBe('Westerns · 4 films');
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).not.toContain('From');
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
    expect(heading(b)).toBe('Drama · 3 films');
  });

  it('another account’s film and Back: its card, the place, the address', async () => {
    const all = answering();
    const b = await start(all, {
      details: { open: (shell) => shell.navigate('/settings/languages') },
    });
    expect(posters(b)).toHaveLength(10);
    all.titles.items.mockClear();
    sync(() => b.posters()[8]?.click());
    await settle();
    expect(lastRoute(b)).toBe('#/settings/languages');
    b.press('back');
    await settle();
    expect(posters(b)[8]).toBe('Film 3 of Spare');
    expect(b.index()).toBe(8);
    expect(lastRoute(b)).toBe('#/movies/c/1001');
    expect(all.titles.items).not.toHaveBeenCalled();
  });

  it('Series does the same, at its own address', async () => {
    const b = await start(crowded(), { sections: [SERIES], uiMode: 'tv' });
    expect(heading(b)).toBe('Action · 6 series');
    expect(main(b)).toContain('“Spare” has too many series here to show with the others.');
    await b.pick('from', 'Spare');
    expect(heading(b)).toBe('Action · 5 series');
    expect(lastRoute(b)).toBe(`#/series/c/3001?acc=${SPARE.id}`);
  });

  it('Favourites first, each title once, with no source to choose', async () => {
    const all = answering();
    all.stars.set([
      starsOf(favourite(BACKUP, sharedFilm(BACKUP, 90)), favourite(MONDAY, sharedFilm(MONDAY, 90))),
      starsOf(favourite(MONDAY, filmOf(MONDAY, 1))),
    ]);
    const b = await start(all);
    expect(railNames(b)[0]).toContain('Favourites');
    expect(posters(b)).toEqual(['Shared 90', 'Film 1 of Trial Monday']);
    expect(findSwitch(b)).toBeUndefined();
    expect(main(b)).not.toContain('From:');
    expect(all.titles.items).not.toHaveBeenCalled();
  });
});

describe('films that join a grid somebody looks at (AC3)', () => {
  const BY_TITLE = () =>
    fakePrefs({
      libraryKey: MONDAY.libraryKey,
      sort: { movie: 'a-z' },
      showAdult: false,
      updatedAt: 1,
    });
  /** Twenty-four films of the account in use, "Film 02" to "Film 48", and Backup's between them, late. */
  const named = (account: SavedAccount, n: number): ItemSummary => {
    const title = `Film ${String(n).padStart(2, '0')}`;
    return filmOf(account, n, { name: title, title, year: 2020 });
  };
  const evens = Array.from({ length: 24 }, (_, i) => named(MONDAY, 2 * i + 2));
  const odds = Array.from({ length: 24 }, (_, i) => named(BACKUP, 2 * i + 1));
  /** Backup's all before the other's. */
  const first = Array.from({ length: 24 }, (_, i) =>
    filmOf(BACKUP, i, { name: `Act ${String(i + 10)}`, title: `Act ${String(i + 10)}` }),
  );
  async function late(uiMode: 'tv' | 'desktop' | 'touch', theirs = odds) {
    if (uiMode === 'touch') phone();
    const all = answering({ groups: [group('Action', { n: 1, in: [MONDAY, BACKUP] })], notes: [] });
    const slow = deferred<readonly ItemSummary[]>();
    give(
      all.titles,
      new Map([
        [MONDAY, () => Promise.resolve(evens)],
        [BACKUP, () => slow.promise],
      ]),
    );
    const b = await start(all, { uiMode, prefs: BY_TITLE() });
    return {
      b,
      join: async () => {
        slow.resolve(theirs);
        await settle();
      },
    };
  }

  for (const uiMode of ['tv', 'desktop'] as const) {
    it(`${uiMode}: the posters on screen and the focus stay; leaving the grid puts all in order`, async () => {
      const { b, join } = await late(uiMode);
      b.press('right');
      expect(b.index()).toBe(1);
      const before = posters(b).slice(0, 6);
      await join();
      expect(posters(b).slice(0, 6)).toEqual(before);
      expect(b.index()).toBe(1);
      expect(heading(b)).toMatch(/^Action · (2[5-9]|3\d|4[0-7]) films$/);
      if (uiMode === 'tv') {
        b.press('left');
        b.press('left');
      } else b.press('up');
      await settle();
      expect(posters(b).slice(0, 3)).toEqual(['Film 01', 'Film 02', 'Film 03']);
      expect(heading(b)).toBe('Action · 48 films');
    });
  }

  it('the laptop: Back up the grid lands on the first film of now', async () => {
    const { b, join } = await late('desktop');
    for (let i = 0; i < 4; i += 1) b.press('down');
    const at = b.index();
    await join();
    expect(b.index()).toBe(at);
    b.press('back');
    await settle();
    expect(b.index()).toBe(0);
    expect(posters(b)[0]).toBe('Film 01');
  });

  it('nobody in the grid: all in order at once', async () => {
    const { b, join } = await late('tv');
    b.press('left');
    await join();
    expect(posters(b).slice(0, 3)).toEqual(['Film 01', 'Film 02', 'Film 03']);
  });

  it('a finger on the posters holds them; none, and at the top, they are in order at once', async () => {
    const { b, join } = await late('touch');
    sync(() => void b.posters()[0]?.dispatchEvent(new Event('touchstart', { bubbles: true })));
    const before = posters(b).slice(0, 6);
    await join();
    expect(posters(b).slice(0, 6)).toEqual(before);
    // Down and back up: all in order once the finger is up, not before.
    const list = viewport(b.host.querySelector<HTMLElement>('main') ?? b.host);
    for (const top of [400, 0]) {
      list.scrollTop = top;
      sync(() => void list.dispatchEvent(new Event('scroll')));
      sync(() => dom.frames());
    }
    expect(posters(b).slice(0, 6)).toEqual(before);
    sync(() => void b.posters()[0]?.dispatchEvent(new Event('touchend', { bubbles: true })));
    await settle();
    expect(posters(b).slice(0, 3)).toEqual(['Film 01', 'Film 02', 'Film 03']);
    expect(list.scrollTop).toBe(0);
    stopBrowses();
    const free = await late('touch');
    await free.join();
    expect(posters(free.b).slice(0, 3)).toEqual(['Film 01', 'Film 02', 'Film 03']);
  });

  it('a whole screen of films comes above a grid at its top: they are what it shows', async () => {
    const top = (b: Browse): number =>
      viewport(b.host.querySelector<HTMLElement>('main section') ?? b.host).scrollTop;
    const phone = await late('touch', first);
    await phone.join();
    expect(posters(phone.b)[0]).toBe('Act 10');
    expect(top(phone.b)).toBe(0);
    stopBrowses();
    const { b, join } = await late('desktop', first);
    await join();
    expect(posters(b)[0]).toBe('Film 02');
    b.press('up');
    await settle();
    expect(posters(b)[0]).toBe('Act 10');
    expect(top(b)).toBe(0);
  });
});

describe('a desktop window too narrow for one line', () => {
  /** The two columns fit (800 wide), the wall's one line doesn't (1,280). */
  const narrow = (): void =>
    void vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query === '(min-width: 800px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

  it('by keys: Up from the grid is the switch; Right is Sort ▾, then ⋯; Down is the grid again', async () => {
    narrow();
    const b = await start(crowded());
    expect(b.index()).toBe(0);
    b.press('up');
    expect(b.focused()).toBe('wall/source');
    b.press('right');
    expect(b.focused()).toBe('wall/sort');
    b.press('right');
    expect(b.focused()).toBe('wall/options');
    b.press('down');
    expect(b.focused()).toContain('grid-');
  });

  it('one account chosen: Up from the grid is Sort ▾', async () => {
    narrow();
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(2)));
    catalogue.items.mockResolvedValue(cached(films(4)));
    const all = answering();
    all.grouped.set(false);
    const b = await start(all, { catalogue });
    b.press('up');
    expect(b.focused()).toBe('wall/sort');
    expect(findSwitch(b)).toBeUndefined();
  });
});

describe('routes (§12.2)', () => {
  it('/movies/c/:catId?acc= opens the entry that holds that account’s category', async () => {
    const all = answering();
    const b = await start(all, { root: '/home' });
    await b.open(`/movies/c/3001?acc=${SPARE.id}`);
    expect(heading(b)).toBe('Action · 10 films');
    expect(lastRoute(b)).toBe('#/movies/c/1001');
    expect(b.focused()).toContain('grid-');
  });
});

describe('accounts that are slow, or down (AC10)', () => {
  it('one that never answers is named after ten seconds', async () => {
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    all.titles.rail.mockReturnValue(new Promise(() => undefined));
    const b = await start(all);
    railSoFar(all.titles, {
      groups: [group('Action', { n: 1, in: [MONDAY] })],
      notes: [note(SPARE)],
    });
    await settle();
    sync(() => b.clock.advance(10_000));
    expect(statuses(b)[0]).toBe(liveEn['live.awaiting.late']('Backup'));
  });

  it('several that never answer: the foot names two and counts the others', async () => {
    const fourth: SavedAccount = { ...other(7, 'fourth.example'), nickname: 'Fourth', from: 4000 };
    const accounts = [...SAVED, fourth];
    const all = together({ titles: fakeTitles('movie', accounts), accounts });
    give(all.titles);
    all.titles.rail.mockReturnValue(new Promise(() => undefined));
    const b = await start(all);
    railSoFar(all.titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    await settle();
    sync(() => b.clock.advance(10_000));
    expect(statuses(b)[0]).toBe('Still waiting for: Backup, Spare and 1 other');
  });

  it('back to Together and no key: From comes back after ten seconds, the focus stays on the film', async () => {
    const all = answering();
    give(all.titles, new Map([[BACKUP, () => new Promise(() => undefined)]]));
    const b = await start(all);
    all.overtake();
    await settle();
    sync(() => b.clock.advance(10_000));
    b.press('up');
    b.press('ok');
    b.press('down');
    b.press('ok');
    await settle();
    expect(shownIn(b)).toBe('From: Backup');
    sync(() => sourceSwitch(b).focus());
    expect(b.focused()).toBe('wall/source');
    b.press('ok');
    b.press('up');
    b.press('ok');
    await settle();
    expect(findSwitch(b)).toBeUndefined();
    expect(b.focused()).toContain('grid-');
    sync(() => b.clock.advance(10_000));
    await settle();
    expect(findSwitch(b)).toBeDefined();
    expect(b.focused()).toContain('grid-');
  });

  it('the same with an account that failed: From comes back with its answer, the focus stays', async () => {
    const all = answering();
    give(
      all.titles,
      new Map([[BACKUP, () => Promise.reject(fail('PROVIDER_DOWN', 'load-category'))]]),
    );
    const b = await start(all);
    expect(shownIn(b)).toBe('From: Together: Trial Monday, Spare');
    b.press('up');
    b.press('ok');
    b.press('down');
    b.press('ok');
    await settle();
    expect(shownIn(b)).toBe('From: Backup');
    const slow = deferred<readonly ItemSummary[]>();
    give(all.titles, new Map([[BACKUP, () => slow.promise]]));
    expect(b.focused()).toBe('wall/source');
    b.press('ok');
    b.press('up');
    b.press('ok');
    await settle();
    expect(findSwitch(b)).toBeUndefined();
    expect(b.focused()).toContain('grid-');
    slow.reject(fail('PROVIDER_DOWN', 'load-category'));
    await settle();
    expect(findSwitch(b)).toBeDefined();
    expect(b.focused()).toContain('grid-');
  });

  it('an answer while the focus is on From: From goes, and the focus stays in the bar', async () => {
    const all = answering();
    const silent = deferred<readonly ItemSummary[]>();
    give(all.titles, new Map([[BACKUP, () => silent.promise]]));
    const b = await start(all);
    all.overtake();
    await settle();
    sync(() => b.clock.advance(10_000));
    b.press('up');
    expect(b.focused()).toBe('wall/source');
    silent.resolve(filmsOf(BACKUP, 2));
    await settle();
    expect(findSwitch(b)).toBeUndefined();
    expect(b.focused()).toBe('wall/sort');
  });

  it('the foot says others are still read, then who didn’t answer; what is on screen stays', async () => {
    const all = together({ titles: fakeTitles() });
    give(all.titles);
    const whole = deferred<GroupedRail>();
    all.titles.rail.mockReturnValue(whole.promise);
    const b = await start(all);
    railSoFar(all.titles, { groups: [group('Action', { n: 1, in: [MONDAY] })], notes: [] });
    await settle();
    sync(() => b.clock.advance(500));
    expect(statuses(b)).toEqual([liveEn['live.awaiting']]);
    expect(posters(b)).toHaveLength(3);
    const before = b.posters();
    whole.resolve({
      groups: [group('Action', { n: 1, in: [MONDAY, BACKUP] }), WESTERNS],
      notes: [note(SPARE)],
    });
    await settle();
    expect(statuses(b)).toEqual(['“Spare” didn’t answer.']);
    expect(railNames(b)).toEqual(['Action', 'Westerns']);
    expect(b.posters().slice(0, 3)).toEqual(before);
    expect(posters(b)).toHaveLength(6);
    expect(all.titles.items).toHaveBeenCalledTimes(2);
  });

  it('an account whose films don’t come: said under the grid; its own grid, from the accounts’ sheet, says why', async () => {
    const all = answering();
    give(
      all.titles,
      new Map([[BACKUP, () => Promise.reject(fail('PROVIDER_DOWN', 'load-category'))]]),
    );
    const b = await start(all, { uiMode: 'tv' });
    expect(posters(b)).toHaveLength(7);
    expect(statuses(b)).toEqual(['“Backup” didn’t answer.']);
    await b.pick('from', 'Backup');
    expect(plain(b.wall()?.textContent)).toContain('From: Backup');
    expect(main(b)).toContain('Couldn’t load Action from “Backup”');
    // Try again reads that one; it is there.
    give(all.titles);
    sync(() => b.button(labelFor('retry')).click());
    await settle();
    expect(posters(b)[0]).toBe('Film 1 of Backup');
    // Together again, it is asked again and joins.
    await b.pick('from', 'Together: Trial Monday, Spare');
    expect(posters(b)).toHaveLength(10);
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual(['sort', 'hide']);
    expect(plain(b.wall()?.textContent)).not.toContain('From');
  });

  it('none of the accounts gives its films: the panel, about the first one', async () => {
    const all = answering();
    all.titles.items.mockRejectedValue(fail('AUTH_REFUSED', 'load-category'));
    const b = await start(all, { uiMode: 'tv' });
    expect(b.posters()).toEqual([]);
    sync(() => b.button(labelFor('replace')).click());
    await settle();
    expect(lastRoute(b)).toBe(`#/accounts/${MONDAY.id}/replace`);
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
  it('together: ⋯ has no From; an account apart is there, and the page says whose grid it is', async () => {
    phone();
    const b = await start(answering(), { uiMode: 'touch' });
    expect(main(b)).not.toContain('From');
    await b.more();
    expect(plain(dialog()?.textContent)).not.toContain(browseEn['browse.source']);
    stopBrowses();
    const c = await start(crowded(), { uiMode: 'touch' });
    expect(main(c)).not.toContain('From:');
    expect(main(c)).toContain('“Spare” has too many films here to show with the others.');
    await c.more(browseEn['browse.source']);
    expect(c.focused()).toBe('choices-from.0');
    sync(() => c.button('Spare').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(posters(c)[0]).toBe('Film 1 of Spare');
    expect(main(c)).toContain('From: Spare');
  });

  it('whose list it is changes with the grid, not before', async () => {
    phone();
    const all = crowded();
    const b = await start(all, { uiMode: 'touch' });
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    await b.more(browseEn['browse.source']);
    sync(() => b.button('Spare').click());
    await settle();
    expect(main(b)).not.toContain('From:');
    answer.resolve(filmsOf(SPARE, 3));
    await settle();
    expect(main(b)).toContain('From: Spare');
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
    const all = crowded();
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
    const all = crowded();
    const b = await start(all, { locale: 'fr-FR' });
    expect(main(b)).toMatch(/«\sSpare\s» a trop de films ici pour les montrer/);
    const from = sourceSwitch(b, 'Depuis');
    expect(shownIn(b, 'Depuis')).toBe('Depuis: Ensemble: Trial Monday, Backup');
    expect(plain(from.getAttribute('aria-label'))).toMatch(
      /^Source\s: Ensemble\s: Trial Monday, Backup\. 2 sources/,
    );
    sync(() => from.click());
    expect(plain(dialog()?.textContent)).toContain(browseFr['browse.source.title']);
    const answer = deferred<ReturnType<typeof filmsOf>>();
    all.titles.items.mockReturnValue(answer.promise);
    sync(() => choices()[1]?.click());
    await settle();
    sync(() => b.clock.advance(PARTIAL_WAIT_MS));
    expect(main(b)).toMatch(/Chargement de Action depuis «\sSpare\s»…/);
    answer.reject(fail('PROVIDER_DOWN', 'load-category'));
    await settle();
    expect(main(b)).toMatch(/Impossible de charger Action depuis «\sSpare\s»/);
  });
});
