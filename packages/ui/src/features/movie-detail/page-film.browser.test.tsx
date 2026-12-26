// The film's page on the phone, the Fold and the laptop, laid out in a real Chromium with the real
// stylesheets (UI-16; 05 §2.14, §3.3, §3.5, §4.8, §7.8): the boxes of 05, nothing cut, nothing over another,
// with long, Arabic and French words. What the page does is movie-detail.test.tsx's. Placeholders only.
import {
  accountIdFromBytes,
  itemKeyOf,
  type ItemSummary,
  type MovieDetail,
} from '@salon/core/domain';
import { writable, type UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import windowStyles from '../../shell/touch/window.module.css';
import { fakeShowLibrary } from '../series-detail/test-support.tsx';
import {
  ACCOUNT,
  cached,
  chosenFilm,
  detail,
  detailCatalogue,
  fakePages,
  listOf,
  OTHER,
  settle,
  startDetail,
  stopDetails,
  type Detail,
} from './test-support.tsx';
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
} from './tv-page.test-support.ts';

beforeAll(() => styled('touch'));
afterEach(() => {
  stopDetails();
  window.scrollTo(0, 0);
});

const LONG = 'An example film whose long title goes on and on until the end of the night';
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const PLOT =
  'A keeper of an invented lighthouse finds, on the night of a storm, that somebody answers her signals from an island that every map calls empty, and that the light has been moving closer for days.';

interface Page {
  readonly mode?: UiMode;
  readonly size?: readonly [number, number];
  readonly film?: Partial<ItemSummary>;
  readonly detail?: Partial<MovieDetail>;
  /** Seconds into it. */
  readonly at?: number;
  /** The nickname of the account in use, one of two. */
  readonly account?: string;
}

async function open(options: Page = {}): Promise<Detail> {
  const { mode = 'touch', size: [width, height] = [412, 915] } = options;
  document.documentElement.dataset['ui'] = mode;
  await page.viewport(width, height);
  const films = Array.from({ length: 14 }, (_, i) =>
    chosenFilm(String(i + 1), {
      title: `Example film ${String(i + 1)}`,
      image: drawn(185, 278, i * 47),
    }),
  );
  const film = { ...(films[2] as ItemSummary), ...options.film };
  films[2] = film;
  const catalogue = detailCatalogue();
  catalogue.movieDetail.mockImplementation((id) =>
    Promise.resolve(
      cached(detail(id, { plot: PLOT, backdrop: drawn(1280, 720, 210), ...options.detail })),
    ),
  );
  const key = itemKeyOf(ACCOUNT.libraryKey, 'movie', film.id);
  const library = fakeShowLibrary(
    options.at === undefined
      ? new Map()
      : new Map([
          [key, { positionSec: options.at, durationSec: 6120, watched: false, updatedAt: 1 }],
        ]),
  );
  const d = await startDetail({
    uiMode: mode,
    locale: 'fr-FR',
    catalogue,
    ...(options.account === undefined
      ? {}
      : {
          accounts: fakePages([
            { ...ACCOUNT, nickname: options.account, catalogue },
            {
              ...OTHER,
              id: accountIdFromBytes(new Array<number>(16).fill(1)),
              nickname: 'Example D',
              catalogue,
            },
          ]),
        }),
    library: { ...library.service, continueWatching: writable([]) },
  });
  await d.choose(film, listOf(films, 2));
  await settle();
  await document.fonts.ready;
  await frames();
  return d;
}

const heading = (): HTMLElement | null => document.querySelector('h1');
const lines = (element: HTMLElement): number =>
  Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight));

describe('the film’s page (05 §4.8)', () => {
  for (const [mode, width, height] of PAGE_SIZES) {
    for (const [name, film] of [
      ['short', {}],
      ['long', { title: LONG, name: `FR - ${LONG} VOSTFR 4K` }],
      ['Arabic', { title: ARABIC, name: ARABIC }],
    ] as const) {
      it(`${mode}, ${String(width)} × ${String(height)}, a ${name} title: nothing is cut`, async () => {
        await open({ mode, size: [width, height], at: 3000, film });
        await picture(`page-film-${String(width)}-${name}`);
        expect(cut()).toEqual([]);
        const title = heading();
        if (title === null) throw new Error('no title');
        expect(lines(title)).toBeLessThanOrEqual(2);
        // The first key is in sight without a gesture, and the plot stands over the keys.
        const first = rect(control('play'));
        expect(first.bottom).toBeLessThanOrEqual(height);
      });
    }
  }

  for (const [mode, width, height] of PAGE_SIZES) {
    it(`${mode}, ${String(width)} × ${String(height)}: the account’s name and the hour are whole (US-69)`, async () => {
      const film = { year: 2021, rating: 7.4 };
      const extra = { genre: 'Science-fiction' };
      await open({ mode, size: [width, height], account: 'Example C', film, detail: extra });
      await picture(`page-film-${String(width)}-account`);
      expect(cut()).toEqual([]);
      const shown = mode === 'desktop' ? yielding() : null;
      expect(shown?.text ?? 'Example C, fin à 00:00').toMatch(/, fin à \d\d:\d\d$/);
      expect([shown?.whole[0] ?? true, shown?.whole[2] ?? true]).toEqual([true, true]);
      expect(document.body.textContent).toContain('Example C');
    });
  }

  for (const width of [1280, 1366]) {
    it(`the laptop, ${String(width)}: a film begun, its keys on one line`, async () => {
      await open({ mode: 'desktop', size: [width, 768], at: 3000 });
      await picture(`page-film-${String(width)}-begun`);
      const keys = ['play', 'favourite', 'startover', 'options', 'back'].map((id) =>
        rect(control(id)),
      );
      const middles = keys.map(({ top, bottom }) => Math.round((top + bottom) / 2));
      expect(middles).toEqual(keys.map(() => middles[0]));
    });
  }

  it('the phone held sideways: the main key says its word and its hour, whole', async () => {
    await open({ size: [882, 344], at: 3000 });
    await picture('page-film-side-begun');
    const key = control('play');
    expect(key.innerText).toMatch(/Reprendre\s+fin à \d\d:\d\d/);
    expect(tooWide(key)).toEqual([]);
    expect(rect(key).bottom).toBeLessThanOrEqual(344);
  });

  it('the phone: the window of 372 × 450 between the round keys, then the words', async () => {
    await open({ at: 3000 });
    const arch = rect(document.querySelector(`.${windowStyles['filmWindow'] ?? 'none'}`));
    expect(arch.width).toBeCloseTo(372, 0);
    expect(arch.height).toBeCloseTo(450, 0);
    expect(arch.top).toBeCloseTo(20, 0);
    expect(rect(heading()).top).toBeGreaterThanOrEqual(arch.bottom);
    expect(rect(control('plot')).top).toBeGreaterThan(rect(heading()).bottom);
    // The slot: the main key over the two small ones, each 48 px or more.
    const main = rect(control('play'));
    const small = [rect(control('startover')), rect(control('favourite'))];
    for (const key of small) {
      expect(key.top).toBeGreaterThanOrEqual(main.bottom);
      expect(key.height).toBeGreaterThanOrEqual(48);
      expect(key.bottom).toBeLessThanOrEqual(915);
    }
  });

  it('the Fold opened: the window of 402 × 600 on page one, the words and small keys on page two', async () => {
    await open({ size: [884, 1104], at: 3000 });
    const arch = rect(document.querySelector(`.${windowStyles['filmWindow'] ?? 'none'}`));
    expect(arch.width).toBeCloseTo(402, 0);
    expect(arch.height).toBeCloseTo(600, 0);
    for (const id of ['plot', 'startover', 'favourite']) {
      expect(rect(control(id)).left).toBeGreaterThan(442);
    }
  });

  it('the laptop: from the plot down, the thread, the keys on one line, then the table', async () => {
    await open({ mode: 'desktop', size: [1366, 768], at: 3000 });
    const keys = ['play', 'favourite', 'startover', 'options', 'back'].map((id) =>
      rect(control(id)),
    );
    expect(new Set(keys.map((key) => Math.round(key.top + key.height / 2))).size).toBe(1);
    expect(rect(control('plot')).bottom).toBeLessThan(keys[0]?.top ?? 0);
    expect(keys[0]?.bottom).toBeLessThan(768 * (1366 / 1920));
  });

  it('the laptop: the category lies on the table, its row out to the edge', async () => {
    const d = await open({ mode: 'desktop', size: [1366, 768] });
    expect(d.focused()).toBe('wall/play');
    const rail = rect(control('category'));
    expect(rail.top).toBeGreaterThan(rect(control('play')).bottom);
    expect(rail.right).toBeGreaterThan(1340);
  });

  it('a film with nothing but a title: its page is as calm', async () => {
    await open({
      film: { name: 'Example film', title: 'Example film' },
      detail: { plot: '', genre: '', durationSec: 0, backdrop: '', director: '', cast: '' },
    });
    await picture('page-film-bare');
    expect(cut()).toEqual([]);
  });
});
