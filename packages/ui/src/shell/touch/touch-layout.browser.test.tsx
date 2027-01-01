// The touch stage in a real Chromium with the real stylesheets (UI-13c; 05 §2.12 to §2.14, §3.1, §3.5,
// §4.4): the title's line, the table and its room, folding while a sheet is open, the lamp's light read
// from the pixels, the arch window's boxes and the contrast of the words on both. What the stage does
// is touch.test.tsx's. Placeholders only: made-up names, no provider.
import type { Countdown } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { pictureOf, type Picture, type Rgb } from '../../components/picture.test-support.ts';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { settle, warmUp } from '../test-support.tsx';
import type { StageLamp, TableSlot, WindowPicture } from '../stage/types.ts';
import type { HeaderAccountsView, RouteDef, TouchLight } from '../types.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { account, route, startTouch, sync, type Said, type TouchShell } from './test-support.tsx';
import { Window, type WindowProps } from './window.tsx';
import styles from './touch.module.css';
import windowStyles from './window.module.css';

warmUp(
  () => import('./choices-sheet.tsx'),
  () => import('./window-picture.tsx'),
);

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
afterEach(stop);

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

/** The shell over these routes; the first screen is there and laid out. */
async function start(
  routes: readonly RouteDef[],
  more: Partial<Parameters<typeof startTouch>[0]> = {},
): Promise<TouchShell> {
  stop();
  const started = startTouch({ i18n: en, routes, ...more });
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
const table = (): HTMLElement | null => document.querySelector(`.${styles['table'] ?? 'none'}`);
const light = (): HTMLElement | null => document.querySelector(`.${styles['light'] ?? 'none'}`);

/** A list longer than any of these screens. */
const LONG_PAGE = (
  <ol>
    {Array.from({ length: 40 }, (_, i) => (
      <li key={i} style={{ blockSize: '56px' }} data-item={String(i)}>
        {`Example ${String(i + 1)}`}
      </li>
    ))}
  </ol>
);

const RESUME: TableSlot = {
  main: { id: 'resume', label: 'Reprendre', icon: 'play', onPress: () => undefined },
};
const NOTED: TableSlot = {
  main: {
    id: 'resume',
    label: 'Reprendre S2 É4',
    note: 'fin à 22:06',
    progress: 0.4,
    icon: 'play',
    onPress: () => undefined,
  },
  others: (
    <button type="button" style={{ inlineSize: '88px', blockSize: '60px', flex: 'none' }}>
      Example
    </button>
  ),
};

describe('the title’s line (05 §4.4)', () => {
  const NICKNAME = 'Abonnement principal du salon, essai de décembre';
  const TITLE = 'Films français des années quatre-vingt';
  const SOON: Countdown = { band: 'week', minutesLeft: 23 * 60 + 41 };
  const one: HeaderAccountsView = { view: 'one', expiry: null };

  for (const width of [344, 360, 412, 884]) {
    it(`${String(width)} px: a long title gives way to a long nickname; both on one line, every key whole`, async () => {
      await page.viewport(width, width === 884 ? 1104 : 780);
      const said = writable<Said>({ title: { title: TITLE, onMore: () => undefined } });
      const t = await start([route('/home', said, { topLevel: true, section: 'movies' })], {
        i18n: fr,
        active: account(NICKNAME, SOON),
        several: one,
      });
      const fold = width === 884;
      const line = box(t.line());
      expect(line.height).toBe(fold ? 88 : 76);
      const [accounts, more] = [
        box(t.accounts()),
        box(t.line()?.querySelector('button:last-child')),
      ];
      const title = box(t.title());
      const target = fold ? 52 : 48;
      // The pill, 148 px at most; ⋯ round; 8 px between them; ⋯ a little past the page's margin.
      expect(accounts.width).toBeLessThanOrEqual(148);
      expect(accounts.width).toBeGreaterThan(100);
      expect([accounts.height, more.width, more.height]).toEqual([target, target, target]);
      expect(more.left - accounts.right).toBeCloseTo(8, 1);
      expect(more.right).toBeCloseTo(width - (width < 400 ? 16 : 20) + 6, 1);
      expect(title.right).toBeLessThanOrEqual(accounts.left - 8 + 0.5);
      expect(title.left).toBe(width < 400 ? 16 : 20);
      // One line: 14 px above the keys (18 on the Fold), the title in the middle of them.
      expect(Math.abs(title.top + title.height / 2 - (more.top + more.height / 2))).toBeLessThan(1);
      expect(title.height).toBeLessThanOrEqual(line.height);
      // The mark of an account that ends soon stands on the pill's corner, in the line.
      const mark = box(t.accounts()?.querySelector(`.${styles['mark'] ?? 'none'}`));
      expect(mark.top).toBeGreaterThanOrEqual(0);
      expect(mark.right).toBeLessThanOrEqual(more.left);
    });
  }

  it('a section’s name is whole at 344 px, in both languages, beside the round button', async () => {
    await page.viewport(344, 882);
    for (const i18n of [en, fr]) {
      for (const section of ['home', 'live', 'movies', 'series'] as const) {
        const t = await start([route('/home', writable({}), { topLevel: true, section })], {
          i18n,
        });
        const title = t.title();
        expect(
          (title?.scrollWidth ?? 1) - (title?.clientWidth ?? 0),
          title?.textContent ?? '',
        ).toBe(0);
        expect(title?.hasAttribute('data-small')).toBe(false);
      }
    }
  });

  const PAGES = ['settings.languages', 'settings.tracks', 'settings.diagnostics'] as const;
  for (const width of [344, 360, 412, 884]) {
    it(`${String(width)} px: the pages under Settings have their whole name, in both languages`, async () => {
      await page.viewport(width, 882);
      for (const i18n of [en, fr]) {
        for (const key of PAGES) {
          const title = i18n.translator.get().t(key);
          const t = await start([
            route('/home', writable<Said>({ title: { title } }), { touchLight: 'section' }),
          ]);
          const el = t.title();
          if (el === null) throw new Error('no title');
          expect(el.scrollWidth - el.clientWidth, title).toBeLessThanOrEqual(0);
          expect(el.scrollHeight - el.clientHeight, title).toBeLessThanOrEqual(0);
          // Out of the light's corner, and in the line.
          expect(box(el).right).toBeLessThanOrEqual(width - 132 + 4.5);
          expect(box(el).top).toBeGreaterThanOrEqual(0);
          expect(box(el).bottom).toBeLessThanOrEqual(box(t.line()).bottom);
        }
      }
    });
  }
});

describe('the table (05 §2.13, §3.1)', () => {
  const SIZES = [
    [344, 882, 'stacked'],
    [360, 780, 'stacked'],
    [412, 915, 'stacked'],
    [640, 1000, 'stacked'],
    [884, 1104, 'beside'],
    [915, 412, 'side'],
    [882, 344, 'side'],
  ] as const;

  for (const [width, height, layout] of SIZES) {
    it(`${String(width)} × ${String(height)}: its height with and without a slot; the page ends clear of it`, async () => {
      await page.viewport(width, height);
      const said = writable<Said>({});
      const t = await start(
        [
          route('/home', said, { topLevel: true, section: 'home' }, LONG_PAGE),
          route('/film', said, {}, LONG_PAGE),
        ],
        { i18n: fr },
      );
      const side = layout === 'side';
      const main = t.element.querySelector('main');
      /** The table's own size: its height, or its width on its side. */
      const size = (): number => (side ? box(table()).width : box(table()).height);
      /** The page scrolled to its end: its last item above the table, or beside it. */
      const clear = async (): Promise<void> => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        await frames();
        const last = box(main?.querySelector('[data-item="39"]'));
        expect(last.bottom).toBeLessThanOrEqual((side ? height : box(table()).top) + 0.5);
        const line = t.line();
        expect(last.top).toBeGreaterThanOrEqual(line === null ? 0 : box(line).bottom - 0.5);
        expect(last.left).toBeGreaterThanOrEqual(side ? box(table()).right : 0);
        window.scrollTo(0, 0);
      };

      expect(size()).toBe(72);
      await clear();
      const tabs = t.tabs();
      expect(tabs).toHaveLength(4);
      for (const [i, tab] of tabs.entries()) {
        const at = box(tab);
        expect(at.width).toBeGreaterThanOrEqual(48);
        expect(at.height).toBeGreaterThanOrEqual(48);
        expect(at.left).toBeGreaterThanOrEqual(0);
        expect(at.right).toBeLessThanOrEqual(width);
        expect(box(tab.querySelector('svg')).width).toBe(28);
        const before = i === 0 ? null : box(tabs[i - 1]);
        const gap = before === null ? 8 : side ? at.top - before.bottom : at.left - before.right;
        expect(gap).toBeGreaterThanOrEqual(side ? 8 : 0);
      }
      // Their words are whole, 13/16, semibold when open; on its side the table has the icons alone.
      const words = side ? [] : tabs.map((tab) => tab.querySelector('span') ?? tab);
      expect(
        words.map((word) => {
          const type = getComputedStyle(word);
          const cut = word.scrollWidth > word.clientWidth;
          return [cut, type.fontSize, type.lineHeight, type.fontWeight];
        }),
      ).toEqual(words.map((_, i) => [false, '13px', '16px', i === 0 ? '600' : '400']));

      const first = box(main?.querySelector('button')).top;
      for (const slot of [RESUME, NOTED]) {
        sync(() => said.set({ slot }));
        await frames();
        expect(size()).toBe({ stacked: 146, beside: 104, side: 72 }[layout]);
        // The page doesn't jump.
        expect(box(main?.querySelector('button')).top).toBe(first);
        const key = box(t.item('/resume'));
        expect(key.height).toBeGreaterThanOrEqual(side ? 56 : 60);
        expect(key.right).toBeLessThanOrEqual(width - (width < 400 ? 16 : 20) + 0.5);
        for (const tab of tabs) {
          const at = box(tab);
          expect(
            at.right <= key.left + 0.5 || at.bottom <= key.top + 0.5 || at.top >= key.bottom - 0.5,
          ).toBe(true);
        }
        await clear();
      }

      // One level down: no tabs, the slot alone; nothing at all without one.
      t.go('/film');
      await settle();
      await frames();
      expect(t.tabs()).toHaveLength(0);
      // On its side it is wider there: the key has its words under its icon.
      expect(size()).toBe(side ? 96 : 84);
      await clear();
      sync(() => said.set({}));
      await frames();
      expect(table()).toBeNull();
      expect(getComputedStyle(main ?? document.body).paddingInlineStart).toBe('0px');
    });
  }
});

describe('the five tabs, whichever is open, each on one line (05 §3.1, §7.6)', () => {
  // No Arabic interface yet: a draft of its words, laid out right to left.
  const ARABIC = ['الرئيسية', 'البث المباشر', 'أفلام', 'مسلسلات', 'بحث'];
  const SECTIONS = ['home', 'live', 'movies', 'series', 'search'] as const;
  const root = document.documentElement;
  afterEach(() => {
    root.style.fontSize = '';
    root.dir = 'ltr';
  });

  // The Fold closed and three phones, a small tablet, the Fold opened; then a larger text.
  for (const [width, height, text] of [
    [344, 882, 1],
    [360, 780, 1],
    [390, 844, 1],
    [412, 915, 1],
    [744, 1104, 1],
    [884, 1104, 1],
    [344, 882, 1.2],
    [412, 915, 1.4],
  ] as const) {
    it.each(['fr', 'en', 'ar'])(`${String(width)} px, text × ${String(text)}: %s`, async (lang) => {
      await page.viewport(width, height);
      root.style.fontSize = `${String(16 * text)}px`;
      const t = await start(
        SECTIONS.map((section) => route(`/${section}`, writable({}), { topLevel: true, section })),
        { i18n: lang === 'fr' ? fr : en },
      );
      if (lang === 'ar') root.dir = 'rtl';
      for (const [open, section] of SECTIONS.entries()) {
        t.go(`/${section}`);
        await settle();
        const tabs = t.tabs();
        expect(tabs).toHaveLength(5);
        const words = tabs.map((tab) => tab.querySelector('span:last-of-type') ?? tab);
        if (lang === 'ar') {
          for (const [i, word] of words.entries()) word.textContent = ARABIC[i] ?? '';
          await document.fonts.ready;
        }
        await frames();
        const at = words.map((word) => {
          const range = document.createRange();
          range.selectNodeContents(word);
          return range.getBoundingClientRect();
        });
        const where = `${section} open`;
        expect(getComputedStyle(words[open] ?? root).fontWeight, where).toBe('600');
        // One line each, none in its neighbour, all on the screen.
        for (const one of at) expect(one.height, where).toBeLessThan(26 * text);
        const inOrder = lang === 'ar' ? [...at].reverse() : at;
        for (const [i, one] of inOrder.entries()) {
          expect(one.left, where).toBeGreaterThanOrEqual(
            i === 0 ? 0 : (inOrder[i - 1]?.right ?? 0) + 4,
          );
        }
        expect(inOrder[4]?.right, where).toBeLessThanOrEqual(width);
        for (const tab of tabs) expect(box(tab).width, where).toBeGreaterThanOrEqual(48);
      }
    });
  }
});

describe('the table on its side, with the five tabs and a key (US-37, UI-17)', () => {
  // The Fold closed, then with the browser's own bar over the page.
  for (const height of [344, 280]) {
    it(`882 × ${String(height)}: the key is whole at the foot, and every tab can be reached`, async () => {
      await page.viewport(882, height);
      const said = writable<Said>({ slot: RESUME });
      const t = await start([
        route('/home', said, { topLevel: true, section: 'home' }, LONG_PAGE),
        route('/search', writable({}), { topLevel: true, section: 'search' }),
      ]);
      const tabs = t.tabs();
      expect(tabs).toHaveLength(5);
      const key = box(t.item('/resume'));
      expect([key.width, key.height, key.bottom]).toEqual([56, 56, height - 4]);
      const scroller = tabs[0]?.closest('nav');
      if (scroller === null || scroller === undefined) throw new Error('no tabs');
      expect(scroller.scrollHeight > scroller.clientHeight).toBe(height < 344);
      expect(scroller.scrollWidth).toBe(scroller.clientWidth);
      expect(box(scroller).bottom).toBeLessThanOrEqual(key.top);
      for (const [i, tab] of tabs.entries()) {
        scroller.scrollTo({ top: i < 2 ? 0 : scroller.scrollHeight, behavior: 'instant' });
        const at = box(tab);
        expect(at.height).toBeGreaterThanOrEqual(48);
        expect(at.top).toBeGreaterThanOrEqual(0);
        expect(at.bottom).toBeLessThanOrEqual(key.top);
        const gap = i === 0 ? 8 : at.top - box(tabs[i - 1]).bottom;
        expect(gap).toBeGreaterThanOrEqual(8);
      }
    });
  }
});

describe('folding while a sheet is open (05 §3.5)', () => {
  it('the sheet moves from the foot to the side and back, whole, with ✕ in sight and the focus in it', async () => {
    await page.viewport(412, 915);
    const said = writable<Said>({ slot: RESUME });
    const t = await start([route('/home', said, { topLevel: true, section: 'home' }, LONG_PAGE)]);
    t.tap(t.accounts());
    await frames();
    for (const [width, height, side] of [
      [412, 915, null],
      [884, 1104, 480],
      [1104, 884, 480],
      [882, 344, 360],
      [344, 882, null],
    ] as const) {
      await page.viewport(width, height);
      await frames();
      const [dialog] = t.dialogs();
      const sheet = box(dialog?.querySelector('h2')?.parentElement?.parentElement);
      expect([sheet.width, sheet.right]).toEqual([side ?? width, width]);
      expect(side === null ? sheet.bottom : sheet.top).toBe(side === null ? height : 0);
      expect(sheet.top).toBeGreaterThanOrEqual(0);
      expect(sheet.bottom).toBeLessThanOrEqual(height);
      const close = box(t.button('Close', dialog));
      expect(Math.min(close.width, close.height)).toBeGreaterThanOrEqual(48);
      expect(close.right).toBeLessThanOrEqual(width);
      expect(t.focused()).toBe('switcher.other');
      expect(dialog?.contains(document.activeElement)).toBe(true);
      // Under it the table is already the new one, and the page keeps its room.
      const beside = height < 500;
      expect(beside ? box(table()).width : box(table()).height).toBe(
        beside ? 72 : width >= 744 ? 104 : 146,
      );
    }
    t.press('back');
    await frames();
    expect(t.dialogs()).toHaveLength(0);
    expect(document.activeElement).toBe(t.accounts());
  });
});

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
const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((c, i) => Math.abs(c - (b[i] ?? 0))));

/** A colour written `rgb(r, g, b)`, `rgb(r g b / 96%)` or `#rrggbb`, and its alpha. */
function parse(text: string): { readonly color: Rgb; readonly alpha: number } {
  const hex = /^#(..)(..)(..)$/.exec(text.trim());
  const parts =
    hex?.slice(1).map((x) => Number.parseInt(x, 16)) ?? text.match(/[\d.]+/g)?.map(Number);
  const [r = 0, g = 0, b = 0, a = 100] = parts ?? [];
  return { color: [r, g, b], alpha: a / 100 };
}
const token = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The lowest contrast of a colour over a box of the screen. */
function worst(on: Picture, color: Rgb, area: Omit<DOMRect, 'toJSON' | 'x' | 'y'>): number {
  let low = Infinity;
  for (let y = area.top; y < area.bottom; y += 2) {
    for (let x = area.left; x < area.right; x += 2)
      low = Math.min(low, contrast(color, on.at(x, y)));
  }
  return low;
}
const area = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
  width: right - left,
  height: bottom - top,
});

/** What stands on the wall, hidden and shown again: the wall and the light alone stay. */
const bare = (hidden: boolean): void => {
  for (const each of document.querySelectorAll<HTMLElement>('header, main')) {
    each.style.visibility = hidden ? 'hidden' : '';
  }
  const at = table();
  if (at !== null) at.style.visibility = hidden ? 'hidden' : '';
};

const SCREENS = [
  [412, 915],
  [884, 1104],
  [915, 412],
] as const;

/** 05 §2.12's table: x, y, then the two radii. */
type Place = readonly [number, number, number, number];
const SIDEWAYS: Place = [888, 0, 340, 165];
const PLACES: Record<TouchLight, readonly [Place, Place, Place]> = {
  home: [[350, 190, 330, 390], [300, 208, 430, 440], SIDEWAYS],
  section: [[400, 0, 340, 330], [870, 0, 380, 340], SIDEWAYS],
  films: [[350, 190, 330, 390], [300, 208, 430, 440], SIDEWAYS],
  series: [[350, 190, 330, 390], [300, 208, 430, 440], SIDEWAYS],
  player: [[350, 190, 330, 390], [424, 150, 520, 450], SIDEWAYS],
};

/**
 * The light on the screen now stands at `place`: its heart's colour in the middle, still there at 60 %
 * of each radius, gone past it. Read with and without the light's layer, everything else hidden.
 */
async function expectLightAt([cx, cy, rx, ry]: Place, level: number, heart: string): Promise<void> {
  const layer = light();
  if (layer === null) throw new Error('no light');
  bare(true);
  const lit = await pictureOf();
  layer.style.visibility = 'hidden';
  const wall = await pictureOf();
  layer.style.visibility = '';
  bare(false);
  const diff = (x: number, y: number): number | null =>
    x < 1 || y < 1 || x >= innerWidth - 1 || y >= innerHeight - 1
      ? null
      : apart(lit.at(x, y), wall.at(x, y));
  const { color, alpha } = parse(heart);
  const middle: readonly [number, number] = [cx, Math.max(cy, 1)];
  const under = wall.at(...middle);
  const expected = color.map((c, i) => {
    const a = alpha * level;
    return c * a + (under[i] ?? 0) * (1 - a);
  }) as unknown as Rgb;
  expect(apart(lit.at(...middle), expected)).toBeLessThanOrEqual(6);
  let seen = 0;
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const) {
    const within = diff(cx + dx * rx * 0.6, Math.max(cy, 1) + dy * ry * 0.6);
    const past = diff(cx + dx * (rx + 4), Math.max(cy, 1) + dy * (ry + 4));
    if (within !== null) expect(within).toBeGreaterThan(8 * level);
    if (past !== null) expect(past).toBeLessThanOrEqual(1);
    if (within !== null) seen += 1;
  }
  expect(seen).toBeGreaterThanOrEqual(2);
}

/** The words that name a place, on what kind of route, and the colours of the light there. */
const KINDS: readonly (readonly [TouchLight, Partial<RouteDef>, string])[] = [
  ['home', { section: 'home', topLevel: true }, 'home'],
  ['section', { section: 'live', topLevel: true }, 'live'],
  ['section', { section: 'movies', topLevel: true }, 'films'],
  ['section', { section: 'series', topLevel: true }, 'series'],
  ['section', { section: 'settings', topLevel: true }, 'home'],
  // One level down: a long title is on two lines there.
  ['section', { section: 'settings' }, 'home'],
  ['films', {}, 'films'],
  ['series', {}, 'series'],
];

// One test for each thing read from the screen, here and below: a picture of it is slow on a busy
// machine, and a test with several ran out of its 15 s (CHORE-FORM-16, CHORE-FLAKE-17).
describe('the lamp’s light (05 §2.2, §2.12)', () => {
  for (const [i, [width, height]] of SCREENS.entries()) {
    const at = `${String(width)} × ${String(height)}`;

    it(`${at}: none on a route that names no place, whatever its section`, async () => {
      await page.viewport(width, height);
      for (const section of ['home', 'live', 'movies', 'series', 'settings'] as const) {
        await start([route('/home', writable({}), { topLevel: true, section })]);
        expect(light()).toBeNull();
      }
    });

    it(`${at}: each word its colours, and gone again on a route without one`, async () => {
      await page.viewport(width, height);
      const said = writable<Said>({});
      const t = await start([
        ...KINDS.map(([touchLight, more], n) =>
          route(n === 0 ? '/home' : `/k${String(n)}`, said, { ...more, touchLight }),
        ),
        route('/plain', said),
      ]);
      const hearts = new Set<string>();
      for (const [n, [, , colours]] of KINDS.entries()) {
        if (n > 0) t.go(`/k${String(n)}`);
        await settle();
        await frames();
        expect(light()).not.toBeNull();
        expect(document.documentElement.dataset['light']).toBe(colours);
        hearts.add(token('--wall-light-heart'));
      }
      expect(hearts.size).toBe(4);
      t.go('/plain');
      await settle();
      await frames();
      expect(light()).toBeNull();
    });

    for (const [kind, more, colours] of KINDS) {
      it(`${at}: at the place of ${kind}, in the colours of ${colours}`, async () => {
        await page.viewport(width, height);
        await start([route('/home', writable({}), { ...more, touchLight: kind })]);
        await expectLightAt(PLACES[kind][i] ?? SIDEWAYS, 1, token('--wall-light-heart'));
      });
    }

    it(`${at}: the player has none while something plays, then low and faint at its own place`, async () => {
      await page.viewport(width, height);
      const said = writable<Said>({});
      await start([route('/home', said, { touchLight: 'player' })]);
      expect(light()).toBeNull();
      const levels: [StageLamp, number][] = [
        ['low', 0.6667],
        ['faint', 0.3333],
      ];
      for (const [lamp, level] of levels) {
        sync(() => said.set({ stage: { tableTop: 658, light: 'live', lamp } }));
        await frames();
        // The heart is in the hot stop's colour.
        expect(token('--wall-light-heart')).toBe(token('--wall-light-hot'));
        await expectLightAt(PLACES.player[i] ?? SIDEWAYS, level, token('--wall-light-hot'));
      }
      sync(() => said.set({}));
      await frames();
      expect(light()).toBeNull();
    });

    for (const [kind, more] of KINDS) {
      const name = `${kind} ${more.section ?? ''}`.trim();
      it(`${at}, ${name}: the words keep 4.5:1 on it, the icons 3:1; the line has no edge of its own`, async () => {
        await page.viewport(width, height);
        const primary = (): Rgb => parse(getComputedStyle(document.body).color).color;
        const secondary = (): Rgb => parse(token('--color-text-secondary')).color;
        // Home's title is its greeting; every other can be longer than any line.
        const words =
          kind === 'home'
            ? 'Bonsoir'
            : 'Le plus long des titres de film que l’on puisse imaginer ici';
        const said = writable<Said>({ title: { title: words } });
        const t = await start([route('/home', said, { ...more, touchLight: kind })]);
        /** The table's room where it stands on its side. */
        const beside = height < 500 && table() !== null ? 72 : 0;
        const title = t.title();
        const icons = [...(t.line()?.querySelectorAll('button svg') ?? [])].map(box);
        const main = t.element.querySelector<HTMLElement>('main');
        if (title === null || main === null) throw new Error('no title');
        const range = document.createRange();
        range.selectNodeContents(title);
        const over = range.getBoundingClientRect();
        const ink = area(over.left, over.top, Math.min(over.right, box(title).right), over.bottom);
        for (const each of t.line()?.querySelectorAll<HTMLElement>('p, button') ?? []) {
          each.style.color = 'transparent';
        }
        main.style.visibility = 'hidden';
        const shown = await pictureOf();
        expect(worst(shown, primary(), ink), `${name}: the title`).toBeGreaterThanOrEqual(4.5);
        for (const icon of icons) {
          expect(worst(shown, primary(), icon), `${name}: an icon`).toBeGreaterThanOrEqual(3);
        }
        // The first row, as far as 05 §2.12 lets words on the wall go; a page one level down and Home
        // start with their window, which has its own ground.
        const top = box(t.line()).bottom;
        const rows = kind === 'section' ? [area(beside + 20, top, width, top + 56)] : [];
        for (const row of rows) {
          expect(
            worst(shown, primary(), { ...row, right: width - 80 }),
            `${name}: the first row`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            worst(shown, secondary(), { ...row, right: width - 124 }),
            `${name}: its second words`,
          ).toBeGreaterThanOrEqual(4.5);
        }
        // The line's ground is the wall and the light themselves: without it nothing changes.
        const line = t.line();
        if (line === null) throw new Error('no line');
        line.style.visibility = 'hidden';
        const without = await pictureOf();
        const from = beside + 2;
        for (let x = from; x < width; x += 7) {
          for (const y of [1, box(line).bottom - 2]) {
            expect(
              apart(shown.at(x, y), without.at(x, y)),
              `${name} ${String(x)}, ${String(y)}`,
            ).toBeLessThanOrEqual(1);
          }
        }
      });
    }
  }
});

describe('the arch window on touch (05 §2.14)', () => {
  /** The first of the Fold's two pages, or the phone's one. */
  const pageOf = (children: ComponentChildren) => (
    <div style={{ paddingInline: 'var(--page-margin-inline)' }}>
      <div data-page="" style={{ inlineSize: innerWidth >= 744 ? 'calc(50% - 20px)' : '100%' }}>
        {children}
      </div>
    </div>
  );
  const show = async (props: WindowProps): Promise<HTMLElement | null> => {
    await start([
      route('/home', writable({}), { touchLight: 'home' }, pageOf(<Window {...props} />)),
    ]);
    await settle();
    await frames();
    const found = document.querySelector<HTMLElement>(`.${windowStyles['window'] ?? 'none'}`);
    const image = found?.querySelector('img');
    if (image !== null && image !== undefined) {
      for (let i = 0; i < 50 && !(image.complete && image.naturalWidth > 0); i++) await frames();
      await image.decode();
      await frames();
    }
    return found;
  };
  const ORNAMENT: WindowPicture = { kind: 'ornament', seed: 'Example' };

  for (const [width, height, inline, heights] of [
    [344, 882, 312, { home: 283.5, film: 377.4, series: 251.6 }],
    [360, 780, 328, { home: 298, film: 396.8, series: 264.5 }],
    [412, 915, 372, { home: 338, film: 450, series: 300 }],
    [480, 900, 440, { home: 399.8, film: 532.3, series: 354.8 }],
    [560, 900, 520, { home: 399.8, film: 532.3, series: 354.8 }],
    [884, 1104, 402, { home: 424, film: 600, series: 600 }],
  ] as const) {
    it(`${String(width)} × ${String(height)}: ${String(inline)} wide, the height of 05’s table, its arch half its width`, async () => {
      await page.viewport(width, height);
      for (const size of ['home', 'film', 'series'] as const) {
        const found = await show({ picture: ORNAMENT, size });
        expect(box(found).width).toBeCloseTo(inline, 0);
        expect(box(found).height, size).toBeCloseTo(heights[size], 0);
        const { borderTopLeftRadius, borderTopRightRadius } = getComputedStyle(
          found ?? document.body,
        );
        const arch = `50% ${String(inline / 2)}px`;
        expect([borderTopLeftRadius, borderTopRightRadius]).toEqual([arch, arch]);
      }
      // A failure's is the Fold's only.
      const failure = await show({ picture: { ...ORNAMENT, veiled: true }, size: 'failure' });
      const size = failure === null ? null : [box(failure).width, box(failure).height];
      expect(size).toEqual(width === 884 ? [360, 457.25] : null);
    });
  }

  it('915 × 412: none, its words included', async () => {
    await page.viewport(915, 412);
    for (const size of ['home', 'film', 'series', 'failure'] as const) {
      expect(await show({ picture: ORNAMENT, size, children: <p>Example words</p> })).toBeNull();
      expect(document.body.textContent).not.toContain('Example words');
    }
  });

  const WHITE = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="780"><rect width="780" height="780" fill="#fff"/></svg>',
  )}`;
  const PICTURES: readonly (readonly [string, WindowPicture, white?: true])[] = [
    ['a backdrop', { kind: 'backdrop', url: WHITE, seed: 'Example' }, true],
    ['a poster', { kind: 'poster', url: WHITE, seed: 'Example' }, true],
    ['a logo', { kind: 'plate', name: 'Example News', url: WHITE }],
    ['initials', { kind: 'plate', name: 'Example News' }],
    ['the ornament', ORNAMENT],
    ['the mark', { kind: 'mark', lit: true }],
    ['an icon', { kind: 'icon', icon: 'settings' }],
    ['a code', { kind: 'qr', code: <div style={{ blockSize: '200px' }} />, label: 'Code' }],
  ];

  for (const [width, height] of [
    [344, 882],
    [412, 915],
    [884, 1104],
  ] as const) {
    for (const [name, picture, white = false] of PICTURES) {
      it(`${String(width)} px: two lines of title and the line under it keep 4.5:1 over ${name}${white ? ', all white' : ''}`, async () => {
        await page.viewport(width, height);
        const found = await show({
          picture,
          size: 'home',
          children: (
            <>
              <h2
                style={{
                  fontSize: 'var(--type-display-size)',
                  lineHeight: 'var(--type-display-line)',
                  fontWeight: 600,
                }}
              >
                Les Veilleurs du marais oublié
              </h2>
              <p>fin à 22:06</p>
            </>
          ),
        });
        const words = [...(found?.querySelectorAll<HTMLElement>('h2, p') ?? [])];
        expect(words).toHaveLength(2);
        expect(box(words[0]).height, 'two lines').toBe(68);
        const colour = parse(getComputedStyle(words[0] ?? document.body).color).color;
        const areas = words.map((each) => {
          const range = document.createRange();
          range.selectNodeContents(each);
          return range.getBoundingClientRect();
        });
        for (const each of words) each.style.color = 'transparent';
        const shown = await pictureOf();
        // The picture is there, bare above the words' veil.
        const pane = box(found);
        const bright = apart(shown.at(pane.left + pane.width / 2, pane.top + 40), [255, 255, 255]);
        expect(bright === 0, name).toBe(white);
        for (const [n, at] of areas.entries()) {
          expect(worst(shown, colour, at), `${name}, line ${String(n)}`).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      });
    }
  }
});
