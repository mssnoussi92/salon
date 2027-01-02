// What the TV says of titles that the home server still sorts (UI-22; 05 §4.7.1), in a real Chromium with the
// real stylesheets, at the two sizes of a TV's page: on the wall's one line its short form is whole beside
// the longest name and number, and in the grid's place the whole sentence is. happy-dom lays nothing out: what
// is written is origins.test.tsx's. Placeholders only: every title is made up.
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { filmsOf, MONDAY, together } from './grouped.test-support.ts';
import { fakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import { plain, settle, startBrowse, stopBrowses, type Browse } from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
});

const SIZES = [
  [960, 540],
  [1920, 1080],
] as const;
const WORDS = {
  en: {
    name: 'Language not said · Year not known',
    facts: '1,240 films and more · still sorting',
    nothing:
      'Your home server is still sorting. These films will find their place in the coming days.',
  },
  fr: {
    name: 'Langue non indiquée · Année inconnue',
    facts: '1\u202f240 films et plus · tri en cours',
    nothing:
      'Le serveur de la maison trie encore. Ces films trouveront leur place dans les prochains jours.',
  },
} as const;
const LOCALES = { en: 'en-GB', fr: 'fr-FR' } as const;
const EACH = SIZES.flatMap(([width, height]) =>
  (['en', 'fr'] as const).map((locale) => ({ width, height, locale })),
);

/** Movies open on the titles whose language and year nobody knows yet: `count` of them. */
async function unsorted(
  { width, height, locale }: (typeof EACH)[number],
  count: number,
): Promise<Browse> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'tv');
  const fake = fakeOrigins({ start: 'undated', facts: { isSorting: true } });
  fake.isWhole = false;
  const cards = filmsOf(MONDAY, count).map((item) => cardFor(item));
  for (const place of ['ar', 'unsaid'] as const) {
    fake.salon.setTitles(fake.id(place, 'undated'), titlesOf(cards));
  }
  const b = await startBrowse({
    uiMode: 'tv',
    locale: LOCALES[locale],
    accounts: together(),
    salon: fake.salon,
  });
  const { rail } = fake;
  const entry = { ...rail().open, id: fake.id('unsaid', 'undated'), place: 'unsaid' } as const;
  fake.set({
    place: 'unsaid',
    entries: [entry],
    open: { ...entry, opens: { ...entry.opens, category: { ...entry.opens.category } } },
  });
  await settle();
  return b;
}

it.each(EACH)('$width, $locale: on the wall, whole beside the name and the number', async (o) => {
  const b = await unsorted(o, 1240);
  await atRest();
  if (b.focused() !== 'rail') {
    b.press('left');
    b.press('left', 'up');
  }
  await atRest();
  expect(b.focused()).toBe('rail');
  const words = b.host.querySelector("[data-stage='words']");
  const [line, facts] = [...(words?.children ?? [])];
  const name = line?.firstElementChild;
  if (!words || !name || !facts) throw new Error('no name and no facts on the wall');
  await vi.waitFor(() => expect(plain(facts.textContent)).toBe(WORDS[o.locale].facts));
  expect(plain(name.textContent)).toBe(WORDS[o.locale].name);
  for (const each of [name, facts]) {
    expect(each.scrollWidth, each.textContent ?? '').toBeLessThanOrEqual(each.clientWidth);
    expect(each.getBoundingClientRect().right).toBeLessThanOrEqual(o.width);
  }
});

it.each(EACH)('$width, $locale: nothing there yet, the whole sentence', async (o) => {
  const b = await unsorted(o, 0);
  await atRest();
  const sentence = [...b.host.querySelectorAll('main p')].find(
    (each) => plain(each.textContent) === WORDS[o.locale].nothing,
  );
  if (sentence === undefined) throw new Error('no sentence in the grid’s place');
  const { left, right, bottom } = sentence.getBoundingClientRect();
  expect(sentence.scrollWidth).toBeLessThanOrEqual(sentence.clientWidth);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(o.width);
  expect(bottom).toBeLessThanOrEqual(o.height);
});
