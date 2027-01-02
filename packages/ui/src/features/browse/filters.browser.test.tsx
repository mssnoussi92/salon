// The filters of films and series on the TV (UI-22 b; 05 §4.7.1), in a real Chromium with the real
// stylesheets, at the two sizes of a TV's page and in both languages: no row of the rail changes its height
// while one says what is on, and nothing that the rail, the sheet and the wall say of them is cut. happy-dom
// lays nothing out: what is written, and every key, is origins.test.tsx's. Placeholders only: every title is
// made up.
import type { OriginFilters } from '@salon/core/app';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { filmsOf, MONDAY, together } from './grouped.test-support.ts';
import { fakeOrigins, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import { plain, settle, startBrowse, stopBrowses, type Browse } from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
});

const LOCALES = { en: 'en-GB', fr: 'fr-FR' } as const;
const EACH = (
  [
    [960, 540],
    [1920, 1080],
  ] as const
).flatMap(([width, height]) =>
  (['en', 'fr'] as const).map((locale) => ({ width, height, locale })),
);
type Each = (typeof EACH)[number];

/** All three, and the longest genre. */
const ALL: OriginFilters = { genres: ['science-fiction'], ratingMin: 7, availableIn: 'fr' };
const NONE: OriginFilters = { genres: [], ratingMin: null, availableIn: null };

async function opened(
  { width, height, locale }: Each,
  start: string,
  filters: OriginFilters,
  count = 1240,
): Promise<{ readonly b: Browse; readonly fake: FakeOrigins }> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'tv');
  const fake = fakeOrigins({ start, facts: { filters, availableIn: ['ar', 'fr'] } });
  const cards = titlesOf(filmsOf(MONDAY, count).map((item) => cardFor(item)));
  for (const by of ['', ' science-fiction 7 fr', ' fr']) {
    fake.salon.setTitles(fake.id('ar', start) + by, cards);
  }
  const b = await startBrowse({
    uiMode: 'tv',
    locale: LOCALES[locale],
    accounts: together(),
    salon: fake.salon,
  });
  await atRest();
  if (b.focused() !== 'rail') await press(b, 'left');
  expect(b.focused()).toBe('rail');
  return { b, fake };
}

async function press(b: Browse, ...keys: readonly ('up' | 'left' | 'ok')[]): Promise<void> {
  for (const key of keys) {
    b.press(key);
    b.press(key, 'up');
    await settle();
  }
  await atRest();
}

const rows = (b: Browse): HTMLElement[] => [
  ...b.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]'),
];
const heightOf = (row: Element): number => row.getBoundingClientRect().height;

/** Each run of words in it is whole, and inside its box. */
function expectWhole(box: Element): void {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  for (const each of box.querySelectorAll<HTMLElement>('*')) {
    const isWords = [...each.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && plain(node.textContent) !== '',
    );
    if (!isWords) continue;
    const said = plain(each.textContent);
    const at = each.getBoundingClientRect();
    expect(each.scrollWidth, said).toBeLessThanOrEqual(Math.ceil(at.width));
    expect(at.left, said).toBeGreaterThanOrEqual(left - 0.5);
    expect(at.right, said).toBeLessThanOrEqual(right + 0.5);
    expect(at.top, said).toBeGreaterThanOrEqual(top - 0.5);
    expect(at.bottom, said).toBeLessThanOrEqual(bottom + 0.5);
  }
}

it.each(EACH)('$width, $locale: a row that says a filter is as high as without', async (o) => {
  for (const start of ['2026', 'all']) {
    const { b: without } = await opened(o, start, NONE);
    const heights = rows(without).slice(0, 7).map(heightOf);
    stopBrowses();
    const { b } = await opened(o, start, ALL);
    const now = rows(b).slice(0, 7);
    expect(now.map(heightOf)).toEqual(heights);
    const open = now.find((row) => row.getAttribute('aria-current') === 'true');
    const [, filters] = now;
    if (open === undefined || filters === undefined) throw new Error('no open row');
    expect(plain(filters.textContent)).toBe(
      o.locale === 'en' ? 'Science fiction +2' : 'Science-fiction +2',
    );
    expect(plain(open.textContent)).toContain(plain(filters.textContent));
    expectWhole(filters);
    expectWhole(open);
    stopBrowses();
  }
});

it.each(EACH)('$width, $locale: “available in” alone is whole on both rows', async (o) => {
  const { b } = await opened(o, '2026', { ...NONE, availableIn: 'fr' });
  const now = rows(b);
  const open = now.find((row) => row.getAttribute('aria-current') === 'true');
  const [, filters] = now;
  if (open === undefined || filters === undefined) throw new Error('no open row');
  expectWhole(filters);
  expectWhole(open);
});

it.each(EACH)('$width, $locale: the wall says them all, inside the screen', async (o) => {
  const { b } = await opened(o, '2026', ALL);
  const words = b.host.querySelector("[data-stage='words']");
  if (words === null) throw new Error('no words on the wall');
  expect(plain(words.textContent)).toContain(
    o.locale === 'en'
      ? 'Science fiction, 7 and more, available in French · 1,240 films'
      : 'Science-fiction, 7 et plus, disponible en français · 1\u202f240 films',
  );
  expectWhole(words);
  expect(words.getBoundingClientRect().right).toBeLessThanOrEqual(o.width);
});

it.each(EACH)(
  '$width, $locale: the sheet’s rows are whole, and “Clear the filters” in sight',
  async (o) => {
    const { b } = await opened(o, '2026', ALL);
    await press(b, 'up', 'up', 'up', 'up', 'ok');
    const sheet = document.querySelector('[role="dialog"]');
    if (sheet === null) throw new Error('no sheet');
    await expect.poll(() => sheet.querySelectorAll('button').length).toBe(12);
    await atRest();
    for (const row of sheet.querySelectorAll('button')) expectWhole(row);
    expect(plain(sheet.querySelector('.is-focused')?.textContent)).toMatch(/^Science.fiction$/);
    const box = sheet.getBoundingClientRect();
    expect([box.right, box.bottom <= o.height]).toEqual([o.width, true]);
  },
);

it.each(EACH)(
  '$width, $locale: nothing with them: the sentence and its key are whole',
  async (o) => {
    const { b } = await opened(o, '2026', ALL, 0);
    const main = b.host.querySelector('main');
    const key = b.button(o.locale === 'en' ? 'Clear the filters' : 'Effacer les filtres');
    const sentence = [...(main?.querySelectorAll('p') ?? [])].find((each) =>
      /^(Nothing in Arabic|Rien dans Arabe) · 2026 /.test(plain(each.textContent)),
    );
    if (sentence === undefined) throw new Error('no sentence in the grid’s place');
    for (const each of [sentence, key]) {
      const { left, right, bottom } = each.getBoundingClientRect();
      expect(each.scrollWidth).toBeLessThanOrEqual(each.clientWidth);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(o.width);
      expect(bottom).toBeLessThanOrEqual(o.height);
    }
  },
);
