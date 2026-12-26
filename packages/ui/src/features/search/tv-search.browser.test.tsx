// Search on the TV in a real Chromium with the real stylesheets (UI-10; UX-13; 05 §3.2, §4.10), on the
// 1920 × 1080 canvas and on the household's TV, whose page has half as many px, in French: the field and
// the first row above the middle of the screen, which a keyboard can cover from there down; the three rows
// inside the safe area; the longest line beside the field; no card moved by what comes late. What the keys
// do is tv-search.test.tsx's. Placeholders only.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout tv-search` writes them into the git-ignored out/ui-10/.
import type { ScopeLine } from '@salon/core/app';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { sync } from '../../shell/touch/test-support.tsx';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import {
  card,
  cards,
  found,
  startSearch,
  stopSearch,
  type SearchHarness,
} from './test-support.tsx';

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

let fr: I18n;
beforeAll(async () => {
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
  addGlobalStyles();
  const more = document.createElement('style');
  more.textContent =
    appFontCss() +
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(more);
  await latinFontLoaded();
});
afterEach(stopSearch);

/** "The film of the example, and its long title that never ends in the night". */
const ARABIC = 'فيلم المثال وعنوانه الطويل الذي لا ينتهي أبدا في الليل';
const LONG =
  'An example film with a long title that goes on and on, and then on again to the very end';
const SOME = {
  live: cards('live', 12),
  movie: [
    card('movie', '1', { title: LONG, year: 2001 }),
    card('movie', '2', { title: ARABIC, year: 1998 }),
    ...cards('movie', 12, 3),
  ],
  series: cards('series', 3),
};

const frames = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
};
/** A box on the 1920 × 1080 canvas of docs/05, whatever the page measures. */
const box = (element: Element | null | undefined) => {
  if (element === null || element === undefined) throw new Error('not there');
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const k = 1920 / innerWidth;
  return { left: left * k, top: top * k, right: right * k, bottom: bottom * k };
};
const row = (s: SearchHarness, kind: string): HTMLElement[] =>
  [
    ...(s
      .item(`/row.${kind}`)
      ?.querySelectorAll<HTMLElement>('li:not([hidden]) > button[data-part="card"]') ?? []),
  ].sort((a, b) => box(a).left - box(b).left);
const picture = async (name: string): Promise<void> => {
  if (shots) await page.screenshot({ path: `../../../../../out/ui-10/tv-${name}.png` });
};

describe.each([
  [1920, 1080],
  [960, 540],
])('at %i × %i', (width, height) => {
  async function start(): Promise<SearchHarness> {
    await page.viewport(width, height);
    const s = await startSearch({ i18n: fr, laidOut: true, mode: 'tv' });
    await document.fonts.ready;
    await frames();
    return s;
  }

  it('the field and the first row end above the middle, whichever kind comes first', async () => {
    const s = await start();
    await picture(`empty-${String(width)}`);
    s.press('ok');
    s.write('example');
    for (const some of [SOME, { movie: SOME.movie }, { series: SOME.series }]) {
      s.search.answer(found('example', some));
      await frames();
      const field = box(s.item('/field'));
      expect(field.left).toBeCloseTo(96, 0);
      expect(field.top).toBeGreaterThanOrEqual(120);
      expect(field.bottom).toBeLessThanOrEqual(262);
      const [kind = ''] = Object.keys(some);
      const [first, second] = row(s, kind).map(box);
      expect(first?.left).toBeCloseTo(330, 0);
      expect(first?.top).toBeGreaterThanOrEqual(290);
      expect(first?.bottom).toBeLessThanOrEqual(540);
      expect((second?.left ?? 0) - (first?.right ?? 0)).toBeCloseTo(30, 0);
    }
    await picture(`films-${String(width)}`);
  });

  it('the three rows are whole in the safe area, their names clear of the cards', async () => {
    const s = await start();
    s.press('ok');
    s.write('example');
    s.search.answer(found('example', SOME));
    s.press('ok');
    await frames();
    await picture(`rows-${String(width)}`);
    for (const kind of ['live', 'movie', 'series']) {
      expect(box(row(s, kind)[0]).bottom).toBeLessThanOrEqual(1026);
      const range = document.createRange();
      const name = s.element.querySelector(`h2[id$="title-${kind}"]`);
      if (name === null) throw new Error('no name');
      range.selectNodeContents(name.firstChild ?? name);
      const k = 1920 / innerWidth;
      expect(range.getBoundingClientRect().right * k).toBeLessThanOrEqual(300);
    }
    // A long title is whole beside the field, over the table's edge, in both writing directions.
    s.press('down');
    await frames();
    await picture(`long-${String(width)}`);
    s.press('right');
    await frames();
    await picture(`arabic-${String(width)}`);
    s.press('right');
    await frames();
    await picture(`slid-${String(width)}`);
    // Slid by two: the card under the remote is where the first was.
    expect(box(document.activeElement).left).toBeCloseTo(330, 0);
    expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(height);
  });

  it('the longest line is whole beside the field, clear of the table', async () => {
    const s = await start();
    const line: ScopeLine = { say: 'late', step: 'categories' };
    sync(() => s.search.line.set(line));
    await frames();
    const said = [...s.element.querySelectorAll('p[role="status"]')].find((each) =>
      each.textContent.includes('catégories'),
    );
    const at = box(said);
    expect(at.top).toBeGreaterThanOrEqual(112);
    expect(at.bottom).toBeLessThanOrEqual(270);
    expect(at.left).toBeGreaterThanOrEqual(box(s.item('/field')).right);
    expect(at.right).toBeLessThanOrEqual(1824);
    await picture(`line-${String(width)}`);
  });

  it('nothing on screen moves for what comes late, once the remote is on a result', async () => {
    const s = await start();
    s.press('ok');
    s.write('example');
    s.search.answer(found('example', { movie: SOME.movie.slice(0, 6) }, { busy: true }));
    s.press('ok');
    s.press('right');
    await frames();
    const before = row(s, 'movie').map(box);
    s.search.answer(found('example', SOME));
    await frames();
    expect(row(s, 'movie').slice(0, before.length).map(box)).toEqual(before);
    expect(box(row(s, 'live')[0]).top).toBeGreaterThan(before[0]?.bottom ?? 0);
  });

  it('the top line has room for the magnifier, in French', async () => {
    const s = await start();
    const tabs = [...s.element.querySelectorAll('[data-focus-id^="header/tab."]')].map(box);
    expect(tabs).toHaveLength(6);
    tabs.slice(1).forEach((tab, i) => expect(tab.left).toBeGreaterThan(tabs[i]?.right ?? 0));
    expect(box(s.accounts()).left).toBeGreaterThan(tabs[5]?.right ?? 0);
    expect(box(s.accounts()).right).toBeLessThanOrEqual(1824);
  });
});
