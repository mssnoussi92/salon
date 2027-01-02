// The filters of films and series on the TV (UI-22 b; 05 §4.7.1), in a real Chromium with the real
// stylesheets, at the two sizes of a TV's page and in both languages: no row of the rail changes its height
// while one says what is on, and nothing that the rail, the sheet and the wall say of them is cut. happy-dom
// lays nothing out: what is written, and every key, is origins.test.tsx's. Placeholders only: every title is
// made up.
import { ORIGIN_GENRES, type OriginFilters } from '@salon/core/app';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import { filmsOf, MONDAY, together } from './grouped.test-support.ts';
import { addStylesAndFont, expectWhole } from './layout.test-support.ts';
import { fakeOrigins, PLACES, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import { plain, settle, startBrowse, stopBrowses, type Browse } from './test-support.tsx';

beforeAll(addStylesAndFont);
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

const BESIDE: readonly OriginFilters[] = [
  ...ORIGIN_GENRES.map((genre) => ({ ...NONE, genres: [genre] })),
  ...ORIGIN_GENRES.map((genre) => ({ ...ALL, genres: [genre] })),
  { ...NONE, ratingMin: 8 },
  { ...NONE, availableIn: 'fr' },
  { ...NONE, ratingMin: 7, availableIn: 'ar' },
];
/** So many in one test: each stands beside every place, and that takes its time on a busy machine. */
const AT_ONCE = 4;
/** A place gives way, never a filter: the wall says it whole. */
const GIVES_WAY = {
  en: ['Dubbed into Arabic', 'Language not said', 'Other languages', 'Syria, Lebanon'],
  fr: ['Autres langues', 'Doublés en arabe', 'Langue non indiquée', 'Toutes les langues'],
};

// The narrower page alone: the same words at the same scale. A few posters: the rail is what is looked at.
it.each(
  EACH.slice(0, 2).flatMap((o) =>
    BESIDE.filter((_, at) => at % AT_ONCE === 0).map((_, part) => ({
      ...o,
      part: part + 1,
      filters: BESIDE.slice(part * AT_ONCE, (part + 1) * AT_ONCE),
    })),
  ),
)(
  '$width, $locale: beside any place, a filter’s name is whole or a number is said ($part)',
  async ({ filters, ...o }) => {
    const { b, fake } = await opened(o, 'all', NONE, 12);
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
    expect(GIVES_WAY[o.locale]).toEqual(expect.arrayContaining([...cut]));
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

it.each(EACH)('$width, $locale: the rail’s last line, whole', async (o) => {
  const { b } = await opened(o, '2026', NONE);
  await press(b, ...new Array<'up'>(5).fill('up'));
  b.press('down');
  // To the last row, where no row is cut by the table's edge.
  for (let i = 0; i < 40; i++) b.press('down', 'repeat');
  b.press('down', 'up');
  await settle();
  await atRest();
  const last = rows(b).slice(-1)[0];
  if (last === undefined) throw new Error('no rows');
  expect(plain(last.textContent)).toBe(o.locale === 'en' ? 'From the provider' : 'Du fournisseur');
  expectWhole(last);
});
