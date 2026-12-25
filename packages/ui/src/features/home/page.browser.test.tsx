// Home's page laid out in a real Chromium with the real stylesheets (UI-14; 05 §2.14 to §2.17, §4.5,
// §7.8), at the sizes of the phone, the smallest phone, the Fold and the laptop: nothing wider than the
// screen, no word cut, the ⋯ a target of 48 px outside its card, a long Arabic title beside its ⋯, the
// first card of a row at the page's margin, and the evening's rows under their hours and across the line
// of now. happy-dom lays nothing out: what stands where is page.test.tsx's. Placeholders only.
import type { Programme } from '@salon/core/domain';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import styles from './page.module.css';
import {
  episode,
  favourite,
  inProgress,
  lastChannel,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  type HomeHarness,
  type HomeOptions,
} from './test-support.tsx';

beforeAll(async () => {
  addGlobalStyles();
  // The app's own font: a word is as wide here as on the device, whatever this machine has.
  const fonts = document.createElement('style');
  fonts.textContent = appFontCss();
  document.head.prepend(fonts);
  await latinFontLoaded();
});
afterEach(stopHome);

/** "The film of the example, and its long title that never ends in the night". */
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const LONG = 'An example film with a long title that goes on and on';
const MINUTE = 60_000;
/** The device's own hour, whatever its zone. */
const EVENING = new Date(2026, 0, 5, 21, 14).getTime();

const film = (id: string, updatedAt: number, title = `Film ${id}`) =>
  inProgress('movie', id, { updatedAt, snapshot: { title } });
const programme = (title: string, from: number, minutes: number): Programme => ({
  channelId: 'guide',
  title,
  start: EVENING + from * MINUTE,
  end: EVENING + (from + minutes) * MINUTE,
});

const FULL: HomeOptions = {
  laidOut: true,
  locale: 'fr-FR',
  at: EVENING,
  continueWatching: [
    film('1', 9, LONG),
    film('2', 8, ARABIC),
    film('3', 7),
    film('4', 6),
    film('5', 5),
    film('6', 4),
  ],
  records: [played(episode('40', 1, 1), 2990, 5)],
  seriesDetails: [seriesDetail('40')],
  live: Array.from({ length: 7 }, (_, i) => favourite('live', String(i + 1), {}, 9 - i)),
  movie: Array.from({ length: 12 }, (_, i) => favourite('movie', String(i + 10), {}, 20 - i)),
  series: [favourite('series', '20')],
  lastChannel: lastChannel('7'),
  programmes: {
    '1': [programme('Le journal', -14, 30), programme(LONG, 16, 120)],
    '2': [programme(ARABIC, -40, 105)],
    '3': [programme('Le film', -90, 300)],
  },
};

const SIZES = {
  phone: [412, 915],
  middle: [360, 800],
  usual: [375, 812],
  small: [344, 882],
  narrowPages: [744, 1000],
  pages: [800, 1000],
  fold: [884, 1104],
  laptop: [1366, 768],
} as const;
type Size = keyof typeof SIZES;

const frames = async (count = 4): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

const EMPTY: HomeOptions = { laidOut: true, at: EVENING };

async function open(size: Size, options: HomeOptions = FULL): Promise<HomeHarness> {
  const [width, height] = SIZES[size];
  await page.viewport(width, height);
  const s = await startHome({ ...options, mode: size === 'laptop' ? 'desktop' : 'touch' });
  await document.fonts.ready;
  await frames();
  sync(() => s.clock.advance(EPG_DELAY_MS));
  await frames();
  return s;
}

const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
const all = (s: HomeHarness, name: keyof typeof styles): HTMLElement[] => [
  ...s.host.querySelectorAll<HTMLElement>(`.${String(styles[name] ?? 'none')}`),
];
/** Where the letters stand, whatever their box. */
const letters = (element: Element | null | undefined): DOMRect => {
  const text = document.createRange();
  text.selectNodeContents(element as Element);
  return text.getBoundingClientRect();
};
const control = (s: HomeHarness, id: string): HTMLElement => {
  const found = s.host.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (found === null) throw new Error(`no "${id}"`);
  return found;
};

describe.each(['phone', 'small', 'fold', 'laptop'] as const)('on the %s, in French', (size) => {
  it('nothing is wider than the screen, and no heading, tab or key is cut', async () => {
    const s = await open(size);
    const { scrollWidth, clientWidth } = document.documentElement;
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    for (const word of s.host.querySelectorAll<HTMLElement>('h1, h2, nav span, main button span')) {
      // The names a provider gives end in an ellipsis; ours never do.
      if (word.textContent === '' || getComputedStyle(word).textOverflow === 'ellipsis') continue;
      if (getComputedStyle(word).position === 'absolute') continue;
      if (word.closest(`.${styles['rowLine'] ?? 'none'}`) !== null) continue;
      expect(word.scrollWidth, word.textContent ?? '').toBeLessThanOrEqual(word.clientWidth + 1);
    }
  });

  it('every ⋯ is a target of 48 px, beside its card’s key and never in it', async () => {
    const s = await open(size);
    const mores = [...s.host.querySelectorAll<HTMLElement>('main [aria-haspopup="menu"]')];
    expect(mores.length).toBeGreaterThan(3);
    // A mouse's may be smaller (05 §2.16).
    const least = size === 'laptop' ? 32 : 48;
    for (const more of mores) {
      expect(box(more).width).toBeGreaterThanOrEqual(least);
      expect(box(more).height).toBeGreaterThanOrEqual(least);
      expect(more.parentElement?.closest('button')).toBeNull();
    }
  });

  it('an empty Home: five whole tiles in the screen', async () => {
    const s = await open(size, { laidOut: true, locale: 'fr-FR' });
    const tiles = all(s, 'tile');
    expect(tiles).toHaveLength(5);
    const [width] = SIZES[size];
    for (const tile of tiles) {
      expect(box(tile).left).toBeGreaterThanOrEqual(0);
      expect(box(tile).right).toBeLessThanOrEqual(width);
      for (const word of tile.querySelectorAll('span')) {
        expect(word.scrollWidth, word.textContent ?? '').toBeLessThanOrEqual(word.clientWidth + 1);
      }
    }
  });
});

describe.each(['phone', 'usual', 'middle', 'small', 'narrowPages', 'pages', 'fold'] as const)(
  'an empty Home on touch, on the %s',
  (size) => {
    it.each([
      ['fr-FR', 'Ce que vous commencez vous attendra ici'],
      ['en-GB', 'What you start watching will wait for you here'],
    ] as const)('its sentence is whole, in the window (%s)', async (locale, words) => {
      const s = await open(size, { ...EMPTY, locale });
      const sentence = [...s.host.querySelectorAll('p')].find((p) => p.textContent === words);
      const line = parseFloat(getComputedStyle(sentence as HTMLElement).lineHeight);
      // The letters go a pixel or two below the last line's box; a line that is cut is a whole one.
      const hidden = (sentence?.scrollHeight ?? 999) - (sentence?.clientHeight ?? 0);
      expect(hidden).toBeLessThan(line / 2);
      expect(box(sentence).height).toBeLessThanOrEqual(3 * line + 1);
      // On the window's straight sides, under the arch's rise.
      const window_ = box(all(s, 'lead')[0]);
      expect(box(sentence).top).toBeGreaterThan(window_.top + window_.height / 2);
    });

    it.each(['fr-FR', 'en-GB'] as const)(
      'each word has the tile’s own room after it (%s)',
      async (locale) => {
        const s = await open(size, { ...EMPTY, locale });
        const tiles = all(s, 'tile');
        expect(tiles).toHaveLength(5);
        for (const tile of tiles) {
          const word = tile.querySelector('button > span');
          const left = box(tile).right - letters(word).right;
          expect(left, word?.textContent ?? '').toBeGreaterThanOrEqual(11.5);
        }
      },
    );
  },
);

describe('the window’s title (05 §2.4, §7.8)', () => {
  it.each([
    ['Latin', LONG],
    ['Arabic', ARABIC],
  ])('a long one (%s): two lines at most, and never under its ⋯', async (_name, title) => {
    for (const size of ['phone', 'small', 'fold'] as const) {
      const s = await open(size, { ...FULL, continueWatching: [film('1', 9, title)] });
      const [words] = all(s, 'leadTitle');
      const dots = box(control(s, 'window.more').querySelector('svg'));
      const [window_] = all(s, 'leadWindow');
      const { lineHeight } = getComputedStyle(words as HTMLElement);
      expect(box(words).height, size).toBeLessThanOrEqual(2 * parseFloat(lineHeight) + 1);
      expect(box(words).right, size).toBeLessThanOrEqual(dots.left);
      expect(box(words).left).toBeGreaterThanOrEqual(box(window_).left);
      stopHome();
    }
  });

  it('a short one stands on one line, larger', async () => {
    const s = await open('phone', { ...FULL, continueWatching: [film('1', 9)] });
    const [short] = all(s, 'leadTitle');
    const size = parseFloat(getComputedStyle(short as HTMLElement).fontSize);
    stopHome();
    const long = await open('phone', { ...FULL, continueWatching: [film('1', 9, LONG)] });
    const [words] = all(long, 'leadTitle');
    expect(size).toBeGreaterThan(parseFloat(getComputedStyle(words as HTMLElement).fontSize));
  });
});

describe('a row that scrolls by itself (05 §2.16)', () => {
  it('starts at the page’s margin, runs to the screen’s edges, and keeps its swipe', async () => {
    const s = await open('phone');
    const strip = control(s, 'row.continue');
    const heading = [...s.host.querySelectorAll('h2')].find((h) => h.textContent === 'Continuer');
    const [first] = all(s, 'card');
    expect(box(first).left).toBeCloseTo(letters(heading).left, 0);
    expect(box(strip).left).toBe(0);
    expect(box(strip).right).toBe(412);
    // The page scrolls on under a finger that goes up on a row; a swipe along it never leaves it.
    expect(getComputedStyle(strip).overscrollBehaviorX).toBe('contain');
    expect(getComputedStyle(strip).overscrollBehaviorY).toBe('auto');
    const films = [...s.host.querySelectorAll('h2')].find((h) => h.textContent === 'Films favoris');
    const card = s.card('Film 10');
    expect(box(card).left).toBeCloseTo(letters(films).left, 0);
  });
});

describe('a row under the mouse (05 §4.5)', () => {
  /** "Continue" and the films: what a row scrolls in. */
  const rows = (s: HomeHarness): HTMLElement[] => [
    control(s, 'row.continue'),
    ...all(s, 'railViewport'),
  ];

  it('on the laptop each row that is longer than the page has its bar', async () => {
    const s = await open('laptop');
    const long = rows(s).filter((row) => row.scrollWidth > row.clientWidth);
    expect(long).toHaveLength(2);
    for (const row of long) {
      // Any other value, and Chromium leaves out the bar the stylesheet draws.
      expect(getComputedStyle(row).getPropertyValue('scrollbar-width')).toBe('auto');
      const bar = getComputedStyle(row, '::-webkit-scrollbar');
      expect(bar.display).not.toBe('none');
      expect(bar.height).toBe('8px');
      // Its colour comes with the mouse, from the row's own style: else Chromium doesn't draw it again.
      const colour = (): string => getComputedStyle(row).getPropertyValue('--bar').trim();
      expect(colour()).toBe('transparent');
      await userEvent.hover(row);
      expect(colour()).not.toBe('transparent');
    }
  });

  it.each(['phone', 'fold'] as const)('on the %s no row shows one', async (size) => {
    const s = await open(size);
    expect(rows(s).length).toBeGreaterThan(1);
    for (const row of rows(s)) {
      expect(getComputedStyle(row).getPropertyValue('scrollbar-width')).toBe('none');
    }
  });
});

describe('the phone turned on its side (05 §2.14)', () => {
  it('"Continue" starts with what the window showed, each time', async () => {
    const s = await open('small');
    const strip = control(s, 'row.continue');
    const first = (): HTMLElement | undefined => all(s, 'card')[0];
    for (let turn = 0; turn < 2; turn++) {
      expect(all(s, 'leadTitle')[0]?.textContent).toBe(LONG);
      expect(first()?.textContent).toContain(ARABIC);
      // Where the row was left, upright, doesn't matter.
      strip.scrollLeft = turn === 0 ? 0 : 400;
      await frames();
      await page.viewport(882, 344);
      await frames(8);
      expect(all(s, 'leadTitle')).toHaveLength(0);
      expect(first()?.textContent).toContain(LONG);
      expect(strip.scrollLeft).toBe(0);
      const heading = [...s.host.querySelectorAll('h2')].find((h) => h.textContent === 'Continuer');
      expect(box(first()).left).toBeCloseTo(letters(heading).left, 0);
      await page.viewport(344, 882);
      await frames(8);
      expect(strip.scrollLeft).toBe(0);
      expect(box(first()).left).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('the evening’s grid (05 §2.17)', () => {
  it.each(['fold', 'laptop'] as const)(
    'on the %s: rows of one height, what is on now at the line of now, under its hour',
    async (size) => {
      const s = await open(size);
      const rows = all(s, 'channelRow');
      // On the laptop the rows are asked for once they come into sight.
      rows[4]?.scrollIntoView({ block: 'end' });
      await frames();
      sync(() => s.clock.advance(EPG_DELAY_MS));
      await frames();
      expect(rows).toHaveLength(5);
      const heights = new Set(rows.map((row) => Math.round(box(row).height)));
      expect(heights.size).toBe(1);
      const now = box(all(s, 'nowLine')[0]);
      const lines = all(s, 'rowLine').map(box);
      for (const line of lines) {
        expect(line.left).toBeCloseTo(lines[0]?.left ?? -1, 0);
        expect(line.right).toBeCloseTo(lines[0]?.right ?? -1, 0);
        expect(now.left).toBeGreaterThan(line.left);
        expect(now.left).toBeLessThan(line.right);
      }
      expect(now.top).toBeLessThanOrEqual((lines[0]?.top ?? 0) + 1);
      expect(now.bottom).toBeGreaterThanOrEqual((lines[4]?.bottom ?? 9999) - 1);
      const pieces = all(s, 'piece').map(box);
      expect(pieces).toHaveLength(3);
      for (const piece of pieces) {
        expect(piece.left).toBeLessThanOrEqual(now.left);
        expect(piece.right).toBeGreaterThanOrEqual(now.left);
      }
      // What has gone by is tinted up to the line of now, also in the one that runs off the screen.
      for (const piece of all(s, 'piece')) {
        const tint = parseFloat(getComputedStyle(piece, '::before').width);
        expect(box(piece).left + tint).toBeCloseTo((now.left + now.right) / 2, -0.5);
      }
      // The programme that ends at 21:30 ends under 21:30, and the next one starts there.
      const hour = all(s, 'hour').find((each) => each.textContent === '21:30');
      const under = box(hour);
      const next = box(all(s, 'nextWords')[0]);
      expect(Math.abs((under.left + under.right) / 2 - (pieces[0]?.right ?? -99))).toBeLessThan(4);
      expect(next.left).toBeGreaterThanOrEqual((pieces[0]?.right ?? 9999) - 2);
    },
  );

  it('nothing moves when the programmes arrive', async () => {
    await page.viewport(884, 1104);
    const s = await startHome({ ...FULL, mode: 'touch' });
    await frames();
    const before = all(s, 'channelRow').map((row) => box(row).top);
    sync(() => s.clock.advance(EPG_DELAY_MS));
    await frames();
    expect(all(s, 'piece').length).toBeGreaterThan(0);
    expect(all(s, 'channelRow').map((row) => box(row).top)).toEqual(before);
  });
});

describe('the Fold’s second page (05 §4.5)', () => {
  it('four cards, two by two, beside the window and no higher than it', async () => {
    const s = await open('fold');
    const [quarter] = all(s, 'quarter');
    const cards = [...(quarter?.children ?? [])].map(box);
    expect(cards).toHaveLength(4);
    const [a, b, c, d] = cards as [DOMRect, DOMRect, DOMRect, DOMRect];
    expect(a.top).toBeCloseTo(b.top, 0);
    expect(c.top).toBeCloseTo(d.top, 0);
    expect(a.left).toBeCloseTo(c.left, 0);
    expect(b.left).toBeGreaterThan(a.right);
    expect(c.top).toBeGreaterThan(a.bottom - 1);
    const window_ = box(all(s, 'leadWindow')[0]);
    expect(a.left).toBeGreaterThan(window_.right);
    expect(d.bottom).toBeLessThanOrEqual(window_.bottom + 1);
  });
});
