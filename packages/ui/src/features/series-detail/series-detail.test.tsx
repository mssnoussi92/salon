// The series page (US-33; S13, 05 §4.9, §5.4, §5.8) in the real shell, focus engine, Series grid and
// player route: what the list knew at once and one request, the details as they arrive (AC1, AC2),
// the season shown on arrival (AC3) and the main button (US-34 AC1), playing an episode (US-42),
// the focus map, a long season (AC4), the phone's season sheet, the
// panels (05 §4.14, §4.15), the page opened by its path, a revalidation, leaving, and Back.
import { appError, AppFailure, itemKeyOf, type SeriesDetail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { showEn } from './messages.en.ts';
import {
  ACCOUNT,
  cached,
  categories,
  chosenShow,
  deferred,
  episode,
  fakeShowLibrary,
  phone,
  season,
  seriesList,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  sync,
  type Played,
  type Show,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopShows();
  vi.unstubAllGlobals();
  dom.restore();
});

const title = (s: Show): string => s.title();

/** The rows of a list by its focus ID, in index order. */
function rows(s: Show, id: string): HTMLElement[] {
  return [...s.host.querySelectorAll<HTMLElement>(`[data-focus-id$="/${id}"] [data-focus-index]`)]
    .filter((row) => row.closest(`[data-focus-id$="/${id}"]`) !== null)
    .sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));
}

/** Text without the isolation marks around provider text (05 §7.6). */
const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '').trim();

/** Each row's first line: its number and its title. */
const words = (elements: readonly HTMLElement[]): string[] =>
  elements.map((row) => plain(row.querySelector('span > span')?.textContent));

/** The seasons' chips: their names, the open one between brackets. */
const seasons = (s: Show): string[] =>
  [...s.host.querySelectorAll('[role="tab"][data-focus-id*="/season"]')].map((tab) =>
    tab.getAttribute('aria-selected') === 'true'
      ? `[${tab.textContent ?? ''}]`
      : (tab.textContent ?? ''),
  );
/** The episodes' list, by what a reader hears of it. */
const listed = (s: Show): string | null | undefined =>
  s.host.querySelector('[data-focus-id*="/episodes"]')?.getAttribute('aria-label');

/** Seasons 1 and 2 (4 and 10 episodes) and one special, given season 2 first. */
const SEASONS = [...season(2, 10), ...season(1, 4), episode(0, 1)];

/** A catalogue whose `seriesDetail` answers at once. */
function answering(
  detail: SeriesDetail = showDetail('42', SEASONS),
): ReturnType<typeof showCatalogue> {
  const catalogue = showCatalogue();
  catalogue.seriesDetail.mockResolvedValue(cached(detail));
  return catalogue;
}

/** What the library knows of the episodes, by season and number. */
function played(
  ...records: readonly (readonly [season: number, number: number, record: Partial<Played>])[]
): Map<ReturnType<typeof itemKeyOf>, Played> {
  return new Map(
    records.map(([s, n, record], i) => [
      itemKeyOf(ACCOUNT.libraryKey, 'episode', episode(s, n).id),
      { positionSec: 0, durationSec: 2400, watched: false, updatedAt: i + 1, ...record },
    ]),
  );
}

describe('what the list knew, then the details (AC1, AC2)', () => {
  it('shows the title, year and rating at once, and asks for this series once', async () => {
    const s = await startShow();
    await s.choose(chosenShow('42'));
    expect(s.writes[s.writes.length - 1]).toBe('#/show/42');
    expect(title(s)).toBe('Series 42');
    expect(s.facts()[0]).toBe('2016, rated 8.1');
    expect(s.catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    expect(s.catalogue.seriesDetail).toHaveBeenCalledWith(
      '42',
      expect.objectContaining({ priority: 'user' }),
    );
    // The main button waits for the episodes; the lists are skeletons.
    expect(s.button(showEn['show.play']).getAttribute('aria-busy')).toBe('true');
    expect(s.focused()).toBe('wall/main');
  });

  it('adds the plot, the seasons by number and the shown season’s episodes as they arrive', async () => {
    const catalogue = showCatalogue();
    const pending = deferred<{ data: SeriesDetail }>();
    catalogue.seriesDetail.mockReturnValue(pending.promise as never);
    const s = await startShow({ catalogue });
    await s.choose(chosenShow('42'));
    pending.resolve(cached(showDetail('42', SEASONS)));
    await settle();
    expect(s.text()).toContain('A made-up plot about an example household.');
    // The wall's second line is what the main key plays, and the hour it ends.
    expect(s.facts()).toEqual([
      '2016, rated 8.1',
      expect.stringMatching(/^Episode 1, Episode Title 1\.1, ends at /),
    ]);
    // Nothing watched: season 1, where the series starts (AC3), is the open one.
    expect(seasons(s)).toEqual(['Specials', '[Season 1]', 'Season 2']);
    expect(listed(s)).toBe('Season 1, 4 episodes');
    const first = rows(s, 'episodes-1')[0];
    expect(plain(first?.textContent)).toContain('E1 Episode Title 1.1');
    expect(first?.textContent).toMatch(/40\smin/);
    expect(first?.textContent).toContain('A made-up plot for episode 1.');
    expect(first?.querySelector('img')).not.toBeNull();
    expect(rows(s, 'episodes-1')).toHaveLength(4);
    expect(s.button('Play S1 E1').hasAttribute('aria-busy')).toBe(false);
  });

  it('a year only the details know: once, in the facts, not in the title too (OD-19)', async () => {
    const catalogue = showCatalogue();
    const s = await startShow({ catalogue });
    const name = 'Umbrella Court 2021';
    catalogue.seriesDetail.mockResolvedValue(
      cached(
        showDetail('42', season(1, 1), {
          summary: chosenShow('42', { name, title: 'Umbrella Court', year: 2021 }),
        }),
      ),
    );
    await s.choose(chosenShow('42', { name, title: name, year: undefined as never }));
    expect(title(s)).toBe('Umbrella Court');
    // Once in the facts, once in the provider's own name of About.
    expect(s.text().split('2021')).toHaveLength(2);
    expect(await s.about()).toContain(name);
  });

  it('never shows "undefined" or "null"; an episode without a title is "Episode 3"', async () => {
    const odd = [
      episode(1, 1),
      episode(1, 3, { title: 'undefined', plot: 'null', durationSec: undefined as never }),
    ];
    const catalogue = answering(showDetail('42', odd, { plot: ' undefined ' }));
    const s = await startShow({ catalogue });
    await s.choose(chosenShow('42', { rating: 0, year: undefined as never }));
    const text = s.text().toLowerCase();
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
    expect(text).not.toContain('rated');
    expect(words(rows(s, 'episodes-1'))[1]).toBe('Episode 3');
    expect(plain(rows(s, 'episodes-1')[1]?.textContent)).not.toMatch(/min/);
    expect(s.facts()).toEqual([expect.stringMatching(/^Episode 1, /)]);
  });

  it('lists only the seasons with episodes, whatever the provider’s seasons say', async () => {
    const detail = showDetail('42', season(3, 2), {
      seasons: [{ number: 1, name: 'Season 1' }, { number: 3 }],
    });
    const s = await startShow({ catalogue: answering(detail) });
    await s.choose(chosenShow('42'));
    // A lone season is a name, not a key.
    expect(seasons(s)).toEqual([]);
    expect(s.text()).toContain('Season 3');
    expect(listed(s)).toBe('Season 3, 2 episodes');
  });

  it('swaps in a revalidated detail; another series’ does nothing', async () => {
    const catalogue = answering(showDetail('42', season(1, 2)));
    const s = await startShow({ catalogue });
    await s.choose(chosenShow('42'));
    s.catalogue.revalidate({ ref: { store: 'series-detail', id: '43' }, changed: true });
    s.catalogue.revalidate({ ref: { store: 'series-detail', id: '42' }, changed: false });
    expect(catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    catalogue.seriesDetail.mockResolvedValueOnce(cached(showDetail('42', season(1, 3))));
    s.catalogue.revalidate({ ref: { store: 'series-detail', id: '42' }, changed: true });
    await settle();
    expect(catalogue.seriesDetail).toHaveBeenCalledTimes(2);
    expect(rows(s, 'episodes-1')).toHaveLength(3);
  });

  it('leaving the page aborts the request', async () => {
    const s = await startShow();
    await s.choose(chosenShow('42'));
    const signal = s.catalogue.seriesDetail.mock.lastCall?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    s.press('back');
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/series');
    expect(signal?.aborted).toBe(true);
  });
});

describe('the season shown on arrival (AC3) and the main button (US-34 AC1)', () => {
  it('nothing watched: Play S1 E1', async () => {
    const library = fakeShowLibrary();
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Play S1 E1')).toBeDefined();
    expect(listed(s)).toBe('Season 1, 4 episodes');
  });

  it('an episode under way: Resume S2 E4 at 12:30, season 2 shown', async () => {
    const library = fakeShowLibrary(
      played([1, 4, { watched: true }], [2, 4, { positionSec: 750 }]),
    );
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Resume S2 E4 at 12:30')).toBeDefined();
    expect(listed(s)).toBe('Season 2, 10 episodes');
    expect(seasons(s)[2]).toBe('[Season 2]');
  });

  it('the last one watched: Play the next, across seasons', async () => {
    const library = fakeShowLibrary(played([1, 4, { watched: true }]));
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Play S2 E1')).toBeDefined();
    expect(listed(s)).toBe('Season 2, 10 episodes');
  });

  it('every episode watched: Watch again from S1 E1', async () => {
    const all15 = SEASONS.map((e) => [e.season, e.number, { watched: true }] as const);
    const library = fakeShowLibrary(played(...all15));
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Watch again from S1 E1')).toBeDefined();
  });

  it('marks the watched episodes and the one under way (AC2, US-31 AC2)', async () => {
    const records = played(
      [2, 1, { watched: true }],
      [2, 2, { positionSec: 750, updatedAt: 9 }],
      [2, 4, { positionSec: 60 }],
    );
    // Episode 3: 15 min in, its duration unknown.
    records.set(itemKeyOf(ACCOUNT.libraryKey, 'episode', episode(2, 3).id), {
      positionSec: 900,
      watched: false,
      updatedAt: 3,
    });
    const library = fakeShowLibrary(records);
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    const [watched, started, untimed, barely, fresh] = rows(s, 'episodes-2');
    expect(watched?.querySelector('[aria-label="Watched"]')).not.toBeNull();
    expect(watched?.querySelector('[style*="--at"]')).toBeNull();
    // 750 s of 2,400: the thread on its picture, and the hour it ends in place of its length.
    expect(started?.textContent).toMatch(/In progress.*ends at /);
    expect(started?.textContent).not.toMatch(/40\smin/);
    expect(started?.querySelector('[style*="--at: 0.31"]')).not.toBeNull();
    expect(started?.querySelector('[aria-label="Watched"]')).toBeNull();
    // No duration known, 60 s, never played: no thread.
    for (const row of [untimed, barely, fresh]) {
      expect(row?.querySelector('[style*="--at"]')).toBeNull();
    }
    for (const row of [barely, fresh]) expect(row?.textContent).toMatch(/40\smin/);
  });

  it('a position saved while the page is open moves its thread', async () => {
    const library = fakeShowLibrary(played([2, 2, { positionSec: 750 }]));
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    const updated = new Map(library.records.get());
    updated.set(itemKeyOf(ACCOUNT.libraryKey, 'episode', episode(2, 2).id), {
      positionSec: 1800,
      durationSec: 2400,
      watched: false,
      updatedAt: 10,
    });
    sync(() => library.records.set(updated));
    const started = rows(s, 'episodes-2')[1];
    expect(started?.querySelector('[style*="--at: 0.75"]')).not.toBeNull();
  });

  it('in French: « Vu », « fin à 21:32 »', async () => {
    const library = fakeShowLibrary(
      played([2, 1, { watched: true }], [2, 2, { positionSec: 750, updatedAt: 9 }]),
    );
    const s = await startShow({
      catalogue: answering(),
      library: library.service,
      locale: 'fr-FR',
    });
    await s.choose(chosenShow('42'));
    const [watched, started] = rows(s, 'episodes-2');
    expect(watched?.querySelector('[aria-label="Vu"]')).not.toBeNull();
    expect(started?.textContent).toMatch(/fin à \d/);
  });
});

describe('playing an episode (US-42)', () => {
  it('the main button resumes where the library says, with the series’ ID; Back returns to it', async () => {
    const library = fakeShowLibrary(played([2, 4, { positionSec: 750 }]));
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answering(),
      library: library.service,
    });
    await s.choose(chosenShow('42'));
    expect(s.focused()).toBe('wall/main');
    await s.ok();
    const four = episode(2, 4);
    expect(s.writes[s.writes.length - 1]).toBe(`#/play/episode/${four.id}`);
    expect(s.playback.play).toHaveBeenCalledWith({
      accountId: ACCOUNT.id,
      item: {
        kind: 'episode',
        id: four.id,
        name: 'Episode Title 2.4',
        title: 'Series 42 · S02E04',
        categoryIds: ['100'],
        container: 'mkv',
        image: 'http://images.example/poster/42.jpg',
        // Its series', which its record keeps (CORE-20).
        year: 2016,
      },
      itemKey: itemKeyOf(ACCOUNT.libraryKey, 'episode', four.id),
      seriesId: '42',
      startAtSec: 750,
    });
    s.press('back');
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/show/42');
    expect(title(s)).toBe('Series 42');
    expect(listed(s)).toBe('Season 2, 10 episodes');
    expect(s.focused()).toBe('wall/main');
  });

  it('an episode row plays that episode from its own resume point; Back comes back to it', async () => {
    const library = fakeShowLibrary(played([1, 3, { positionSec: 300, updatedAt: 1 }]));
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answering(),
      library: library.service,
    });
    await s.choose(chosenShow('42'));
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    // The list is entered on the next episode: S1 E3, under way.
    expect(s.index()).toBe(2);
    s.press('up');
    s.press('down');
    expect(s.index()).toBe(2);
    s.press('down');
    expect(s.index()).toBe(3);
    s.press('up');
    await s.ok();
    const three = episode(1, 3);
    expect(s.playback.play).toHaveBeenCalledWith(
      expect.objectContaining({
        itemKey: itemKeyOf(ACCOUNT.libraryKey, 'episode', three.id),
        seriesId: '42',
        startAtSec: 300,
      }),
    );
    s.press('back');
    await settle();
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(2);
  });

  it('a click on an episode with no progress plays it from the start', async () => {
    const s = await startShow({ catalogue: answering() });
    await s.choose(chosenShow('42'));
    sync(() => rows(s, 'episodes-1')[1]?.click());
    await settle();
    const ctx = s.playback.last();
    expect(ctx.item.id).toBe(episode(1, 2).id);
    expect(ctx).not.toHaveProperty('startAtSec');
  });

  it('no active account: nothing plays', async () => {
    const s = await startShow({ catalogue: answering() });
    await s.choose(chosenShow('42'));
    sync(() => s.active.set(null));
    sync(() => s.button('Play S1 E1').click());
    await settle();
    expect(s.playback.play).not.toHaveBeenCalled();
  });
});

describe('the focus map (05 §4.9, §5.4)', () => {
  it('the plot, the wall’s keys, the seasons, the episodes, from top to bottom', async () => {
    const s = await startShow({ uiMode: 'desktop', catalogue: answering() });
    await s.choose(chosenShow('42'));
    expect(s.focused()).toBe('wall/main');
    s.press('up');
    expect(s.focused()).toBe('wall/plot');
    s.press('down');
    expect(s.focused()).toBe('wall/main');
    // Down from the wall: the episodes, on the one to watch; the seasons are over them.
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(0);
    s.press('up');
    expect(s.focused()).toBe('season-1');
    // Along the seasons their episodes come at once.
    s.press('right');
    expect(s.focused()).toBe('season-2');
    expect(seasons(s)[2]).toBe('[Season 2]');
    expect(listed(s)).toBe('Season 2, 10 episodes');
    s.press('down');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(0);
    s.press('up');
    s.press('up');
    expect(s.focused()).toBe('wall/main');
  });

  it('the episode list is entered again where it was left, per season', async () => {
    const s = await startShow({ uiMode: 'desktop', catalogue: answering() });
    await s.choose(chosenShow('42'));
    const climb = (times: number): void => {
      for (let i = 0; i < times; i += 1) s.press('up');
    };
    s.press('down');
    s.press('down');
    s.press('down');
    expect(s.index()).toBe(2);
    climb(3);
    expect(s.focused()).toBe('season-1');
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(0);
    s.press('up');
    s.press('left');
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
  });

  it('Back from the player keeps the season picked and the episode played', async () => {
    const s = await startShow({ uiMode: 'desktop', catalogue: answering() });
    await s.choose(chosenShow('42'));
    s.press('down');
    s.press('up');
    s.press('right');
    s.press('down');
    s.press('down');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(1);
    await s.ok();
    expect(s.playback.last().item.id).toBe(episode(2, 2).id);
    s.press('back');
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/show/42');
    expect(listed(s)).toBe('Season 2, 10 episodes');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(1);
  });

  it('Back from the page: the grid, on the poster it came from', async () => {
    const catalogue = answering(showDetail('3', season(1, 2)));
    catalogue.categories.mockResolvedValue(cached(categories(2, 'series')));
    catalogue.items.mockResolvedValue(cached(seriesList(8)));
    const s = await startShow({ uiMode: 'desktop', catalogue });
    s.press('ok');
    await settle();
    s.press('right');
    s.press('right');
    expect(s.index()).toBe(2);
    await s.ok();
    expect(s.writes[s.writes.length - 1]).toBe('#/show/3');
    expect(title(s)).toBe('Series 3');
    s.press('back');
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/series');
    expect(s.focused()).toBe('grid-100-provider');
    expect(s.index()).toBe(2);
  });

  it('‹ Back, by a click, returns to the grid', async () => {
    const s = await startShow({ catalogue: answering() });
    await s.choose(chosenShow('42'));
    sync(() => s.button(showEn['show.back']).click());
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/series');
  });
});

describe('a long season (AC4)', () => {
  // 250 presses down a 250-row list, each rendered in happy-dom: up to 3.1 s with the laptop loaded
  // (load average 10 to 12), past half of Vitest's 5 s (CHORE-FLAKE-9). Same steps, more time.
  it('250 episodes render a window of rows, and the last one is reached', async () => {
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answering(showDetail('42', season(1, 250))),
    });
    await s.choose(chosenShow('42'));
    expect(listed(s)).toBe('Season 1, 250 episodes');
    expect(rows(s, 'episodes-1').length).toBeLessThan(40);
    s.press('down');
    for (let i = 0; i < 249; i += 1) s.press('down');
    expect(s.index()).toBe(249);
    expect(rows(s, 'episodes-1').length).toBeLessThan(40);
    expect(plain(s.text())).toContain('E250 Episode Title 1.250');
  }, 30_000);

  it('desktop: a short season is as tall as its rows, a long one scrolls in a box of its own', async () => {
    const short = await startShow({ catalogue: answering(showDetail('42', season(1, 4))) });
    await short.choose(chosenShow('42'));
    const box = (s: Show): HTMLElement | null | undefined =>
      rows(s, 'episodes-1')[0]?.closest<HTMLElement>('[style*="block-size"]:not([role] *)');
    // 8 + 4 × 97 + 3 × 15 + 8 design px.
    expect(box(short)?.style.blockSize).toBe('28.0625rem');
    stopShows();
    const long = await startShow({ catalogue: answering(showDetail('42', season(1, 250))) });
    await long.choose(chosenShow('42'));
    expect(box(long)?.style.blockSize).toBe('calc(100vh - 12rem)');
    expect(rows(long, 'episodes-1').length).toBeLessThan(40);
  });
});

describe('the phone (05 §4.9)', () => {
  const slot = (s: Show) =>
    s.host.querySelector<HTMLButtonElement>('[data-focus-id$="/slot"] button');

  it('the title, its facts, the seasons as chips, the rows; the main key in the slot', async () => {
    phone();
    const library = fakeShowLibrary(played([2, 4, { positionSec: 750 }]));
    const s = await startShow({
      uiMode: 'touch',
      catalogue: answering(),
      library: library.service,
    });
    await s.choose(chosenShow('42'));
    expect(title(s)).toBe('Series 42');
    expect(s.facts()[0]).toBe('20168.1Rated 8.1 out of 10');
    expect(seasons(s)).toEqual(['Specials', 'Season 1', '[Season 2]']);
    expect(slot(s)?.textContent).toMatch(/^Resume S2 E4ends at /);
    expect(slot(s)?.getAttribute('aria-label')).toMatch(/^Resume S2 E4 at 12:30, ends at /);
    const first = [...s.host.querySelectorAll('button')].find((b) => b.textContent === 'Season 1');
    sync(() => first?.click());
    await settle();
    expect(rows(s, 'episodes-1')).toHaveLength(4);
    sync(() => slot(s)?.click());
    await settle();
    expect(s.playback.last().item.id).toBe(episode(2, 4).id);
  });

  it('past six seasons: one key, "Season 1", opens them in a sheet; a choice closes it', async () => {
    phone();
    const many = Array.from({ length: 7 }, (_, i) => season(i + 1, 2)).flat();
    const s = await startShow({ uiMode: 'touch', catalogue: answering(showDetail('42', many)) });
    await s.choose(chosenShow('42'));
    expect(seasons(s)).toEqual([]);
    sync(() => s.button('Season 1').click());
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain(showEn['show.seasons']);
    const seventh = [...(sheet?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent?.trim() === 'Season 7',
    );
    sync(() => seventh?.click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(s.button('Season 7')).toBeDefined();
    expect(listed(s)).toBe('Season 7, 2 episodes');
  });

  it('one season: its name, no key', async () => {
    phone();
    const s = await startShow({
      uiMode: 'touch',
      catalogue: answering(showDetail('42', season(1, 3))),
    });
    await s.choose(chosenShow('42'));
    expect(seasons(s)).toEqual([]);
    expect(() => s.button('Season 1')).toThrow();
    expect(s.text()).toContain('Season 1');
  });
});

describe('panels (05 §4.14, §4.15)', () => {
  it('the details fail: the header stays, a panel in the lists’ place, Try again loads them', async () => {
    const catalogue = showCatalogue();
    catalogue.seriesDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const s = await startShow({ uiMode: 'desktop', catalogue });
    await s.choose(chosenShow('42'));
    expect(title(s)).toBe('Series 42');
    expect(s.text()).toContain(showEn['show.failed']);
    expect(() => s.button(showEn['show.play'])).toThrow();
    expect(s.focused()).toBe('retry');
    catalogue.seriesDetail.mockResolvedValueOnce(cached(showDetail('42', season(1, 2))));
    await s.ok();
    expect(catalogue.seriesDetail).toHaveBeenCalledTimes(2);
    expect(s.text()).not.toContain(showEn['show.failed']);
    expect(rows(s, 'episodes-1')).toHaveLength(2);
  });

  it('opened by its path and failing: the page’s own panel, with Try again', async () => {
    const catalogue = showCatalogue();
    catalogue.seriesDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const s = await startShow({ uiMode: 'desktop', catalogue });
    await s.open('/show/42');
    expect(s.text()).toContain(showEn['show.failed.page']);
    expect(s.focused()).toBe('retry');
    catalogue.seriesDetail.mockResolvedValueOnce(
      cached(
        showDetail('42', season(1, 2), { summary: chosenShow('42', { title: 'Example Series' }) }),
      ),
    );
    await s.ok();
    expect(title(s)).toBe('Example Series');
  });

  it('a series with no episodes: the empty state, with Back', async () => {
    const s = await startShow({ uiMode: 'desktop', catalogue: answering(showDetail('42', [])) });
    await s.choose(chosenShow('42'));
    expect(s.text()).toContain(showEn['show.empty']);
    expect(() => s.button(showEn['show.play'])).toThrow();
    expect(s.focused()).toBe('empty-back');
    await s.ok();
    expect(s.writes[s.writes.length - 1]).toBe('#/series');
  });

  it('opened by its path, the provider knowing no such series: No longer available', async () => {
    const s = await startShow({
      uiMode: 'desktop',
      catalogue: answering(showDetail('42', season(1, 2))),
    });
    await s.open('/show/42');
    expect(s.text()).toContain(showEn['show.removed']);
    expect(s.focused()).toBe('removed-back');
  });

  it('opened by its path: placeholders, then the detail’s own summary', async () => {
    const catalogue = showCatalogue();
    const pending = deferred<{ data: SeriesDetail }>();
    catalogue.seriesDetail.mockReturnValue(pending.promise as never);
    const s = await startShow({ uiMode: 'desktop', catalogue });
    await s.open('/show/92001');
    expect(title(s)).toBe(showEn['show.loading']);
    expect(s.focused()).toBe('wall/main');
    pending.resolve(
      cached(
        showDetail('92001', season(1, 2), {
          summary: chosenShow('92001', { title: 'Example Series One' }),
        }),
      ),
    );
    await settle();
    expect(title(s)).toBe('Example Series One');
    expect(s.button('Play S1 E1')).toBeDefined();
  });
});

describe('French', () => {
  it('writes the page in French', async () => {
    const s = await startShow({ catalogue: answering(), locale: 'fr-FR' });
    await s.choose(chosenShow('42'));
    expect(s.facts()[0]).toBe('2016, note 8,1');
    expect(seasons(s)).toEqual(['Épisodes spéciaux', '[Saison 1]', 'Saison 2']);
    expect(listed(s)).toBe('Saison 1, 4 épisodes');
    expect(s.button('Lecture S1 É1')).toBeDefined();
  });
});
