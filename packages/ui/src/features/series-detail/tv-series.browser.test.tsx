// The series' page on the TV laid out in a real Chromium with the real stylesheets (UI-16; 05 §3.2, §4.9):
// the wall's lines and its keys over the table, the cards and the seasons on it, many seasons under the
// focus, French words. What the page does is tv-series.test.tsx's. Placeholders only.
import { itemKeyOf, type Episode, type ItemSummary } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import {
  box,
  control,
  drawn,
  frames,
  picture,
  styled,
  TV_SIZES,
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

beforeAll(styled);
afterEach(stopShows);

const LONG = 'An example series whose long title goes on and on until the end of the night';
const PLOT =
  'Two friends open a small restaurant in a city that does not want it, and learn that the kitchen is the easy part of an invented evening, which never seems to end for anybody.';

const season = (number: number, count: number): Episode[] =>
  Array.from({ length: count }, (_, i) =>
    episode(number, i + 1, { image: drawn(400, 225, number * 60 + i * 23) }),
  );

interface Page {
  readonly size?: readonly [number, number];
  readonly show?: Partial<ItemSummary>;
  readonly episodes?: readonly Episode[];
}

async function open(options: Page = {}): Promise<Show> {
  const [width, height] = options.size ?? [1920, 1080];
  await page.viewport(width, height);
  const catalogue = showCatalogue();
  const episodes = options.episodes ?? [...season(1, 8), ...season(2, 9), ...season(3, 6)];
  catalogue.seriesDetail.mockResolvedValue(
    cached(showDetail('42', episodes, { plot: PLOT, backdrop: drawn(1280, 720, 160) })),
  );
  const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'episode', id);
  const watched = { positionSec: 2400, durationSec: 2400, watched: true, updatedAt: 1 };
  const library = fakeShowLibrary(
    new Map([
      [key('201'), watched],
      [key('202'), watched],
      [key('203'), watched],
      [key('204'), { positionSec: 1500, durationSec: 2400, watched: false, updatedAt: 2 }],
    ]),
  );
  const s = await startShow({
    uiMode: 'tv',
    locale: 'fr-FR',
    catalogue,
    library: library.service,
  });
  await s.choose(chosenShow('42', { title: 'Example Series', ...options.show }));
  await settle();
  await document.fonts.ready;
  await frames();
  return s;
}

describe('the series’ page on the TV (05 §4.9)', () => {
  for (const size of TV_SIZES) {
    it(`${String(size[0])} px: the wall over the table, the cards and the seasons on it`, async () => {
      const s = await open({ size });
      await picture(`series-${String(size[0])}`);
      expect(s.table()).toBe('660');
      expect(box(document.querySelector('main')).top).toBeCloseTo(662, 0);
      expect(s.focused()).toBe('episodes-2');
      expect(s.index()).toBe(3);
      const list = control('episodes-2');
      const third = box(list.querySelector('[data-focus-index="2"]'));
      expect(third.left).toBeCloseTo(96, 0);
      expect(third.right - third.left).toBeCloseTo(400, 0);
      expect(third.top).toBeCloseTo(702, 0);
      expect(third.bottom - third.top).toBeCloseTo(225, 0);
      expect(box(control('wall/favourite')).bottom).toBeLessThan(652);
      const seasons = box(control('season-2'));
      expect((seasons.top + seasons.bottom) / 2).toBeCloseTo(998, -1);
    });
  }

  for (const size of TV_SIZES) {
    it(`${String(size[0])} px: a long episode’s name shortens, never the hour`, async () => {
      for (const [title, cut] of [
        ['Example Detective S01E01', undefined],
        [LONG, true],
      ] as const) {
        const [first, ...others] = season(1, 3);
        await open({ size, episodes: [{ ...(first as Episode), title }, ...others] });
        await picture(`series-line-${String(size[0])}-${cut === true ? 'long' : 'usual'}`);
        const { text, whole } = yielding();
        expect(text).toMatch(/^Épisode 1, .*, fin à \d\d:\d\d$/);
        expect([whole[0], whole[2]]).toEqual([true, true]);
        if (cut) expect(whole[1]).toBe(false);
        stopShows();
      }
    });
  }

  it('the longest title, chips, and thirty seasons: nothing over another', async () => {
    const s = await open({
      show: { title: LONG, name: `FR - ${LONG} VOSTFR 4K` },
      episodes: Array.from({ length: 30 }, (_, i) => season(i + 1, 2)).flat(),
    });
    await picture('series-long');
    expect(box(control('wall/favourite')).bottom).toBeLessThan(652);
    s.press('down');
    for (let i = 0; i < 24; i++) s.press('right');
    await frames();
    await picture('series-seasons');
    const on = box(control(s.focused() ?? ''));
    expect(on.left).toBeGreaterThanOrEqual(96 - 24);
    expect(on.right).toBeLessThanOrEqual(1920 - 96);
  });
});
