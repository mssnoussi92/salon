// The line of words over the TV's wall of posters (UI-21; 05 §3.6, §4.7), in a real Chromium with the
// real stylesheets: a film's title, its year and rating and its language chips stand on one line, which ends
// before the choices at the wall's end, and it is the title that gives way: to a smaller size, then to two
// lines. happy-dom lays nothing out, so tv-browse.test.tsx checks what is written and this file that it is
// whole. Placeholders only: made-up names, no provider.
import type { ItemSummary } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { mouse, onScreen, swipe, wheelOver } from '../../components/press.test-support.ts';
import { EDGE_WAIT_MS } from '../../shell/pointer-scroll.ts';
import { atRest } from '../../shell/test-support.tsx';
import { BACKUP, fakeTitles, group, MONDAY, SPARE, together } from './grouped.test-support.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  film,
  films,
  settle,
  startBrowse,
  stopBrowses,
  type Browse,
} from './test-support.tsx';

const LATIN = 'An example film with a long title that goes on and on';
/** "The film of the example, and its long title": the same length, near enough. */
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
  document.documentElement.removeAttribute('dir');
});

const box = (element: Element): DOMRect => element.getBoundingClientRect();
/** All of a name is there: no line past the box, and none wider. (A letter's tail may be, by a few px.) */
const whole = (name: Element): boolean =>
  name.scrollWidth <= name.clientWidth && name.scrollHeight < name.clientHeight + 24;
/** The two lines of 48 that a long name takes (05 §2.4). */
const IN_TWO = 96;

it.each([
  ['Latin', LATIN, 'ltr'],
  ['Arabic', ARABIC, 'ltr'],
  ['Latin, mirrored', LATIN, 'rtl'],
  ['Arabic, mirrored', ARABIC, 'rtl'],
] as const)(
  'a long title (%s) leaves the facts and the chip whole, and is whole in two lines',
  async (_name, title, dir) => {
    await page.viewport(1920, 1080);
    document.documentElement.setAttribute('data-ui', 'tv');
    document.documentElement.dir = dir;
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(
      cached(categories(1).map((each) => ({ ...each, langTags: ['fr' as const] }))),
    );
    catalogue.items.mockResolvedValue(
      cached([film('1', { name: title, title, year: 2026, rating: 7.4 })]),
    );
    const b = await startBrowse({ uiMode: 'tv', catalogue });
    await settle();
    b.press('right');
    for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));

    const words = b.host.querySelector("[data-stage='words']");
    const [line, facts, end] = [...(words?.children ?? [])];
    const name = line?.firstElementChild;
    const chip = end?.querySelector('li, span');
    if (!words || !name || !facts || !chip) throw new Error('no title, facts and chip on the wall');
    expect([name.textContent, facts.textContent, chip.textContent]).toEqual([
      title,
      '2026, rated 7.4',
      'FR',
    ]);
    const layer = box(words);
    // The chip whole, its own box and its letters; the facts too.
    for (const each of [facts, chip]) {
      expect(box(each).left).toBeGreaterThanOrEqual(layer.left);
      expect(box(each).right).toBeLessThanOrEqual(layer.right);
      expect(each.scrollWidth).toBeLessThanOrEqual(each.clientWidth);
    }
    expect([box(name).height, whole(name)]).toEqual([IN_TWO, true]);
    expect(box(name).bottom).toBeLessThanOrEqual(layer.bottom);
  },
);

it('a long category’s name is whole on the wall (05 §4.7)', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const long = 'Example French Movies of the Year | أفلام فرنسية للمثال';
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(
    cached(categories(1).map((each) => ({ ...each, name: long }))),
  );
  catalogue.items.mockResolvedValue(cached(films(30)));
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await settle();
  await atRest();
  const name = b.host.querySelector("[data-stage='words'] bdi");
  if (name === null) throw new Error('no name on the wall');
  expect([name.textContent, box(name).height, whole(name)]).toEqual([long, IN_TWO, true]);
});

it('while the films load: the shapes of the posters alone, none on the next row’s (05 §4.15.1)', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(1)));
  catalogue.items.mockReturnValue(new Promise(() => undefined));
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await settle();
  await atRest();
  const lists = b.host.querySelectorAll('main ul');
  const shapes = [...(lists[lists.length - 1]?.querySelectorAll('li > *') ?? [])].map(box);
  expect(shapes.length).toBeGreaterThan(11);
  for (const { width, height } of shapes) expect([width, height]).toEqual([206, 309]);
});

it("the focused poster's halo: 1.7 × its width, 2.2 × its height, the poster in its middle (05 §2.8)", async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(1)));
  catalogue.items.mockResolvedValue(cached(films(30)));
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await settle();
  for (const key of ['right', 'right', 'down'] as const) b.press(key);
  await atRest();
  const poster = document.activeElement;
  const halo = b.host.querySelector("[data-look='halo']");
  if (poster === null || halo === null) throw new Error('no poster under the focus, or no halo');
  const [of, light] = [box(poster), box(halo)];
  expect(of.width).toBeCloseTo(206, 0);
  expect(light.width / of.width).toBeCloseTo(1.7, 2);
  expect(light.height / of.height).toBeCloseTo(2.2, 2);
  expect(Math.abs((light.left + light.right) / 2 - (of.left + of.right) / 2)).toBeLessThan(1);
  expect(Math.abs((light.top + light.bottom) / 2 - (of.top + of.bottom) / 2)).toBeLessThan(1);

  // On the first row it reaches the wall's words, and is under them. (Neither hears a pointer.)
  b.press('up');
  await atRest();
  const words = b.host.querySelector<HTMLElement>("[data-stage='words']");
  if (words === null || !(halo instanceof HTMLElement)) throw new Error('no words, or no halo');
  words.style.pointerEvents = 'auto';
  halo.style.pointerEvents = 'auto';
  const [text, over] = [box(words), box(halo)];
  expect(over.top).toBeLessThan(text.bottom);
  const both = document
    .elementsFromPoint((over.left + over.right) / 2, text.bottom - 2)
    .filter((each) => each === halo || words.contains(each));
  expect(both.length).toBeGreaterThan(1);
  expect(both[both.length - 1]).toBe(halo);

  // The fifth poster's reaches Sort, which is over it too.
  for (let i = 0; i < 3; i++) b.press('right');
  await atRest();
  const sort = b.host.querySelector('main [aria-haspopup="menu"]');
  if (sort === null) throw new Error('no Sort');
  const [at, near] = [box(sort), box(halo)];
  const [x, y] = [Math.max(at.left, near.left) + 20, (at.top + at.bottom) / 2];
  expect(x).toBeLessThan(near.right);
  expect(near.top).toBeLessThan(y);
  const there = document.elementsFromPoint(x, y);
  const [key, under] = [there.findIndex((each) => sort.contains(each)), there.indexOf(halo)];
  expect(key).toBeGreaterThanOrEqual(0);
  expect(under).toBeGreaterThan(key);
});

describe("the choices at the wall's end (CHORE-TV-21)", () => {
  const FACTS = { year: 2026, rating: 7.4 };
  const SHORT = 'Example 2';
  const two = (title: string): ItemSummary[] => [
    film('1', { name: title, title, ...FACTS }),
    film('2', { name: SHORT, title: SHORT, ...FACTS }),
  ];
  /** Nicknames as long as a household writes them, and the longest that French and Arabic have. */
  const NICKNAME = {
    usual: 'Backup',
    long: 'Abonnement de secours de la chambre du fond',
    arabic: 'اشتراك الغرفة الثانية في آخر البيت',
  } as const;

  /** Movies in French, these films; `nickname`: under All accounts, "Depuis : Ensemble : …" too (US-71 AC11). */
  async function open(
    shown: readonly ItemSummary[],
    dir: 'ltr' | 'rtl',
    nickname: string | null,
  ): Promise<Browse> {
    await page.viewport(1920, 1080);
    document.documentElement.setAttribute('data-ui', 'tv');
    document.documentElement.dir = dir;
    const list = categories(1).map((each) => ({ ...each, langTags: ['fr', 'sub'] as const }));
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(list));
    catalogue.items.mockResolvedValue(cached([...shown]));
    let accounts: ReturnType<typeof together> | undefined;
    if (nickname !== null) {
      const saved = [{ ...MONDAY, nickname }, BACKUP, SPARE];
      const titles = fakeTitles('movie', saved);
      const entry = group('Category 1', { n: 1, in: saved });
      titles.rail.mockResolvedValue({ groups: [entry], notes: [] });
      titles.items.mockResolvedValue([...shown]);
      titles.categories.mockReturnValue(list);
      // The others' films are too many to be shown with its own.
      accounts = together({ accounts: saved, titles, maxCopies: shown.length });
    }
    const b = await startBrowse({
      uiMode: 'tv',
      locale: 'fr-FR',
      ...(accounts === undefined ? { catalogue } : { accounts }),
    });
    await settle();
    await frames();
    return b;
  }

  const frames = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  };

  /** The wall's words and the choices beside them, as they stand. */
  function wall(b: Browse) {
    const words = b.host.querySelector("[data-stage='words']");
    const [line, facts, end] = [...(words?.children ?? [])];
    const name = line?.firstElementChild;
    const keys = [...b.host.querySelectorAll('main [aria-haspopup="menu"]')];
    if (!words || !line || !name || !facts || !end) throw new Error('no words on the wall');
    if (keys.length === 0) throw new Error('no choices on the wall');
    const chips = [...end.querySelectorAll('*')].filter((each) => each.childElementCount === 0);
    return { words, line, name, facts, chips, keys };
  }

  /** The words end before the first choice; the facts and the chips are whole; the choices are too. */
  function apart(b: Browse, dir: 'ltr' | 'rtl'): ReturnType<typeof wall> {
    const w = wall(b);
    const screen = document.documentElement.clientWidth;
    const start = (of: Element): number => (dir === 'ltr' ? box(of).left : screen - box(of).right);
    const end = (of: Element): number => (dir === 'ltr' ? box(of).right : screen - box(of).left);
    const first = Math.min(...w.keys.map(start));
    for (const each of [w.words, w.line, w.facts, ...w.chips]) {
      expect(end(each)).toBeLessThan(first);
      expect(start(each)).toBeGreaterThanOrEqual(96 - 0.5);
    }
    for (const each of [w.facts, ...w.chips]) {
      expect(end(each)).toBeLessThanOrEqual(end(w.words));
      expect(each.scrollWidth).toBeLessThanOrEqual(each.clientWidth);
    }
    for (const key of w.keys) expect(end(key)).toBeLessThanOrEqual(1824 + 0.5);
    return w;
  }

  it.each([
    ['one choice', null],
    ['two choices', NICKNAME.usual],
    ['two, an account with a long name', NICKNAME.long],
    ['two, an account with a long Arabic name', NICKNAME.arabic],
  ] as const)(
    '%s: the words end before the first, the title gives way',
    async (_name, nickname) => {
      for (const dir of ['ltr', 'rtl'] as const) {
        for (const title of [LATIN, ARABIC]) {
          const b = await open(two(title), dir, nickname);
          // On the categories: the open one's name and its count.
          const rail = apart(b, dir);
          expect([rail.name.textContent, rail.facts.textContent]).toEqual([
            'Category 1',
            '2 films',
          ]);
          const from = rail.keys.filter((key) => key.textContent?.startsWith('Depuis'));
          expect(from).toHaveLength(nickname === null ? 0 : 1);

          b.press('right');
          await frames();
          const long = apart(b, dir);
          expect(long.name.textContent).toBe(title);
          expect(long.chips.map((chip) => chip.textContent)).toEqual(['FR', 'VOST']);
          // In two lines: whole beside one choice, with an ellipsis at their end beside two.
          expect(box(long.name).height).toBe(IN_TWO);
          expect(nickname !== null || whole(long.name)).toBe(true);

          // A short one is whole, whatever the choices leave.
          b.press('right');
          await frames();
          const short = apart(b, dir);
          expect(short.name.textContent).toBe(SHORT);
          expect(whole(short.name)).toBe(true);
          stopBrowses();
        }
      }
    },
  );

  it('a title takes the largest size that its room holds: full, smaller, then two lines', async () => {
    // One letter more at a time, so that each step shows whatever this machine's font is.
    const titles = Array.from({ length: 24 }, (_, i) => 'Example '.repeat(4).slice(0, i + 2));
    const sizes = async (nickname: string | null): Promise<number[]> => {
      const list = titles.map((title, i) => film(String(i + 1), { name: title, title, ...FACTS }));
      const b = await open(list, 'ltr', nickname);
      b.press('right');
      const grid = b.engine.focused.get()?.id ?? '';
      const px: number[] = [];
      for (const index of titles.keys()) {
        b.engine.focus(grid, { index });
        await frames();
        px.push(Number.parseFloat(getComputedStyle(apart(b, 'ltr').name).fontSize));
      }
      stopBrowses();
      return px;
    };
    const [alone, beside] = [await sizes(null), await sizes(NICKNAME.long)];
    expect([...new Set(beside)]).toEqual([84, 56, 40]);
    expect(beside).toEqual([...beside].sort((a, b) => b - a));
    // The same title has more room beside one choice.
    expect(alone[beside.indexOf(56)]).toBe(84);
  });
});

it('by hand: the wall follows a finger to the px, the wheel a line a notch (CHORE-SCREEN-20)', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(20)));
  catalogue.items.mockResolvedValue(cached(films(60)));
  const b = await startBrowse({ uiMode: 'tv', catalogue });
  await settle();
  await atRest();
  const tops = (): number[] =>
    [...b.host.querySelectorAll('main ul')].map((list) => Math.round(box(list).top));
  const [rail = 0, wall = 0] = tops();
  const from = onScreen(0.5, 0.8);
  await swipe(from, { ...from, y: from.y - 400 });
  expect(tops()).toEqual([rail, wall - 400]);
  await wheelOver(from, 100);
  await atRest();
  expect(tops()).toEqual([rail, wall - 400 - 341]);
  await swipe(from, { ...from, y: from.y + 200 });
  expect(tops()).toEqual([rail, wall - 541]);

  // The end of a category, where the wall's clipping box is too (it has room for a poster's light).
  const end = onScreen(380 / 1920, 0.8);
  await swipe(end, { ...end, y: end.y - 200 });
  expect(tops()).toEqual([rail - 200, wall - 541]);
  await mouse('mouseMoved', onScreen(380 / 1920, 0.5));
  await mouse('mouseMoved', onScreen(380 / 1920, 0.99));
  b.clock.advance(EDGE_WAIT_MS);
  await atRest();
  await mouse('mouseMoved', onScreen(0.5, 0.2));
  expect(tops()).toEqual([rail - 281, wall - 541]);
});
