// The laptop's frame in a real Chromium with the real stylesheets (UI-13b; 05 §2.12 to §2.14, §3.2, §3.6,
// §4.4, §7.1): the top line at every width with a long nickname in French, each wall's boxes, its words
// whole and readable on the light, the window on the table, and the plain stage under a screen that says
// nothing. What the frame does is desktop-stage.test.tsx's. Placeholders only.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout desktop-layout` writes them into the git-ignored out/ui-13b/.
import type { Countdown } from '@salon/core/app';
import { writable, type Clock } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { pictureOf, type Picture, type Rgb } from '../../components/picture.test-support.ts';
import { Button } from '../../components/button.tsx';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import spriteUrl from '../../icons/sprite.svg';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { FocusZone } from '../focus/index.ts';
import { pageReveal } from '../page-reveal.ts';
import wallStyles from '../stage/wall.module.css';
import { WINDOW_FADE_MS, WINDOW_PATIENCE_MS } from '../stage/window-model.ts';
import windowStyles from '../touch/window-picture.module.css';
import { settle, warmUp } from '../test-support.tsx';
import {
  account,
  route,
  startTouch,
  sync,
  type Said,
  type TouchOptions,
  type TouchShell,
} from '../touch/test-support.tsx';
import type { RouteDef } from '../types.ts';
import styles from './desktop.module.css';
import { ARABIC, LIGHTHOUSE, WALLS, type LaptopWall } from './walls.test-support.tsx';

warmUp(() => import('../stage/window.tsx'));

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

let en: I18n;
let fr: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
  // The global stylesheet, ahead of the CSS Modules as in the app; nothing moves in these tests.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  const still = document.createElement('style');
  still.textContent =
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  await latinFontLoaded();
});

let s: TouchShell | undefined;
const stop = (): void => {
  s?.stop();
  s = undefined;
};
afterEach(() => {
  stop();
  window.scrollTo(0, 0);
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

async function start(
  routes: readonly RouteDef[],
  more: Partial<TouchOptions> = {},
): Promise<TouchShell> {
  stop();
  const started = startTouch({ i18n: fr, mode: 'desktop', routes, ...more });
  s = started;
  await settle();
  await document.fonts.ready;
  await frames();
  return started;
}

const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
const one = (name: string, sheet = styles): HTMLElement | null =>
  document.querySelector(`.${sheet[name] ?? 'none'}`);
const all = (name: string, sheet = styles): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(`.${sheet[name] ?? 'none'}`),
];
const table = (): HTMLElement => document.querySelector('main') as HTMLElement;

/** A page longer than any of these windows. */
const LONG_PAGE = (
  <ol>
    {Array.from({ length: 60 }, (_, i) => (
      <li key={i} style={{ blockSize: '56px', background: '#ffffff' }}>
        {`Example ${String(i + 1)}`}
      </li>
    ))}
  </ol>
);

const SOON: Countdown = { band: 'week', minutesLeft: 23 * 60 + 41 };
const LONG_NAME = 'Abonnement principal du salon, essai de décembre et de janvier';

/* ---- The colours, read from the screen ---- */

const luminance = (color: Rgb): number => {
  const [r, g, b] = color.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const inkOf = (el: Element): Rgb =>
  (getComputedStyle(el).color.match(/\d+/g) ?? []).slice(0, 3).map(Number) as unknown as Rgb;

/** The lines a text is set on: their own boxes, cut where the element cuts them. */
function linesOf(el: Element): DOMRect[] {
  const seen = el.getBoundingClientRect();
  const lines: DOMRect[] = [];
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const rects: DOMRect[] = [];
  while (texts.nextNode() !== null) {
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    // Not a name for readers only, which is one pixel.
    if ((texts.currentNode.parentElement?.clientWidth ?? 0) !== 1) {
      rects.push(...Array.from(range.getClientRects()));
    }
  }
  for (const rect of rects) {
    const left = Math.max(rect.left, seen.left);
    const right = Math.min(rect.right, seen.right);
    if (right <= left || (rect.top + rect.bottom) / 2 > seen.bottom) continue;
    const last = lines[lines.length - 1];
    if (last === undefined || Math.abs(rect.top - last.top) > last.height / 2) {
      lines.push(new DOMRect(left, rect.top, right - left, rect.height));
    } else {
      const from = Math.min(last.left, left);
      const width = Math.max(last.right, right) - from;
      lines[lines.length - 1] = new DOMRect(from, last.top, width, last.height);
    }
  }
  return lines;
}

/** The lowest contrast these texts have anywhere on their own lines, on the page without its words. */
async function readable(of: readonly Element[]): Promise<{ text: string; ratio: number }[]> {
  const measured = of.map((el) => ({ el, ink: inkOf(el), lines: linesOf(el) }));
  const hide = document.createElement('style');
  hide.textContent = 'h1, header p, header button > *, .words-off { opacity: 0 !important; }';
  document.head.append(hide);
  for (const el of of) el.classList.add('words-off');
  const on: Picture = await pictureOf();
  for (const el of of) el.classList.remove('words-off');
  hide.remove();
  return measured.map(({ el, ink, lines }) => {
    let ratio = Infinity;
    for (const line of lines) {
      for (let y = Math.max(0, line.top); y < Math.min(innerHeight, line.bottom); y += 3) {
        for (let x = line.left; x < Math.min(innerWidth, line.right); x += 3) {
          ratio = Math.min(ratio, contrast(ink, on.at(x, y)));
        }
      }
    }
    return { text: (el.textContent ?? '').slice(0, 24), ratio };
  });
}

const open = (wall: LaptopWall, more: Partial<TouchOptions> = {}) => {
  const said = writable<Said>({ wall: wall.says });
  const root: Partial<RouteDef> =
    wall.section === null
      ? { stage: wall.route }
      : { stage: wall.route, topLevel: true, section: wall.section };
  return start([route('/home', said, root)], more);
};

const NAMES = Object.keys(WALLS) as (keyof typeof WALLS)[];
const SIZES = [
  [1024, 768],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
] as const;

describe('the top line (05 §3.6, §4.4)', () => {
  const words = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>('header nav button'),
  ];

  for (const [width, height] of SIZES) {
    it(`${String(width)} px, French, a long nickname that ends soon: one line, nothing over anything, only the nickname cut`, async () => {
      await page.viewport(width, height);
      const t = await start(
        [route('/home', writable<Said>({}), { topLevel: true, section: 'home' })],
        { active: account(LONG_NAME, SOON), several: { view: 'one', expiry: null } },
      );
      const line = box(t.line());
      expect([line.top, line.height, line.width]).toEqual([0, 80, width]);
      const mark = box(one('brand'));
      const clock = box(one('clock'));
      expect(mark.left).toBe(48);
      expect(clock.right).toBeCloseTo(width - 48, 0);
      const row = [mark, ...words().map(box), box(t.accounts()), clock];
      for (const [i, at] of row.entries()) {
        expect(at.left).toBeGreaterThanOrEqual((row[i - 1]?.right ?? 0) - 0.5);
        expect(Math.abs((at.top + at.bottom) / 2 - 44)).toBeLessThanOrEqual(1);
      }
      expect(words().map((tab) => tab.textContent)).toEqual([
        'Accueil',
        'TV en direct',
        'Films',
        'Séries',
        'Réglages',
      ]);
      for (const tab of words()) {
        const [text] = linesOf(tab);
        expect(linesOf(tab)).toHaveLength(1);
        expect(text?.width).toBeLessThanOrEqual(box(tab).width);
      }
      // The keys are 44 px high, under the pointer and under a finger alike.
      for (const key of [...words(), t.accounts()]) expect(box(key).height).toBe(44);
      const name = one('accountsWords');
      expect((name?.scrollWidth ?? 0) > (name?.clientWidth ?? 0)).toBe(true);
      const named = [...words(), name, one('clock')].filter((el) => el !== null);
      const lows = (await readable(named)).filter(({ ratio }) => ratio < 4.5);
      expect(lows).toEqual([]);
    });
  }

  it.each([959, 800, 799, 600, 412, 360, 320])(
    'a window of %i px keeps one line: the accounts’ icon alone, then the sections’ icons, every key whole',
    async (width) => {
      await page.viewport(width, 800);
      const t = await start(
        [route('/home', writable<Said>({}), { topLevel: true, section: 'home' })],
        { active: account(LONG_NAME, SOON), several: { view: 'all', expiry: null } },
      );
      expect(box(one('accountsWords')).width).toBe(0);
      const keys = [...words(), t.accounts()].map(box);
      expect(keys).toHaveLength(6);
      for (const [i, at] of keys.entries()) {
        expect(at.left).toBeGreaterThanOrEqual(keys[i - 1]?.right ?? 0);
        expect(at.right).toBeLessThanOrEqual(width);
        expect([at.height, at.width >= 40]).toEqual([44, true]);
      }
      // The name stays for a reader.
      expect(words()[1]?.textContent).toBe('TV en direct');
      expect(words()[1]?.querySelector('svg') === null).toBe(width >= 800);
      expect(document.documentElement.scrollWidth).toBe(width);
    },
  );

  it('stays while the page scrolls under it, on the wall and its light: no box shows, nothing shows through', async () => {
    await page.viewport(1366, 768);
    const t = await start([
      route('/home', writable<Said>({}), { topLevel: true, section: 'home' }, LONG_PAGE),
    ]);
    const hide = document.createElement('style');
    hide.textContent = 'header p, header button { opacity: 0 !important; }';
    document.head.append(hide);
    try {
      const before = await pictureOf(t.line() ?? undefined);
      window.scrollTo(0, 700);
      await frames();
      const after = await pictureOf(t.line() ?? undefined);
      expect(box(t.line()).top).toBe(0);
      expect(after.at(100, 40)).not.toEqual([255, 255, 255]);
      let most = 0;
      for (let x = 2; x < 1366; x += 12) {
        for (const y of [4, 30, 60, 76]) {
          const [a, b] = [before.at(x, y), after.at(x, y)];
          most = Math.max(most, ...a.map((c, i) => Math.abs(c - (b[i] ?? 0))));
        }
      }
      expect(most).toBeLessThanOrEqual(3);
    } finally {
      hide.remove();
    }
  });
});

describe('the page scrolls (05 §5.3 rule 4)', () => {
  const at = (id: string): DOMRect => box(document.querySelector(`[data-focus-id$="${id}"]`));

  it('a new screen starts at its top; Back brings the card that was left into view, clear of the line and of the foot', async () => {
    await page.viewport(1366, 768);
    const foot = (
      <FocusZone id="foot" layout="row" reveal={pageReveal}>
        <Button id="last" label="Last" />
      </FocusZone>
    );
    const long = (
      <>
        {LONG_PAGE}
        {foot}
        {LONG_PAGE}
      </>
    );
    const t = await start([
      route(
        '/home',
        writable<Said>({ wall: WALLS.home.says }),
        { topLevel: true, section: 'home', stage: WALLS.home.route },
        long,
      ),
      route('/film', writable<Said>({}), {}, LONG_PAGE),
    ]);
    t.press('down');
    await frames();
    expect(t.focused()).toBe('s/last');
    const left = window.pageYOffset;
    expect(left).toBeGreaterThan(1000);
    t.go('/film');
    await settle();
    await frames();
    expect(window.pageYOffset).toBe(0);
    t.press('back');
    await settle();
    await frames();
    expect(t.focused()).toBe('s/last');
    // Its ring, 6 px around it, is whole.
    expect(at('/last').bottom).toBeLessThanOrEqual(768 - 6);
    // Up again, past the screen's first keys: the wall's show the whole wall.
    t.press('up');
    t.press('up');
    await frames();
    expect(t.focused()).toBe('s/wall/resume');
    expect(window.pageYOffset).toBe(0);
  });
});

describe('the walls (05 §3.2, §3.6)', () => {
  /** Where the table's edge stands, by the name of the kind of screen. */
  const EDGES: Readonly<Record<number, readonly [number, number]>> = {
    270: [224, 168],
    376: [272, 272],
    658: [442, 442],
    660: [480, 480],
    678: [442, 442],
    768: [528, 528],
  };

  for (const [width, height] of SIZES) {
    it.each(NAMES)(
      `${String(width)} px: %s stands over the table, whole and readable`,
      async (name) => {
        await page.viewport(width, height);
        const wall: LaptopWall = WALLS[name];
        await open(wall, { active: account(LONG_NAME) });
        if (shots) {
          await act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
          const file = `out/ui-13b/${name}-${String(width)}.png`;
          await page.screenshot({ path: `../../../../../${file}` });
        }
        const edge = EDGES[wall.route.tableTop]?.[width < 1280 ? 0 : 1] ?? 0;
        expect(box(table()).top).toBe(edge);
        expect(box(table()).width).toBe(width);

        const column = one('column', wallStyles);
        const parts = [...(column?.children ?? [])].filter((el) => box(el).height > 0);
        const frame = one('window');
        const end = frame === null ? width - 48 : box(frame).left;
        for (const [i, el] of parts.entries()) {
          const at = box(el);
          const what = `${el.tagName} ${String(i)}`;
          expect(at.left, `${what}: the start`).toBeGreaterThanOrEqual(35.5);
          expect(at.right, `${what}: the end`).toBeLessThanOrEqual(end + 0.5);
          expect(at.top, `${what}: under the line`).toBeGreaterThanOrEqual(66);
          // By 8 px: the ring of a key is whole.
          expect(at.bottom, `${what}: over the table`).toBeLessThanOrEqual(edge - 8);
          for (const other of parts.slice(i + 1)) {
            const next = box(other);
            const clear = at.bottom <= next.top + 0.5 || at.right <= next.left + 0.5;
            expect(clear, `${what} and ${other.tagName}`).toBe(true);
          }
        }
        // Every key on its one line, whole.
        for (const key of one('keys', wallStyles)?.querySelectorAll('button') ?? []) {
          expect(box(key).right).toBeLessThanOrEqual(end + 0.5);
          expect(linesOf(key).length).toBeLessThanOrEqual(1);
        }
        // Never cut: the sentence, the count of films, and a title that two lines can hold (05 §2.4). One
        // of a section's keeps to one line, and ends with an ellipsis.
        const title = column?.querySelector('h1');
        const cut = name === 'filmsLong' || (width < 1280 && /Long$|^live$/.test(name));
        const whole = [...all('sentence', wallStyles), ...(cut ? [] : [title])];
        for (const el of whole) {
          if (el === null || el === undefined) throw new Error('no title');
          const line = parseFloat(getComputedStyle(el).lineHeight);
          expect(el.scrollHeight - el.clientHeight, el.textContent ?? '').toBeLessThan(line / 2);
        }
        const counts = wall.route.tableTop === 270 ? all('facts', wallStyles) : [];
        expect(counts.filter((el) => el.scrollWidth > el.clientWidth)).toEqual([]);
        // The window stands on the table's edge, at the page's end. Over the line it stands between the
        // accounts and the clock.
        const at = frame === null ? null : box(frame);
        const accounts = s?.accounts() ?? null;
        const over = at !== null && at.top < 66 && accounts !== null ? box(accounts).right : 0;
        expect([at?.right ?? width - 48, Math.round(at?.bottom ?? edge + 2)]).toEqual([
          width - 48,
          edge + 2,
        ]);
        expect(at?.top ?? 0).toBeGreaterThanOrEqual(0);
        expect(over).toBeLessThanOrEqual(at === null ? 0 : at.left + at.width / 2);
        const texts = [
          title,
          ...all('sentence', wallStyles),
          ...all('facts', wallStyles),
          ...all('code', wallStyles),
          ...all('plotText', wallStyles),
          ...all('threadWords', wallStyles),
          one('clock'),
          one('accountsWords'),
        ].filter((el): el is HTMLElement => el !== null && el !== undefined);
        const lows = (await readable(texts)).filter(({ ratio }) => ratio < 4.5);
        expect(lows).toEqual([]);
      },
    );
  }

  it('an Arabic name runs from the right at its row’s start, and turns no sentence of ours', async () => {
    await page.viewport(1366, 768);
    await open(WALLS.filmArabic);
    const title = document.querySelector('h1') as HTMLElement;
    expect(getComputedStyle(title).direction).toBe('rtl');
    expect(linesOf(title)[0]?.left).toBeCloseTo(48, 0);
    // Its letters are joined: no tracking, and room for the high ones.
    expect(getComputedStyle(title).letterSpacing).toBe('normal');
    const plot = one('plotText', wallStyles) as HTMLElement;
    expect(getComputedStyle(plot).direction).toBe('rtl');
    expect(getComputedStyle(one('facts', wallStyles) as HTMLElement).direction).toBe('ltr');
    await open(WALLS.failureArabic);
    const sentence = one('sentence', wallStyles) as HTMLElement;
    expect(getComputedStyle(sentence).direction).toBe('ltr');
    expect(sentence.textContent).toContain(ARABIC.account);
  });

  const heading = (): HTMLElement => document.querySelector('h1') as HTMLElement;
  /** Its size in px, and on how many lines it stands. */
  const sized = (): readonly [number, number] => [
    parseFloat(getComputedStyle(heading()).fontSize),
    linesOf(heading()).length,
  ];

  // 05 §2.4, §4.5, §4.8: the first size, on two lines when it needs them, wherever the wall has the room.
  it.each([
    ['home', 1366, 64, 2],
    ['homeLong', 1920, 64, 2],
    ['failure', 1366, 64, 2],
    ['welcome', 1366, 64, 1],
    ['filmNotBegun', 1024, 64, 2],
    ['filmNotBegun', 1366, 64, 2],
    // Too full for two lines of it (05 §3.6): the thread has its room too.
    ['film', 1366, 44, 1],
    ['film', 1920, 64, 1],
    ['filmLong', 1366, 44, 2],
    // On a series' page one line, until its smallest (05 §4.9); in a section one line.
    ['series', 1366, 64, 1],
    ['seriesLong', 1366, 40, 2],
    ['live', 1366, 44, 1],
  ] as const)(
    '%s at %i px: its title is %i px, on %i line(s)',
    async (name, width, size, lines) => {
      await page.viewport(width, 768);
      await open(WALLS[name]);
      expect(sized()).toEqual([size, lines]);
    },
  );

  it('the title takes the largest size it holds in, again when the window changes', async () => {
    await page.viewport(1920, 1080);
    await open(WALLS.homeLong);
    const wide = sized();
    await page.viewport(1024, 768);
    await frames();
    expect(sized()[0]).toBeLessThan(wide[0]);
    await page.viewport(1920, 1080);
    await frames();
    expect(sized()).toEqual(wide);
  });

  it('and again when what stands under it changes', async () => {
    await page.viewport(1366, 768);
    const said = writable<Said>({ wall: WALLS.filmNotBegun.says });
    await start([route('/home', said, { stage: WALLS.filmNotBegun.route })]);
    expect(sized()).toEqual([64, 2]);
    sync(() => said.set({ wall: WALLS.film.says }));
    expect(sized()).toEqual([44, 1]);
    sync(() => said.set({ wall: WALLS.filmNotBegun.says }));
    expect(sized()).toEqual([64, 2]);
  });
});

describe('the window (05 §2.14)', () => {
  const picture = (): HTMLImageElement | null =>
    one('shown', windowStyles)?.querySelector('img') ?? null;

  it('a backdrop fills it, a poster stands whole on the table', async () => {
    await page.viewport(1366, 768);
    await open(WALLS.film);
    await expect.poll(picture).not.toBeNull();
    const [frame, filled] = [box(one('window')), box(picture())];
    expect(filled.width).toBeCloseTo(frame.width - 3, 0);
    expect(filled.height).toBeGreaterThanOrEqual(frame.height - 3);
    await open(WALLS.homeLong);
    await expect.poll(picture).not.toBeNull();
    const [on, poster] = [box(one('window')), box(picture())];
    expect(poster.width / poster.height).toBeCloseTo(2 / 3, 1);
    expect(poster.bottom).toBeCloseTo(on.bottom, 0);
    expect((poster.left + poster.right) / 2).toBeCloseTo((on.left + on.right) / 2, 0);
  });

  it('its place is there with the words, before its picture and its chunk are', async () => {
    await page.viewport(1366, 768);
    const said = writable<Said>({ wall: { title: 'Example', size: 1 } });
    await start([
      route('/home', said, { topLevel: true, section: 'home', stage: { tableTop: 678 } }),
    ]);
    const edge = box(table()).top;
    expect(one('window')).toBeNull();
    sync(() => said.set({ wall: { title: 'Example', size: 1, window: LIGHTHOUSE } }));
    expect(one('window')).not.toBeNull();
    expect(box(table()).top).toBe(edge);
  });
});

describe('the window’s picture (05 §2.14; stage/DESIGN.md §4)', () => {
  // Vite serves each module as a request: the browser's list of 250 is full before the first test.
  beforeEach(() => performance.clearResourceTimings());

  /** The icons' sprite, a same-origin file this package serves: each query is another picture. */
  const served = (name: string): string => new URL(`${spriteUrl}?${name}`, location.href).href;
  const requests = (url: string): number =>
    performance.getEntriesByType('resource').filter((entry) => entry.name === url).length;
  const wall = (name: string): Said => ({
    wall: {
      title: name,
      size: 1,
      window: { kind: 'backdrop', url: served(name), seed: name },
    },
  });
  const layers = (): HTMLElement[] => [
    ...(one('pane')?.querySelectorAll<HTMLElement>('div') ?? []),
  ];
  /** The one that stands: the last of those that show. */
  const shown = (): HTMLImageElement | null => {
    const [last] = all('shown', windowStyles).slice(-1);
    return last?.querySelector('img') ?? null;
  };
  /** A real clock, whose fade a test can hold open. */
  const running = (held?: number): Clock => ({
    now: () => Date.now(),
    monotonic: () => performance.now(),
    after: (ms, fn) => {
      const id = setTimeout(fn, ms === held ? 60_000 : ms);
      return () => clearTimeout(id);
    },
  });
  const openOn = async (name: string, held?: number) => {
    await page.viewport(1366, 768);
    const said = writable<Said>(wall(name));
    await start(
      [route('/home', said, { topLevel: true, section: 'home', stage: { tableTop: 678 } })],
      { clock: running(held) },
    );
    await expect.poll(() => shown()?.src).toBe(served(name));
    return said;
  };
  const pause = (ms: number): Promise<void> =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  it('is asked for once, stands until the next is decoded, then two for the time of a fade', async () => {
    const said = await openOn('stage-one');
    const [before, after] = [served('stage-one'), served('stage-two')];
    expect(requests(before)).toBe(1);
    sync(() => said.set(wall('stage-two')));
    // The words change now, the picture after the rest.
    expect(document.querySelector('h1')?.textContent).toBe('stage-two');
    expect([shown()?.src, requests(after)]).toEqual([before, 0]);
    let most = 0;
    let gap = false;
    while (shown()?.src !== after) {
      most = Math.max(most, layers().length);
      gap ||= shown() === null;
      await pause(16);
    }
    expect([most <= 2, gap]).toEqual([true, false]);
    await expect.poll(() => layers()).toHaveLength(1);
    expect([requests(before), requests(after)]).toEqual([1, 1]);
  });

  it('wanted again while it leaves, it stands again: no second request', async () => {
    // The fade lasts until the test is over, so that a slow machine is still inside it.
    const said = await openOn('stage-three', WINDOW_FADE_MS);
    const first = shown();
    sync(() => said.set(wall('stage-four')));
    await expect.poll(() => shown()?.src).toBe(served('stage-four'));
    expect(first?.isConnected).toBe(true);
    sync(() => said.set(wall('stage-three')));
    expect(shown()).toBe(first);
    // Nor does the ornament take its place once a request's second is over.
    await pause(WINDOW_PATIENCE_MS + 200);
    expect(shown()).toBe(first);
    expect(requests(served('stage-three'))).toBe(1);
  });
});

describe('the plain stage, under a screen that says nothing (05 §3.2)', () => {
  const MODES = [
    ['en', () => en],
    ['fr', () => fr],
  ] as const;
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
    [1920, 1080],
  ] as const) {
    it.each(MODES)(
      `${String(width)} px, %s: the table 80 px down, the screen in it, nothing scrolls that fits`,
      async (_, words) => {
        await page.viewport(width, height);
        // As the list screens size themselves.
        const full = (
          <div data-full style={{ blockSize: 'var(--screen-block-size)', marginBlockStart: '0' }} />
        );
        const t = await start(
          [
            route('/home', writable<Said>({}), { topLevel: true, section: 'live' }),
            route('/full', writable<Said>({}), {}, full),
          ],
          { i18n: words() },
        );
        const at = box(table());
        expect([at.top, at.left, at.width, at.bottom]).toEqual([80, 0, width, height]);
        expect(box(t.item('/a')).top).toBeGreaterThanOrEqual(104);
        expect(document.documentElement.scrollHeight).toBe(height);
        expect(document.documentElement.scrollWidth).toBe(width);
        t.go('/full');
        await settle();
        await frames();
        const screen = box(document.querySelector('[data-full]'));
        // A page one level down has its own room over its first line.
        expect([screen.top - box(t.item('/a')).height, screen.height]).toEqual([80, height - 80]);
        // The clock alone stands on the wall there.
        expect(t.line()?.querySelectorAll('button')).toHaveLength(0);
        expect(box(one('clock')).right).toBeCloseTo(width - 48, 0);
        expect(box(table()).top).toBe(80);
      },
    );
  }

  it('its lamp stands beside the words of the line, never behind them, at each level', async () => {
    await page.viewport(1366, 768);
    for (const [lamp, level] of [
      ['full', 1],
      ['low', 0.667],
      ['faint', 0.333],
    ] as const) {
      await start([
        route('/home', writable<Said>({}), {
          topLevel: true,
          section: 'home',
          stage: { tableTop: 134, lamp },
        }),
      ]);
      const light = one('lamp') as HTMLElement;
      expect(Number(getComputedStyle(light).opacity)).toBeCloseTo(level, 2);
      const on = await pictureOf();
      light.style.visibility = 'hidden';
      const off = await pictureOf();
      const lit = (x: number): number =>
        Math.max(...on.at(x, 60).map((c, i) => Math.abs(c - (off.at(x, 60)[i] ?? 0))));
      expect(lit(1050)).toBeGreaterThan(60 * level);
      expect(lit(box(s?.accounts()).right)).toBeLessThan(60 * level);
    }
  });

  it('a screen that loads or that failed stands in the same table', async () => {
    await page.viewport(1366, 768);
    let fail = (): void => undefined;
    const t = await start([
      route('/home', writable<Said>({}), { topLevel: true, section: 'home' }),
      {
        pattern: '/late',
        load: () =>
          new Promise((_, reject) => {
            fail = () => reject(new Error('gone'));
          }),
      },
    ]);
    t.go('/late');
    await frames();
    expect(table().getAttribute('aria-busy')).toBe('true');
    expect([box(table()).top, box(table()).height]).toEqual([80, 688]);
    fail();
    await settle();
    const panel = box(table().querySelector('button')?.closest('section, div'));
    expect(box(table()).top).toBe(80);
    expect(panel.top).toBeGreaterThanOrEqual(80);
  });
});
