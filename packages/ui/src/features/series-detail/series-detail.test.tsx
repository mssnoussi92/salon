// The series page (US-33; S13, 05 §4.9, §5.4, §5.8) in the real shell, focus engine, Series grid and
// player route: what the list knew at once and one request, the details as they arrive (AC1, AC2),
// the season shown on arrival (AC3) and the main button (US-34 AC1), playing an episode (US-42),
// the focus map and the TV header's collapse, a long season (AC4), the phone's season sheet, the
// panels (05 §4.14, §4.15), the page opened by its path, a revalidation, leaving, and Back.
import { appError, AppFailure, itemKeyOf, type SeriesDetail } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import rowsCss from '../../components/rows.module.css?raw';
import rowStyles from '../../components/rows.module.css';
import { installDom, pass, type Dom } from '../../virtual/test-support.tsx';
import { showEn } from './messages.en.ts';
import styles from './series-detail.module.css';
import {
  ACCOUNT,
  cached,
  categories,
  chosenShow,
  deferred,
  episode,
  fakeShowLibrary,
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
  dom.restore();
});

/** The page's title, its first heading. */
const title = (s: Show): string | null => s.host.querySelector('h1')?.textContent ?? null;

/** The rows of a list by its focus ID, in index order. */
function rows(s: Show, id: string): HTMLElement[] {
  return [...s.host.querySelectorAll<HTMLElement>(`[data-focus-id$="/${id}"] [data-focus-index]`)]
    .filter((row) => row.closest(`[data-focus-id$="/${id}"]`) !== null)
    .sort((a, b) => Number(a.dataset['focusIndex']) - Number(b.dataset['focusIndex']));
}

/** Text without the isolation marks around provider text (05 §7.6). */
const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '').trim();

/** Each row's first line: an episode's title line, a season's name. */
const words = (elements: readonly HTMLElement[]): string[] =>
  elements.map((row) =>
    plain(
      [...row.querySelectorAll('span')].find((span) => plain(span.textContent) !== '')?.textContent,
    ),
  );

/** The marker's words at the end of a row's title line ("Watched", "12:30 of 40:00"), if any. */
const mark = (row: HTMLElement | undefined): string | undefined =>
  row?.querySelector(`.${rowStyles['mark'] ?? 'none'}`)?.textContent ?? undefined;

/** The phone's season picker. */
const picker = (s: Show): HTMLButtonElement | null =>
  s.host.querySelector<HTMLButtonElement>('button[aria-haspopup]');

/** Elements carrying one of the page's classes. */
const all = (root: ParentNode | undefined, name: string): Element[] => [
  ...(root?.querySelectorAll(`.${styles[name] ?? 'none'}`) ?? []),
];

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
    expect(s.text()).toContain('2016');
    expect(s.text()).toContain('★ 8.1');
    expect(s.text()).toContain('Rated 8.1 out of 10');
    expect(s.catalogue.seriesDetail).toHaveBeenCalledTimes(1);
    expect(s.catalogue.seriesDetail).toHaveBeenCalledWith(
      '42',
      expect.objectContaining({ priority: 'user' }),
    );
    // The main button waits for the episodes; the lists are skeletons.
    expect(s.button(showEn['show.play']).getAttribute('aria-busy')).toBe('true');
    expect(s.focused()).toBe('main');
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
    expect(s.host.querySelector('h1 + p')?.textContent).toBe(
      '2016·★ 8.1Rated 8.1 out of 10·3 seasons',
    );
    expect(words(rows(s, 'seasons'))).toEqual(['Specials', 'Season 1', 'Season 2']);
    // Nothing watched: season 1, where the series starts (AC3), selected in the list.
    expect(rows(s, 'seasons')[1]?.getAttribute('aria-current')).toBe('true');
    expect(s.text()).toContain('Season 1 · 4 episodes');
    const first = rows(s, 'episodes-1')[0];
    expect(plain(first?.textContent)).toContain('1 · Episode Title 1.1');
    expect(first?.textContent).toMatch(/40\smin/);
    expect(first?.textContent).toContain('A made-up plot for episode 1.');
    expect(first?.querySelector('img')).not.toBeNull();
    expect(rows(s, 'episodes-1')).toHaveLength(4);
    expect(s.button('Play S01E01').hasAttribute('aria-busy')).toBe(false);
  });

  it('a year only the details know: once, in the facts, not in the title too (OD-19)', async () => {
    const catalogue = showCatalogue();
    const s = await startShow({ catalogue });
    const listed = 'Umbrella Court 2021';
    catalogue.seriesDetail.mockResolvedValue(
      cached(
        showDetail('42', season(1, 1), {
          summary: chosenShow('42', { name: listed, title: 'Umbrella Court', year: 2021 }),
        }),
      ),
    );
    await s.choose(chosenShow('42', { name: listed, title: listed, year: undefined as never }));
    expect(title(s)).toBe('Umbrella Court');
    // Once in the facts, once in the provider's own name under the plot.
    expect(s.text().split('2021')).toHaveLength(3);
    expect(s.text()).toContain(listed);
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
    expect(text).not.toContain('★');
    expect(words(rows(s, 'episodes-1'))[1]).toBe('3 · Episode 3');
    expect(plain(rows(s, 'episodes-1')[1]?.textContent)).not.toMatch(/min/);
    expect(s.host.querySelector('h1 + p')?.textContent).toBe('1 season');
  });

  it('lists only the seasons with episodes, whatever the provider’s seasons say', async () => {
    const detail = showDetail('42', season(3, 2), {
      seasons: [{ number: 1, name: 'Season 1' }, { number: 3 }],
    });
    const s = await startShow({ catalogue: answering(detail) });
    await s.choose(chosenShow('42'));
    expect(words(rows(s, 'seasons'))).toEqual(['Season 3']);
    expect(s.text()).toContain('Season 3 · 2 episodes');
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
  it('nothing watched: Play S01E01', async () => {
    const library = fakeShowLibrary();
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Play S01E01')).toBeDefined();
    expect(s.text()).toContain('Season 1 · 4 episodes');
  });

  it('an episode under way: Resume S02E04 at 12:30, season 2 shown', async () => {
    const library = fakeShowLibrary(
      played([1, 4, { watched: true }], [2, 4, { positionSec: 750 }]),
    );
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Resume S02E04 at 12:30')).toBeDefined();
    expect(s.text()).toContain('Season 2 · 10 episodes');
    expect(rows(s, 'seasons')[2]?.getAttribute('aria-current')).toBe('true');
  });

  it('the last one watched: Play the next, across seasons', async () => {
    const library = fakeShowLibrary(played([1, 4, { watched: true }]));
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Play S02E01')).toBeDefined();
    expect(s.text()).toContain('Season 2 · 10 episodes');
  });

  it('every episode watched: Watch again from S01E01', async () => {
    const all15 = SEASONS.map((e) => [e.season, e.number, { watched: true }] as const);
    const library = fakeShowLibrary(played(...all15));
    const s = await startShow({ catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.button('Watch again from S01E01')).toBeDefined();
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
    // "✓ Watched" at the end of the title line: the tick a shape, the word said once.
    expect(mark(watched)).toBe('Watched');
    expect(watched?.querySelector('[style*="--at"]')).toBeNull();
    // 750 s of 2,400: the bar under the words and "12:30 of 40:00" at the title line's end.
    expect(mark(started)).toBe('12:30 of 40:00');
    expect(started?.querySelector('[style*="--at: 0.31"]')).not.toBeNull();
    expect(started?.textContent).not.toContain('Watched');
    // No duration known: the words without a bar.
    expect(mark(untimed)).toBe('In progress');
    expect(untimed?.querySelector('[style*="--at"]')).toBeNull();
    // 60 s, and never played: nothing.
    for (const row of [barely, fresh]) {
      expect(mark(row)).toBeUndefined();
      expect(row?.querySelector('[style*="--at"]')).toBeNull();
    }
  });

  it('a position saved while the page is open moves the bar and its words', async () => {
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
    expect(mark(started)).toBe('30:00 of 40:00');
    expect(started?.querySelector('[style*="--at: 0.75"]')).not.toBeNull();
  });

  it('in French: « Vu », « 12:30 sur 40:00 »', async () => {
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
    expect(mark(watched)).toBe('Vu');
    expect(mark(started)).toBe('12:30 sur 40:00');
  });
});

describe('playing an episode (US-42)', () => {
  it('the main button resumes where the library says, with the series’ ID; Back returns to it', async () => {
    const library = fakeShowLibrary(played([2, 4, { positionSec: 750 }]));
    const s = await startShow({ uiMode: 'tv', catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    expect(s.focused()).toBe('main');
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
    expect(s.text()).toContain('Season 2 · 10 episodes');
    expect(s.focused()).toBe('main');
  });

  it('an episode row plays that episode from its own resume point; Back comes back to it', async () => {
    const library = fakeShowLibrary(played([1, 3, { positionSec: 300, updatedAt: 1 }]));
    const s = await startShow({ uiMode: 'tv', catalogue: answering(), library: library.service });
    await s.choose(chosenShow('42'));
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    // The list is entered on the next episode: S01E03, under way.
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
    sync(() => s.button('Play S01E01').click());
    await settle();
    expect(s.playback.play).not.toHaveBeenCalled();
  });
});

describe('the focus map (05 §4.9, §5.4)', () => {
  it('TV: main · ‹ Back above · episodes below · seasons on their left; the header shrinks', async () => {
    const s = await startShow({ uiMode: 'tv', catalogue: answering() });
    await s.choose(chosenShow('42'));
    const slider = all(s.host, 'slider')[0];
    const line = all(s.host, 'compactLine')[0];
    const collapsed = (): boolean =>
      slider?.classList.contains(styles['collapsed'] ?? '-') === true;
    expect(s.focused()).toBe('main');
    s.press('up');
    expect(s.focused()).toBe('back');
    s.press('down');
    expect(s.focused()).toBe('main');
    expect(collapsed()).toBe(false);
    s.press('down');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(0);
    expect(collapsed()).toBe(true);
    expect(line?.classList.contains(styles['shown'] ?? '-')).toBe(true);
    expect(line?.textContent).toBe('Series 42 · Season 1');
    // Left: the seasons, on the selected one; moving through them shows their episodes at once.
    s.press('left');
    expect(s.focused()).toBe('seasons');
    expect(s.index()).toBe(1);
    s.press('down');
    expect(s.index()).toBe(2);
    expect(s.text()).toContain('Season 2 · 10 episodes');
    expect(line?.textContent).toBe('Series 42 · Season 2');
    // The row that became the selected one under the focus still shows the focus.
    expect(rows(s, 'seasons')[2]?.classList.contains('is-focused')).toBe(true);
    expect(rows(s, 'seasons')[2]?.getAttribute('aria-current')).toBe('true');
    s.press('right');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(0);
    // Up from the first episode: the header, at full size again.
    s.press('up');
    expect(s.focused()).toBe('main');
    expect(collapsed()).toBe(false);
  });

  it('OK on a season shows it and moves into its episodes', async () => {
    const s = await startShow({ uiMode: 'tv', catalogue: answering() });
    await s.choose(chosenShow('42'));
    s.press('down');
    s.press('left');
    s.press('up');
    expect(s.focused()).toBe('seasons');
    expect(s.index()).toBe(0);
    await s.ok();
    expect(s.focused()).toBe('episodes-0');
    expect(s.text()).toContain('Specials · 1 episode');
  });

  it('the episode list is entered again where it was left, per season', async () => {
    const s = await startShow({ uiMode: 'tv', catalogue: answering() });
    await s.choose(chosenShow('42'));
    s.press('down');
    s.press('down');
    s.press('down');
    expect(s.index()).toBe(2);
    s.press('left');
    s.press('right');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(2);
    // Another season, and back to this one: its place is kept too.
    s.press('left');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(0);
    s.press('left');
    s.press('up');
    s.press('right');
    expect(s.focused()).toBe('episodes-1');
    expect(s.index()).toBe(2);
  });

  it('Back from the player keeps the season picked and the episode played', async () => {
    const s = await startShow({ uiMode: 'tv', catalogue: answering() });
    await s.choose(chosenShow('42'));
    s.press('down');
    s.press('left');
    s.press('down');
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(1);
    await s.ok();
    expect(s.playback.last().item.id).toBe(episode(2, 2).id);
    s.press('back');
    await settle();
    expect(s.writes[s.writes.length - 1]).toBe('#/show/42');
    expect(s.text()).toContain('Season 2 · 10 episodes');
    expect(s.focused()).toBe('episodes-2');
    expect(s.index()).toBe(1);
  });

  it('Back from the page: the grid, on the poster it came from', async () => {
    const catalogue = answering(showDetail('3', season(1, 2)));
    catalogue.categories.mockResolvedValue(cached(categories(2, 'series')));
    catalogue.items.mockResolvedValue(cached(seriesList(8)));
    const s = await startShow({ uiMode: 'tv', catalogue });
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
  it('TV: 250 episodes render a window of rows, and the last one is reached', async () => {
    const s = await startShow({
      uiMode: 'tv',
      catalogue: answering(showDetail('42', season(1, 250))),
    });
    await s.choose(chosenShow('42'));
    expect(s.text()).toContain('Season 1 · 250 episodes');
    expect(rows(s, 'episodes-1').length).toBeLessThan(40);
    s.press('down');
    for (let i = 0; i < 249; i += 1) s.press('down');
    expect(s.index()).toBe(249);
    expect(rows(s, 'episodes-1').length).toBeLessThan(40);
    expect(plain(s.text())).toContain('250 · Episode Title 1.250');
  }, 30_000);

  it('TV: held, Up or Down crosses them, and the pill says where (US-14 AC2)', async () => {
    const s = await startShow({
      uiMode: 'tv',
      locale: 'fr-FR',
      catalogue: answering(showDetail('42', season(1, 250))),
    });
    await s.choose(chosenShow('42'));
    s.press('down');
    s.press('down', 'up');
    s.press('down');
    pass(s, dom, 3_000, 'down');
    const at = s.index() ?? 0;
    expect(at).toBeGreaterThan(40);
    expect(plain(s.text())).toContain(`${String(at + 1)} sur 250`);
    s.press('down', 'up');
    s.press('up');
    pass(s, dom, 6_000, 'up');
    expect(s.index()).toBe(0);
    expect(s.focused()).toBe('episodes-1');
  });

  it('desktop: a short season is as tall as its rows, a long one scrolls in a box of its own', async () => {
    const short = await startShow({ catalogue: answering(showDetail('42', season(1, 4))) });
    await short.choose(chosenShow('42'));
    const box = (s: Show): HTMLElement | undefined =>
      rows(s, 'episodes-1')[0]?.closest<HTMLElement>(`.${styles['box'] ?? '-'}`) ?? undefined;
    // 8 + 4 × 112 + 3 × 8 + 8 design px.
    expect(box(short)?.style.blockSize).toBe('30.5rem');
    stopShows();
    const long = await startShow({ catalogue: answering(showDetail('42', season(1, 250))) });
    await long.choose(chosenShow('42'));
    expect(box(long)?.style.blockSize).toBe('calc(100vh - 8rem)');
    expect(rows(long, 'episodes-1').length).toBeLessThan(40);
  });
});

describe('the phone (05 §4.9 compact, §5.8)', () => {
  /** A narrow window: the compact layout. */
  const narrow = (): void => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  };

  it('Season 1 ▾ opens the seasons in a sheet; a tap shows that season and closes it', async () => {
    narrow();
    const s = await startShow({ uiMode: 'touch', catalogue: answering() });
    await s.choose(chosenShow('42'));
    expect(all(s.host, 'hero')).toHaveLength(0);
    expect(all(s.host, 'seasonBar')[0]?.textContent).toContain('4 episodes');
    expect(rows(s, 'seasons')).toHaveLength(0);
    expect(plain(picker(s)?.textContent)).toBe(`${showEn['show.season.pick']}:1`);
    sync(() => picker(s)?.click());
    await settle();
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain('Specials');
    const second = [...(sheet?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent?.trim() === 'Season 2',
    );
    sync(() => second?.click());
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(all(s.host, 'seasonBar')[0]?.textContent).toContain('10 episodes');
    expect(rows(s, 'episodes-2')).toHaveLength(10);
    expect(s.button('Play S01E01').classList.contains(styles['actionWide'] ?? '-')).toBe(true);
  });

  it('phone rows are 96 tall with the kit’s 128 × 72 still, a tablet’s 112 (05 §3.3)', async () => {
    const box = (s: Show): HTMLElement | undefined =>
      rows(s, 'episodes-1')[0]?.closest<HTMLElement>(`.${styles['box'] ?? '-'}`) ?? undefined;
    narrow();
    const phone = await startShow({
      uiMode: 'touch',
      catalogue: answering(showDetail('42', season(1, 4))),
    });
    await phone.choose(chosenShow('42'));
    // 4 × 96 + 3 × 8 design px.
    expect(box(phone)?.style.blockSize).toBe('25.5rem');
    stopShows();
    // A tablet (05 §3.1): narrower than the two columns' 900, as wide as the tokens' tablet.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 600px) and (min-height: 500px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const tablet = await startShow({
      uiMode: 'touch',
      catalogue: answering(showDetail('42', season(1, 4))),
    });
    await tablet.choose(chosenShow('42'));
    expect(all(tablet.host, 'seasonBar')).toHaveLength(1);
    // 4 × 112 + 3 × 8.
    expect(box(tablet)?.style.blockSize).toBe('29.5rem');
    // The kit draws the phone's row under the negation of that query.
    expect(rowsCss).toMatch(
      /@media not all and \(min-width: 600px\) and \(min-height: 500px\) \{[^@]*\.still,\s*:root\[data-ui='touch'\] \.stillSkeleton \{\s*inline-size: 8rem;/,
    );
  });

  it('one season: its name, no picker', async () => {
    narrow();
    const s = await startShow({
      uiMode: 'touch',
      catalogue: answering(showDetail('42', season(1, 3))),
    });
    await s.choose(chosenShow('42'));
    expect(picker(s)).toBeNull();
    expect(all(s.host, 'seasonBar')[0]?.textContent).toBe('Season 13 episodes');
  });
});

describe('panels (05 §4.14, §4.15)', () => {
  it('the details fail: the header stays, a panel in the lists’ place, Try again loads them', async () => {
    const catalogue = showCatalogue();
    catalogue.seriesDetail.mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'load-detail')),
    );
    const s = await startShow({ uiMode: 'tv', catalogue });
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
    const s = await startShow({ uiMode: 'tv', catalogue });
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
    const s = await startShow({ uiMode: 'tv', catalogue: answering(showDetail('42', [])) });
    await s.choose(chosenShow('42'));
    expect(s.text()).toContain(showEn['show.empty']);
    expect(() => s.button(showEn['show.play'])).toThrow();
    expect(s.focused()).toBe('empty-back');
    await s.ok();
    expect(s.writes[s.writes.length - 1]).toBe('#/series');
  });

  it('opened by its path, the provider knowing no such series: No longer available', async () => {
    const s = await startShow({
      uiMode: 'tv',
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
    const s = await startShow({ uiMode: 'tv', catalogue });
    await s.open('/show/92001');
    expect(title(s)).toBeNull();
    expect(s.focused()).toBe('main');
    pending.resolve(
      cached(
        showDetail('92001', season(1, 2), {
          summary: chosenShow('92001', { title: 'Example Series One' }),
        }),
      ),
    );
    await settle();
    expect(title(s)).toBe('Example Series One');
    expect(s.button('Play S01E01')).toBeDefined();
  });
});

describe('French', () => {
  it('writes the page in French', async () => {
    const s = await startShow({ catalogue: answering(), locale: 'fr-FR' });
    await s.choose(chosenShow('42'));
    expect(s.text()).toContain('Note de 8,1 sur 10');
    expect(s.text()).toContain('3 saisons');
    expect(s.text()).toContain('Saison 1 · 4 épisodes');
    expect(s.text()).toContain('Épisodes spéciaux');
    expect(s.button('Lecture S01E01')).toBeDefined();
  });
});
