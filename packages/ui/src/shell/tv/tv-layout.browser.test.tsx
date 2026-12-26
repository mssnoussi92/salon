// The TV's frame in a real Chromium with the real stylesheets (UI-13b; 05 §2.12 to §2.14, §3.2, §3.6, §4.4,
// §7.1): the top line in both languages with a long nickname, each wall's boxes where 05 §3.2 puts them, its
// words whole and readable on the light, and the plain stage under a screen that says nothing. What the
// frame does is tv-frame.test.tsx's. Placeholders only.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout tv-layout` writes them into the git-ignored out/ui-13b/.
import type { Countdown } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { linesOf, readable } from '../stage/readable.test-support.ts';
import type { WallSays } from '../stage/types.ts';
import wallStyles from '../stage/wall.module.css';
import { WALLS, type FrameWall } from '../stage/walls.test-support.tsx';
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
import shellStyles from '../shell.module.css';
import styles from './frame.module.css';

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
afterEach(stop);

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
  const started = startTouch({ i18n: fr, mode: 'tv', routes, ...more });
  s = started;
  await settle();
  await document.fonts.ready;
  await frames();
  return started;
}

/** A box in the 1920 × 1080 canvas of docs/05, whatever the TV's page measures: left, top, right, bottom. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
const box = (element: Element | null | undefined): Box => {
  if (element === null || element === undefined) throw new Error('not there');
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const k = 1920 / innerWidth;
  return { left: left * k, top: top * k, right: right * k, bottom: bottom * k };
};
const one = (name: string, sheet = styles): HTMLElement | null =>
  document.querySelector(`.${sheet[name] ?? 'none'}`);
const all = (name: string, sheet = styles): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(`.${sheet[name] ?? 'none'}`),
];
const main = (): HTMLElement => document.querySelector('main') as HTMLElement;
const picture = async (name: string): Promise<void> => {
  if (!shots) return;
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
  await page.screenshot({ path: `../../../../../out/ui-13b/tv-${name}.png` });
};

const SIZES = [
  [1920, 1080],
  [1280, 720],
  // The household's TV app: the same canvas at half the size, on twice the pixels.
  [960, 540],
] as const;

const SOON: Countdown = { band: 'warning', minutesLeft: 312 };
const LONG_NAME = 'Abonnement principal du salon, essai de décembre et de janvier';
const HOME: readonly RouteDef[] = [
  route('/home', writable<Said>({}), { topLevel: true, section: 'home' }),
];

describe('the top line (05 §3.2, §4.4)', () => {
  const words = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>('header nav button'),
  ];

  for (const [width, height] of SIZES) {
    for (const [language, view] of [
      ['fr', 'one'],
      ['fr', 'all'],
      ['en', 'one'],
      ['fr', null],
      ['en', null],
    ] as const) {
      const which =
        view === null ? 'one account' : view === 'all' ? 'all of three' : 'one of three';
      it(`${String(width)} px, ${language}, ${which}, a long nickname that ends soon: one line, nothing over anything`, async () => {
        await page.viewport(width, height);
        const t = await start(HOME, {
          i18n: language === 'fr' ? fr : en,
          active: account(LONG_NAME, SOON),
          ...(view === null ? {} : { several: { view, expiry: null } }),
        });
        /** The mark, the sections, the accounts, the clock: from the safe area to the safe area. */
        const inLine = (): void => {
          const row = [one('brand'), ...words(), t.accounts(), one('clock')].map(box);
          expect(row[0]?.left).toBeCloseTo(96, 0);
          expect(row[row.length - 1]?.right).toBeCloseTo(1920 - 96, 0);
          for (const [i, at] of row.entries()) {
            expect(at.left).toBeGreaterThanOrEqual((row[i - 1]?.right ?? 0) - 0.5);
            expect(Math.abs((at.top + at.bottom) / 2 - 80)).toBeLessThanOrEqual(2);
          }
          for (const key of [...words(), t.accounts()]) {
            const at = box(key);
            expect([Math.round(at.top), Math.round(at.bottom)]).toEqual([48, 112]);
          }
          for (const tab of words()) {
            const [text] = linesOf(tab);
            expect(linesOf(tab)).toHaveLength(1);
            expect(text?.width).toBeLessThanOrEqual(tab.getBoundingClientRect().width);
          }
        };
        const read = async (): Promise<void> => {
          const name = all('accountsWords').filter((el) => el.offsetWidth > 0);
          const lows = await readable([...words(), ...name, one('clock') as HTMLElement]);
          expect(lows.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
        };
        inLine();
        // The control says its words at rest only where one account of several is chosen.
        expect(all('accountsWords').some((el) => el.offsetWidth > 0)).toBe(view === 'one');
        await read();
        await picture(`line-${language}-${String(view)}-${String(width)}`);
        t.press('up');
        t.press('up');
        await frames();
        expect(t.focused()).toBe('header/account');
        inLine();
        const said = all('accountsWords').filter((el) => el.offsetWidth > 0);
        // The name, and how long it has left.
        expect(said).toHaveLength(view === 'all' ? 1 : 2);
        await read();
        await picture(`line-focus-${language}-${String(view)}-${String(width)}`);
      });
    }
  }

  it('says nothing more under a dialog, and stays where it is', async () => {
    await page.viewport(1920, 1080);
    const t = await start(HOME);
    const before = box(t.line());
    t.press('up');
    t.press('up');
    t.press('ok');
    await settle();
    expect(t.dialogs()).toHaveLength(1);
    expect(t.line()?.getAttribute('aria-hidden')).toBe('true');
    expect(box(t.line())).toEqual(before);
  });
});

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** What a TV's screen says of the same walls: a film's keys and Home's are on the table there. */
function onTv({ says, route: spec }: FrameWall): WallSays {
  if (spec.tableTop !== 678 && !(spec.tableTop === 768 && says.plot !== undefined)) return says;
  const words: Writable<WallSays> = { ...says };
  delete words.keys;
  delete words.progress;
  return words;
}

/** 05 §3.2: the table's edge is the kind's own number; the window's left, top, width, height. */
const WINDOWS: Readonly<Record<number, readonly [number, number, number, number]>> = {
  376: [1404, 48, 420, 330],
  658: [1206, 48, 618, 612],
  660: [1012, 48, 812, 614],
  678: [960, 48, 864, 632],
  768: [960, 48, 864, 722],
};
const CODE = [1164, 48, 660, 722] as const;

/** 05 §3.6: how far a word goes, in the first colour and in the second, from x 96. */
const REACH: Readonly<Record<number, readonly [number, number]>> = {
  270: [1078, 1078],
  376: [1024, 952],
  658: [1024, 928],
  660: [834, 696],
  678: [664, 592],
  768: [664, 592],
};

const NAMES = Object.keys(WALLS) as (keyof typeof WALLS)[];

describe('the walls (05 §3.2, §3.6)', () => {
  for (const [width, height] of SIZES) {
    it.each(NAMES)(`${String(width)} px: %s, whole and readable`, async (name) => {
      await page.viewport(width, height);
      const wall: FrameWall = WALLS[name];
      const { tableTop } = wall.route;
      const says = onTv(wall);
      const said = writable<Said>({ stage: wall.route, wall: says });
      const place: Partial<RouteDef> =
        wall.section === null ? {} : { topLevel: true, section: wall.section };
      await start([route('/home', said, place)], { active: account(LONG_NAME) });
      await picture(`${name}-${String(width)}`);

      const table = box(one('table'));
      expect([table.left, Math.round(table.top), table.right]).toEqual([0, tableTop, 1920]);
      expect(box(main()).top).toBeCloseTo(tableTop + 2, 0);
      expect(box(main()).bottom).toBeCloseTo(1080, 0);

      const column = one('column', wallStyles);
      const parts = [...(column?.children ?? [])].filter((el) => {
        const at = box(el);
        return at.bottom > at.top;
      });
      expect(parts.length).toBeGreaterThan(0);
      const frame = one('arch');
      const end = frame === null ? 1920 - 96 : box(frame).left;
      for (const [i, el] of parts.entries()) {
        const at = box(el);
        const what = `${el.tagName} ${String(i)}`;
        // A plot's own shape reaches 8 px past its words.
        expect(at.left, `${what}: the start`).toBeGreaterThanOrEqual(82);
        expect(at.right, `${what}: the end`).toBeLessThanOrEqual(end + 0.5);
        expect(at.top, `${what}: under the line`).toBeGreaterThanOrEqual(111.5);
        expect(at.bottom, `${what}: over the table`).toBeLessThanOrEqual(tableTop + 0.5);
        for (const other of parts.slice(i + 1)) {
          const next = box(other);
          const clear = at.bottom <= next.top + 1 || at.right <= next.left + 1;
          expect(clear, `${what} and ${other.tagName}`).toBe(true);
        }
      }
      // The window: its place, whatever stands in it.
      const at = frame === null ? undefined : box(frame);
      expect(
        at && [at.left, at.top, at.right - at.left, at.bottom - at.top].map(Math.round),
      ).toEqual(
        says.window === undefined
          ? undefined
          : [...(says.window.kind === 'qr' ? CODE : (WINDOWS[tableTop] ?? []))],
      );
      // Never cut: the sentence, and a title that two lines hold (05 §2.4). A section's keeps to one line.
      const title = column?.querySelector('h1') as HTMLElement;
      const oneLine = name === 'filmsLong' || name === 'live';
      const whole = [...all('sentence', wallStyles), ...(oneLine ? [] : [title])];
      for (const el of whole) {
        const line = parseFloat(getComputedStyle(el).lineHeight);
        expect(el.scrollHeight - el.clientHeight, el.textContent ?? '').toBeLessThan(line / 2);
      }
      // On the one line of a wall of posters the name gives way to the keys, which end where the page does
      // and stand 24 clear of the words (05 §3.6).
      const inLine =
        tableTop === 270 ? [...(one('keys', wallStyles)?.children ?? [])].map(box) : [];
      const before = Math.max(...all('facts', wallStyles).map((el) => box(el).right), 0);
      expect(inLine[inLine.length - 1]?.right ?? 1920 - 96).toBeCloseTo(1920 - 96, 0);
      expect((inLine[0]?.left ?? Infinity) - before).toBeGreaterThanOrEqual(24 - 0.5);
      expect(inLine.length === 0 || box(title).right - box(title).left > 480).toBe(true);
      const [first = 0, second = 0] = REACH[tableTop] ?? [];
      for (const [el, most] of [
        [title, first] as const,
        ...all('sentence', wallStyles).map((line) => [line, first] as const),
        // The small print under a sentence goes as far as the sentence (stage/DESIGN.md §6).
        ...all('facts', wallStyles).map(
          (line) => [line, says.sentence === undefined ? second : first] as const,
        ),
      ]) {
        for (const line of linesOf(el)) {
          expect((line.right * 1920) / width - 96, el.textContent ?? '').toBeLessThanOrEqual(
            most + 1,
          );
        }
      }
      const texts = [
        title,
        ...['sentence', 'facts', 'code', 'plotText'].flatMap((part) => all(part, wallStyles)),
        one('clock') as HTMLElement,
      ];
      expect((await readable(texts)).filter(({ ratio }) => ratio < 4.5)).toEqual([]);
    });
  }
});

// Under every screen that no item has redrawn yet (05 §3.2): it needs 892 TV px of height.
describe('the plain stage', () => {
  /** As the screens size themselves: the lists by the room they are given, the pages by their content. */
  const full = <div data-full style={{ blockSize: 'var(--screen-block-size)' }} />;

  for (const [width, height] of SIZES) {
    it(`${String(width)} px: the table at 134, the screen's first line in it, the last over the safe area`, async () => {
      await page.viewport(width, height);
      const t = await start([
        route('/home', writable<Said>({}), { topLevel: true, section: 'live' }),
        {
          pattern: '/full',
          load: () =>
            Promise.resolve({
              createModel: () => ({ dispose: () => undefined }),
              View: () => full,
            }),
        },
      ]);
      const at = box(main());
      // Two pixels under the edge: what scrolls passes under its light.
      expect([at.left, at.top, at.right, at.bottom].map(Math.round)).toEqual([0, 136, 1920, 1080]);
      expect(Math.round(box(one('table')).top)).toBe(134);
      // The screen pads its own top by the page's margin; this one has none, so its key is there at once.
      expect(document.documentElement.scrollHeight).toBe(height);
      expect(document.documentElement.scrollWidth).toBe(width);
      sync(() => t.go('/full'));
      await settle();
      await frames();
      const room = box(document.querySelector('[data-full]'));
      const margin = 54;
      // Its first line is 22 under the edge, and its last over the safe area: 870 for what one reads, and
      // the 22 over it make 892.
      expect(Math.round(room.top + margin)).toBe(134 + 22);
      expect(Math.round(room.bottom)).toBe(1080);
      expect(Math.round(room.bottom - margin - 134)).toBeGreaterThanOrEqual(892);
    });
  }

  it('an edge that moves within a screen changes nothing that the screen inherits', async () => {
    await page.viewport(1920, 1080);
    const says = writable<Said>({ stage: { tableTop: 678 }, wall: { title: 'Un titre', size: 1 } });
    await start([route('/home', says, { topLevel: true, section: 'home' })]);
    // Each property that a child of the screen's box has, its variables too: one that changed would have
    // every element of the screen styled again.
    const names = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
      .flatMap((text) => text.match(/--[a-z][a-z0-9-]*/g) ?? []);
    const inherited = (): readonly string[] => {
      const style = getComputedStyle(main().appendChild(document.createElement('i')));
      return [...new Set(names)].map((name) => `${name}: ${style.getPropertyValue(name)}`);
    };
    const before = inherited();
    expect(before.length).toBeGreaterThan(100);
    sync(() => says.set({ stage: { tableTop: 376 }, wall: { title: 'Un titre', size: 2 } }));
    await settle();
    await frames();
    expect(Math.round(box(main()).top)).toBe(378);
    expect(Math.round(box(one('table')).top)).toBe(376);
    expect(inherited()).toEqual(before);
  });

  const TITLE: WallSays = { title: 'Un titre', size: 1 };

  for (const [width, height] of SIZES) {
    it(`${String(width)} px: a toast is 24 under the line, over Home's table, inside the safe area (05 §2.16)`, async () => {
      await page.viewport(width, height);
      const t = await start([
        route('/home', writable<Said>({ stage: { tableTop: 678 }, wall: TITLE }), {
          topLevel: true,
          section: 'home',
        }),
      ]);
      sync(() => void t.shell.context.overlays.showToast({ text: 'Ajouté aux favoris' }));
      const short = box(one('toast', shellStyles));
      expect(Math.round(short.top)).toBe(112 + 24);
      expect(short.right).toBeCloseTo(1920 - 96, 0);
      const long = `« ${Array(3).fill(LONG_NAME).join(' », « ')} »`;
      sync(() => void t.shell.context.overlays.showToast({ text: long }));
      sync(() => void t.shell.context.overlays.showToast({ text: long }));
      const toasts = all('toast', shellStyles).map(box);
      expect(toasts).toHaveLength(3);
      for (const at of toasts) {
        expect(at.left).toBeGreaterThanOrEqual(96 - 0.5);
        expect(at.right).toBeLessThanOrEqual(1920 - 96 + 0.5);
        expect(at.bottom).toBeLessThanOrEqual(678);
      }
    });
  }

  /** Home on a stage of this table's edge, with a line about an account that ends. */
  const withNotice = (tableTop: 134 | 376 | 678, wall = TITLE): Promise<TouchShell> => {
    const says = writable<Said>({
      ...(tableTop === 134 ? {} : { stage: { tableTop }, wall }),
      notice: {
        icon: 'warning',
        text: '« Essai du salon, janvier » se termine dans moins d’une minute',
        onOpen: () => undefined,
      },
    });
    return start([route('/home', says, { topLevel: true, section: 'home' })]);
  };

  it('the notice, on the wall: y 128, 64 high, before the window, and nothing moves for it', async () => {
    await page.viewport(1920, 1080);
    await start([
      route('/home', writable<Said>({ stage: { tableTop: 678 }, wall: TITLE }), {
        topLevel: true,
        section: 'home',
      }),
    ]);
    const before = [box(main()), box(one('title', wallStyles))];
    await withNotice(678);
    const said = box(one('notice', wallStyles));
    expect([said.left, said.top, said.bottom].map(Math.round)).toEqual([96, 128, 192]);
    // Home's window is an arch: at the line's foot its rim is 1,070 from the start.
    expect(said.right).toBeLessThan(1070 - 24);
    expect([box(main()), box(one('title', wallStyles))]).toEqual(before);
    expect(said.bottom).toBeLessThanOrEqual(box(one('title', wallStyles)).top);
    const words = one('notice', wallStyles)?.querySelector('span:last-child');
    expect(words?.scrollWidth).toBeLessThanOrEqual(words?.clientWidth ?? 0);
  });

  it.each([
    ['one line', 'Le journal'],
    ['a long title', 'Un film d’exemple dont le titre est long, et qui ne finit jamais de la nuit'],
  ])(
    'the notice, under the high table: the words are under it, over the table (%s)',
    async (_, title) => {
      await page.viewport(1920, 1080);
      await withNotice(376, { title, facts: 'Exemple, fin à 21:30', size: 2 });
      const said = box(one('notice', wallStyles));
      expect([said.top, said.bottom].map(Math.round)).toEqual([128, 192]);
      expect(box(one('title', wallStyles)).top).toBeGreaterThanOrEqual(said.bottom);
      expect(box(one('facts', wallStyles)).bottom).toBeLessThanOrEqual(376);
    },
  );

  it('the notice, on the plain stage: at the top of the table, the screen under it, to the TV’s end', async () => {
    await page.viewport(1920, 1080);
    await withNotice(134);
    const said = box(one('notice', wallStyles));
    expect([said.left, said.top, said.bottom].map(Math.round)).toEqual([96, 156, 220]);
    expect(Math.round(box(main()).top)).toBe(222);
    expect(Math.round(box(main()).bottom)).toBe(1080);
  });

  it('a page one level down is cut to the table’s corners, a list never', async () => {
    await page.viewport(1920, 1080);
    const t = await start([
      ...HOME,
      route('/film', writable<Said>({}), { stage: { tableTop: 134, light: 'films' } }),
    ]);
    expect(getComputedStyle(main()).borderTopLeftRadius).toBe('0px');
    t.go('/film');
    await settle();
    expect(getComputedStyle(main()).borderTopLeftRadius).not.toBe('0px');
  });
});
