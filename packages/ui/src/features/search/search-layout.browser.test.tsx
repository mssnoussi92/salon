// Search in a real Chromium with the real stylesheets (US-37; 05 §4.10, §3.1, §3.5): on the sizes of the
// Fold and of a phone, in French, whose words are the longest: five tabs and four filters whole, the
// field where the keyboard doesn't cover it, the results clear of the table; and that what comes late
// moves nothing under a finger. What the screen does is search.test.tsx's. Placeholders only.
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

async function start(width: number, height: number): Promise<SearchHarness> {
  await page.viewport(width, height);
  const s = await startSearch({ i18n: fr, laidOut: true });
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
