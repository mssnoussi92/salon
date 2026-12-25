// Search in a real Chromium with the real stylesheets (US-37; 05 §4.10, §3.1, §3.5): on the sizes of the
// Fold and of a phone, in French, whose words are the longest: five tabs and four filters whole, the
// field where the keyboard doesn't cover it, the results clear of the table; and that what comes late
// moves nothing under a finger. What the screen does is search.test.tsx's. Placeholders only.
import type { SearchCard } from '@salon/core/app';
import type { CatalogueKind } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { sync } from '../../shell/touch/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { cards, found, startSearch, stopSearch, type SearchHarness } from './test-support.tsx';

let fr: I18n;
beforeAll(async () => {
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  const still = document.createElement('style');
  still.textContent =
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  await latinFontLoaded();
});
afterEach(stopSearch);

const frames = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};

const SOME = {
  live: cards('live', 9),
  movie: cards('movie', 9),
  series: cards('series', 9),
};

async function start(
  width: number,
  height: number,
  mode: UiMode = 'touch',
): Promise<SearchHarness> {
  await page.viewport(width, height);
  const s = await startSearch({ i18n: fr, laidOut: true, mode });
  s.write('example');
  s.search.answer(found('example', SOME));
  await document.fonts.ready;
  await frames();
  return s;
}

const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
const table = (s: SearchHarness): DOMRect => box(s.item('table/table'));
/** Side by side, in order, none over another, all inside the window. */
function expectInLine(boxes: readonly DOMRect[], width: number): void {
  boxes.forEach((each, i) => {
    expect(each.left).toBeGreaterThanOrEqual(boxes[i - 1]?.right ?? 0);
    expect(Math.abs(each.top - (boxes[0]?.top ?? 0))).toBeLessThan(1);
  });
  expect(boxes[boxes.length - 1]?.right ?? 0).toBeLessThanOrEqual(width);
}
/** The box of an element's words, which can be wider than it. */
function words(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

describe.each([
  [344, 882],
  [412, 915],
  [884, 1104],
  [882, 344],
])('%i × %i', (width, height) => {
  it('the tabs and the filter are whole; the field is over the results, which end clear of the table', async () => {
    const s = await start(width, height);
    const isSide = width > height;
    const tabs = s.tabs();
    expect(tabs).toHaveLength(5);
    // A phone held sideways has the table at its start, its tabs one under another.
    const [startOfPage, endOfPage] = isSide ? [table(s).right, height] : [0, table(s).top];
    expectInLine(isSide ? [] : tabs.map(words), width);
    const parts = ['all', 'live', 'movie', 'series'].map((id) => s.item(`/part.${id}`));
    expectInLine(parts.map(box), width);
    expect(box(parts[0]).left).toBeGreaterThanOrEqual(startOfPage);
    for (const part of parts) expect(box(part).height).toBeGreaterThanOrEqual(48);

    // Never under 16 px: Safari zooms the page into a smaller field.
    const input = s.input();
    expect(parseFloat(getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(16);
    const cancel = box(s.button('Annuler'));
    expect(cancel.left).toBeGreaterThanOrEqual(box(s.item('/field')).right);
    expect(cancel.right).toBeLessThanOrEqual(width);
    const results = s.item('/results')?.parentElement;
    if (results === null || results === undefined) throw new Error('no results');
    expect(box(input).bottom).toBeLessThanOrEqual(box(results).top);

    results.scrollTop = results.scrollHeight;
    await frames();
    const last = box(s.item('/group.series'));
    expect(last.height).toBeGreaterThan(100);
    expect(last.bottom).toBeLessThanOrEqual(endOfPage);
    // Nothing makes the page itself scroll sideways.
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });

  it('nothing moves under a finger: not for a line, nor for a kind that comes late', async () => {
    const s = await start(width, height);
    s.search.answer(found('example', { movie: SOME.movie, series: SOME.series }));
    await frames();
    const film = () => box(s.item('/row.movie'));
    const before = film();
    const results = s.item('/results')?.parentElement;
    sync(() => results?.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    sync(() => {
      s.search.line.set({ say: 'limited' });
    });
    s.search.answer(found('example', SOME));
    await frames();
    expect(film()).toEqual(before);
    expect(s.titles().map((title) => title.split(' · ')[0])).toEqual([
      'Films',
      'Séries',
      'Chaînes',
    ]);
    // Another text lets go: channels first again, and the line has its place.
    s.write('examples');
    s.search.answer(found('examples', SOME));
    await frames();
    expect(s.titles()[0]).toMatch(/^Chaînes/);
    expect(s.words()).toContain('La recherche est limitée en ce moment.');
  });
});

/** The scroller of a kind's rail, or of its whole list. */
function scroller(s: SearchHarness, kind: CatalogueKind): HTMLElement {
  const list = s.item(`/row.${kind}`)?.parentElement;
  if (list === null || list === undefined) throw new Error(`no ${kind}`);
  return list;
}
const isAtStart = (list: HTMLElement): void => {
  expect([list.scrollLeft, list.scrollTop]).toEqual([0, 0]);
};
/** The card is drawn at the start of the list that has it. */
function expectFirst(list: HTMLElement, name: string): void {
  const tile = [...list.querySelectorAll('li')].find((each) => each.textContent?.includes(name));
  const { left, top } = box(tile);
  const inside = box(list);
  expect(left).toBeGreaterThanOrEqual(inside.left);
  expect(left).toBeLessThan(inside.left + 40);
  expect(top).toBeGreaterThanOrEqual(inside.top);
  expect(top).toBeLessThan(inside.top + 40);
}

/** `count` better ones, then those that were there. */
const before = (
  kind: CatalogueKind,
  count: number,
  was: readonly SearchCard[],
  from = 101,
): readonly SearchCard[] => [...cards(kind, count, from), ...was];

// The lists of ui/virtual keep the card that is first on screen where it is when others come before it.
// That is for a person among the results; with nobody there it takes the best ones off the start.
describe.each([
  [412, 915, 'touch'],
  [884, 1104, 'touch'],
  [882, 344, 'touch'],
  [1366, 768, 'desktop'],
] as const)(
  '%i × %i (%s): with nobody among them, the results start at their first',
  (width, height, mode) => {
    const KINDS = ['live', 'movie', 'series'] as const;
    const of = (make: (kind: CatalogueKind) => readonly SearchCard[]) => ({
      live: make('live'),
      movie: make('movie'),
      series: make('series'),
    });

    it('in the rails: another text, whose first was the only one, and an account that answers late', async () => {
      const s = await start(width, height, mode);
      const one = of((kind) => cards(kind, 1));
      s.write('example film');
      s.search.answer(found('example film', one));
      await frames();
      s.write('example');
      const more = of((kind) => before(kind, 12, one[kind]));
      s.search.answer(found('example', more, { busy: true }));
      await frames();
      for (const kind of KINDS) isAtStart(scroller(s, kind));
      expectFirst(scroller(s, 'movie'), 'Film 101');

      s.search.answer(
        found(
          'example',
          of((kind) => before(kind, 37, more[kind], 201)),
        ),
      );
      await frames();
      for (const kind of KINDS) isAtStart(scroller(s, kind));
      expectFirst(scroller(s, 'movie'), 'Film 201');
    });

    it.each(['live', 'movie'] as const)('in a filter’s whole list: %s', async (kind) => {
      const s = await start(width, height, mode);
      s.tap(s.item(`/part.${kind}`));
      const one = cards(kind, 1);
      s.write('example film');
      s.search.answer(found('example film', { [kind]: one }));
      await frames();
      s.write('example');
      const more = before(kind, 24, one);
      s.search.answer(found('example', { [kind]: more }, { busy: true }));
      await frames();
      isAtStart(scroller(s, kind));

      s.search.answer(found('example', { [kind]: before(kind, 25, more, 201) }));
      await frames();
      isAtStart(scroller(s, kind));
      expectFirst(scroller(s, kind), `${kind === 'live' ? 'Channel' : 'Film'} 201`);
    });
  },
);

// A rail of six is there whole on a phone held sideways.
it.each([
  [412, 915, 'touch'],
  [884, 1104, 'touch'],
  [1366, 768, 'desktop'],
] as const)(
  '%i × %i (%s): under a finger the rail stays where it is; then nobody is there, and it starts at its first',
  async (width, height, mode) => {
    const s = await start(width, height, mode);
    s.write('example');
    const films = cards('movie', 30);
    s.search.answer(found('example', { movie: films }, { busy: true }));
    await frames();
    const rail = () => scroller(s, 'movie');
    sync(() => rail().dispatchEvent(new Event('pointerdown', { bubbles: true })));
    // The end of a rail of six on touch, far into one of thirty on the laptop.
    rail().scrollTo({ left: rail().scrollWidth, behavior: 'instant' });
    await frames();
    const left = rail().scrollLeft;
    expect(left).toBeGreaterThan(0);
    const known = [...films, ...cards('movie', 9, 201)];
    s.search.answer(found('example', { movie: known }, { busy: true }));
    await frames();
    expect(rail().scrollLeft).toBe(left);

    sync(() => {
      s.input().blur();
      s.input().focus();
    });
    await frames();
    expect(rail().scrollLeft).toBe(left);
    s.search.answer(found('example', { movie: before('movie', 11, known, 301) }));
    await frames();
    isAtStart(rail());
    expectFirst(rail(), 'Film 301');
  },
);

it.each([
  [744, 1104],
  [768, 1024],
])(
  '%i × %i: the five tabs’ words are whole under half of a tablet, each on one line',
  async (...size) => {
    const s = await start(...size);
    const tabs = s.tabs();
    expect(tabs).toHaveLength(5);
    const all = tabs.map((tab) => words(tab.querySelector('span:last-of-type') ?? tab));
    expectInLine(all, size[0] / 2);
    for (const { width, height } of all) {
      expect(width).toBeGreaterThan(20);
      expect(height).toBeLessThan(20);
    }
  },
);

it('412 × 915: Back near the foot of the page finds its place, though the slot comes after it', async () => {
  const s = await start(412, 915);
  const results = (): HTMLElement => {
    const element = s.item('/results')?.parentElement;
    if (element === null || element === undefined) throw new Error('no results');
    return element;
  };
  sync(() => results().dispatchEvent(new Event('pointerdown', { bubbles: true })));
  results().scrollTop = results().scrollHeight;
  await frames();
  const { scrollTop } = results();
  expect(scrollTop).toBeGreaterThan(100);
  const { navigation } = s.shell.context;
  sync(() => void navigation.navigate('/series/1'));
  await frames();
  expect(s.path()).toBe('/series/1');
  s.press('back');
  await frames();
  expect(s.path()).toBe('/search');
  expect(results().scrollTop).toBe(scrollTop);
});
