// The series' page on the phone, the Fold and the laptop, laid out in a real Chromium with the real
// stylesheets (UI-16; 05 §2.14, §3.3, §3.5, §4.9, §7.8): the boxes of 05, nothing cut, nothing over another,
// with long, Arabic and French words. What the page does is series-detail.test.tsx's, what a finger and a
// wheel do series-scroll.browser.test.tsx's. Placeholders only.
import { itemKeyOf, type ItemSummary } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import windowStyles from '../../shell/touch/window.module.css';
import {
  control,
  cut,
  drawn,
  frames,
  PAGE_SIZES,
  picture,
  rect,
  styled,
  tooWide,
  yielding,
} from '../movie-detail/tv-page.test-support.ts';
import {
  ACCOUNT,
  cached,
  chosenShow,
  episode,
  fakeShowLibrary,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
  type Show,
} from './test-support.tsx';

beforeAll(() => styled('touch'));
afterEach(() => {
  stopShows();
  window.scrollTo(0, 0);
});

const LONG = 'An example series whose long title goes on and on until the end of the night';
const ARABIC = 'مسلسل المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const PLOT =
  'Two invented friends open a small restaurant in a town that does not want it, and learn that the kitchen is the easy part.';

async function open(
  mode: UiMode,
  [width, height]: readonly [number, number],
  show: Partial<ItemSummary> = {},
  seasons = 3,
): Promise<Show> {
  document.documentElement.dataset['ui'] = mode;
  await page.viewport(width, height);
  const episodes = Array.from({ length: seasons * 8 }, (_, i) =>
    episode(Math.floor(i / 8) + 1, (i % 8) + 1, {
      image: drawn(300, 169, i * 31),
      title: i % 3 === 0 ? LONG : `Example episode ${String(i + 1)}`,
      plot: PLOT,
    }),
  );
  const catalogue = showCatalogue();
  catalogue.seriesDetail.mockResolvedValue(
    cached(showDetail('42', episodes, { plot: PLOT, backdrop: drawn(1280, 720, 300) })),
  );
  const key = (s: number, n: number) => itemKeyOf(ACCOUNT.libraryKey, 'episode', episode(s, n).id);
  const library = fakeShowLibrary(
    new Map([
      [key(2, 1), { positionSec: 0, durationSec: 2400, watched: true, updatedAt: 1 }],
      [key(2, 2), { positionSec: 750, durationSec: 2400, watched: false, updatedAt: 2 }],
    ]),
  );
  const s = await startShow({
    uiMode: mode,
    locale: 'fr-FR',
    catalogue,
    library: library.service,
  });
  await s.choose(chosenShow('42', { image: drawn(185, 278, 120), ...show }));
  await settle();
  await document.fonts.ready;
  await frames();
  return s;
}

const heading = (): HTMLElement | null => document.querySelector('h1');
const rows = (): HTMLElement[] => [
  ...control('episodes-2').querySelectorAll<HTMLElement>('[data-focus-index]'),
];

describe('the series’ page (05 §4.9)', () => {
  for (const [mode, width, height] of PAGE_SIZES) {
    for (const [name, show] of [
      ['short', {}],
      ['long', { title: LONG, name: `FR - ${LONG} VOSTFR 4K` }],
      ['Arabic', { title: ARABIC, name: ARABIC }],
    ] as const) {
      it(`${mode}, ${String(width)} × ${String(height)}, a ${name} title: nothing is cut`, async () => {
        await open(mode, [width, height], show);
        await picture(`page-series-${String(width)}-${name}`);
        expect(cut()).toEqual([]);
        // The page opens at its top, its main key in sight.
        expect(scrollY).toBe(0);
        expect(rect(control('main')).bottom).toBeLessThanOrEqual(height);
        // 112 from one row to the next, and none over the next.
        const [first, second] = rows();
        expect(rect(second).top - rect(first).top).toBeCloseTo(112, 0);
        expect(rect(first).bottom).toBeLessThanOrEqual(rect(second).top);
      });
    }
  }

  for (const [mode, width, height] of PAGE_SIZES.filter(([each]) => each === 'desktop')) {
    it(`${mode}, ${String(width)} × ${String(height)}: a long episode’s name shortens, never the hour`, async () => {
      // The first of a season has the long name.
      await open(mode, [width, height], {}, 1);
      await picture(`page-series-${String(width)}-line`);
      const { text, whole } = yielding();
      expect(text).toMatch(/^Épisode 1, .*, fin à \d\d:\d\d$/);
      // A wall of 1,920 px has room for the whole of it.
      expect(whole).toEqual([true, width >= 1920, true]);
    });
  }

  it('the phone held sideways: the main key names its episode and its hour, whole', async () => {
    await open('touch', [882, 344]);
    await picture('page-series-side');
    const key = control('main');
    expect(key.innerText).toMatch(/Reprendre S2 É2\s+fin à \d\d:\d\d/);
    expect(tooWide(key)).toEqual([]);
    expect(rect(key).bottom).toBeLessThanOrEqual(344);
  });

  it('the phone: the window of 372 × 300, the title, the plot, the seasons, the episodes', async () => {
    await open('touch', [412, 915]);
    const arch = rect(document.querySelector(`.${windowStyles['seriesWindow'] ?? 'none'}`));
    expect(arch.width).toBeCloseTo(372, 0);
    expect(arch.height).toBeCloseTo(300, 0);
    const tops = [heading(), control('plot'), control('season-2'), rows()[0]].map(
      (each) => rect(each).top,
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(tops[0]).toBeGreaterThanOrEqual(arch.bottom);
  });

  it('the phone: the line takes the title once the page’s own has gone up', async () => {
    await open('touch', [412, 915], { title: LONG });
    const line = (): string => document.querySelector('header p')?.textContent ?? '';
    expect(line()).toBe('');
    window.scrollTo(0, document.documentElement.scrollHeight);
    await frames(8);
    expect(rect(heading()).bottom).toBeLessThan(76);
    expect(line()).toContain('An example series');
    window.scrollTo(0, 0);
    await frames(8);
    expect(line()).toBe('');
  });

  it('the Fold opened: page one stays in sight while the episodes go by', async () => {
    await open('touch', [884, 1104]);
    expect(rect(rows()[0]).left).toBeGreaterThan(442);
    const before = rect(heading()).top;
    window.scrollTo(0, 200);
    await frames();
    expect(scrollY).toBeGreaterThan(20);
    expect(rect(heading()).top).toBeCloseTo(before, 0);
  });

  it('past six seasons, one key for them all', async () => {
    await open('touch', [412, 915], {}, 9);
    expect(control('season').textContent).toBe('Saison 2');
    expect(cut()).toEqual([]);
  });

  it('the laptop: arrives on the main key, the rows on the table', async () => {
    const s = await open('desktop', [1366, 768]);
    expect(s.focused()).toBe('wall/main');
    expect(rect(rows()[0]).top).toBeGreaterThan(rect(control('main')).bottom);
  });
});
