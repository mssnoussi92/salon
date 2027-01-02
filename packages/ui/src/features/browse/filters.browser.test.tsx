// The filters of films and series on the TV (UI-22 b; 05 §4.7.1), in a real Chromium with the real
// stylesheets, at the two sizes of a TV's page and in both languages: no row of the rail changes its height
// while one says what is on, and nothing that the rail, the sheet and the wall say of them is cut. happy-dom
// lays nothing out: what is written, and every key, is origins.test.tsx's. Placeholders only: every title is
// made up.
import { ORIGIN_GENRES, type OriginFilters } from '@salon/core/app';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import { filmsOf, MONDAY, together } from './grouped.test-support.ts';
import { fakeOrigins, PLACES, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import { plain, settle, startBrowse, stopBrowses, type Browse } from './test-support.tsx';

// In the app's own font: what fits is so many letters of it, and each machine falls back on another one.
beforeAll(async () => {
  addGlobalStyles();
  const font = document.createElement('style');
  font.textContent = appFontCss();
  document.head.append(font);
  await latinFontLoaded();
});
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

/** All three, and the longest genre of the rail. */
const ALL: OriginFilters = { genres: ['science-fiction'], ratingMin: 7, availableIn: 'fr' };
const TWO: OriginFilters = { ...ALL, genres: ['comedy'], availableIn: null };
/** The longest genre that the wall says with a rating. */
const LONGEST: OriginFilters = { ...TWO, genres: ['documentary'] };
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
  for (const by of ['', ' science-fiction 7 fr', ' fr', ' comedy 7', ' documentary 7']) {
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

const isOnlyLanguage = ({ genres, ratingMin }: OriginFilters): boolean =>
  genres.length === 0 && ratingMin === null;

const openRow = (b: Browse): HTMLElement => {
  const open = rows(b).find((row) => row.getAttribute('aria-current') === 'true');
  if (open === undefined) throw new Error('no open row');
  return open;
};
const filtersRow = (b: Browse): HTMLElement => {
  const [, row] = rows(b);
  if (row === undefined) throw new Error('no row of the filters');
  return row;
};

it.each(EACH)('$width, $locale: a row that says a filter is as high as without', async (o) => {
  const words = o.locale === 'en' ? 'Science fiction +2' : 'Science-fiction +2';
  for (const start of ['2026', 'all']) {
    const { b: without } = await opened(o, start, NONE);
    const heights = rows(without).slice(0, 7).map(heightOf);
    stopBrowses();
    const { b } = await opened(o, start, ALL);
    expect(rows(b).slice(0, 7).map(heightOf)).toEqual(heights);
    expect(plain(filtersRow(b).textContent)).toBe(words);
    expectWhole(filtersRow(b));
    // Beside the language's name there is no room for the longest: how many, then.
    const open = start === '2026' ? words : o.locale === 'en' ? ' · 3 filters' : ' · 3 filtres';
    expect(plain(openRow(b).textContent)).toContain(open);
    expectWhole(openRow(b));
    stopBrowses();
  }
});

it.each(EACH)('$width, $locale: beside the name of a language, whole', async (o) => {
  const { b } = await opened(o, 'all', TWO);
  expect(plain(openRow(b).textContent)).toMatch(/^Arab(ic|e) · Com(edy|édie) \+1/);
  expectWhole(openRow(b));
});

// The narrower page alone: the same words at the same scale.
it.each(EACH.slice(0, 2))(
  '$width, $locale: beside any place, a filter’s name is whole or a number is said',
  async (o) => {
    const { b, fake } = await opened(o, 'all', NONE);
    const filters: readonly OriginFilters[] = [
      ...ORIGIN_GENRES.flatMap((genre) => [
        { ...NONE, genres: [genre] },
        { ...ALL, genres: [genre] },
      ]),
      { ...NONE, ratingMin: 8 },
      { ...NONE, availableIn: 'fr' },
      { ...NONE, ratingMin: 7, availableIn: 'ar' },
    ];
    const cut = new Set<string>();
    for (const each of filters) {
      fake.choose(each);
      for (const place of PLACES) {
        fake.enter(place);
        await settle();
        const [name, beside] = openRow(b).querySelectorAll('span > span > span');
        // "Available in" doesn't rule these two.
        const isRuled = !isOnlyLanguage(each) || !['sub', 'dub-ar'].includes(place);
        expect(beside !== undefined).toBe(isRuled);
        if (!isRuled) continue;
        if (name === undefined || beside === undefined) throw new Error('nothing beside it');
        const row = openRow(b).getBoundingClientRect();
        expect(beside.getBoundingClientRect().right).toBeLessThanOrEqual(row.right);
        expect(beside.scrollWidth).toBeLessThanOrEqual(
          Math.ceil(beside.getBoundingClientRect().width),
        );
        if (name.scrollWidth > name.clientWidth) cut.add(plain(name.textContent));
      }
    }
    // A place gives way, never a filter: the wall says it whole.
    expect([...cut].sort()).toEqual(
      o.locale === 'en'
        ? ['Dubbed into Arabic', 'Language not said', 'Other languages', 'Syria, Lebanon']
        : ['Autres langues', 'Doublés en arabe', 'Langue non indiquée', 'Toutes les langues'],
    );
  },
);

it.each(EACH)('$width, $locale: “available in” alone is whole on both rows', async (o) => {
  const { b } = await opened(o, '2026', { ...NONE, availableIn: 'fr' });
  expectWhole(filtersRow(b));
  expectWhole(openRow(b));
});

it.each(
  EACH.flatMap((o) => [
    { ...o, filters: ALL, en: 'Science fiction +2', fr: 'Science-fiction +2', isWhole: true },
    {
      ...o,
      filters: LONGEST,
      en: 'Documentaries, rated 7+',
      fr: 'Documentaires, note 7+',
      isWhole: true,
    },
    // As many letters as the wall takes, and not one more.
    { ...o, filters: TWO, en: 'Comedy, rated 7+', fr: 'Comédie, note 7+', isWhole: false },
  ]),
)('$width, $locale: on the wall “$en”, and the number whole', async (o) => {
  const { b, fake } = await opened(o, '2026', o.filters);
  fake.isWhole = o.isWhole;
  // What it says follows the rail.
  fake.set({});
  await settle();
  // The title takes what the rest leaves it, a picture later.
  await atRest();
  const words = b.host.querySelector("[data-stage='words']");
  if (words === null) throw new Error('no words on the wall');
  const films = o.locale === 'en' ? '1,240 films' : '1\u202f240 films';
  const more = o.locale === 'en' ? ' and more' : ' et plus';
  expect(plain(words.textContent)).toBe(
    `${o.locale === 'en' ? `Arabic · 2026${o.en}` : `Arabe · 2026${o.fr}`} · ${films}${o.isWhole ? '' : more}`,
  );
  expectWhole(words);
  expect(words.getBoundingClientRect().right).toBeLessThanOrEqual(o.width);
});

it.each(EACH)('$width, $locale: the sheet’s rows are whole, on the genre in use', async (o) => {
  const { b } = await opened(o, '2026', ALL);
  await press(b, 'up', 'up', 'up', 'up', 'ok');
  const sheet = document.querySelector('[role="dialog"]');
  if (sheet === null) throw new Error('no sheet');
  await expect.poll(() => sheet.querySelectorAll('button').length).toBe(12);
  await atRest();
  for (const row of sheet.querySelectorAll('button')) {
    expectWhole(row);
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(o.width);
  }
  const now = sheet.querySelector('.is-focused');
  expect(plain(now?.textContent)).toMatch(/^Science.fiction$/);
  const { top, bottom } = now?.getBoundingClientRect() ?? { top: -1, bottom: -1 };
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeLessThanOrEqual(o.height);
});

it.each(EACH)('$width, $locale: nothing with them: the sentence and its key, whole', async (o) => {
  const { b } = await opened(o, '2026', ALL, 0);
  const key = b.button(o.locale === 'en' ? 'Clear the filters' : 'Effacer les filtres');
  const sentence = [...b.host.querySelectorAll('main p')].find((each) =>
    /^(Nothing in Arabic|Rien dans Arabe) · 2026 /.test(plain(each.textContent)),
  );
  if (sentence === undefined) throw new Error('no sentence in the grid’s place');
  expect(sentence.scrollWidth).toBeLessThanOrEqual(sentence.clientWidth);
  expectWhole(key);
  for (const each of [sentence, key]) {
    const { left, right, bottom } = each.getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(o.width);
    expect(bottom).toBeLessThanOrEqual(o.height);
  }
});
