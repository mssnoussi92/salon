// Films and series by language and by year on the phone, the Fold and the laptop (UI-22 c; 05 §4.7.1), in a
// real Chromium with the real stylesheets and the app's own font, in both languages: every title is whole
// beside its keys, no choice of a sheet moves when it is pressed, what goes on under a sheet's foot says so,
// and each key has its own 44 px under the finger. happy-dom lays nothing out: what is written, and what each
// key does, is origins-page.test.tsx's. Placeholders only: every title is made up.
import type { OriginFilters } from '@salon/core/app';
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import { filmsOf, MONDAY } from './grouped.test-support.ts';
import { addStylesAndFont, expectWhole } from './layout.test-support.ts';
import { accounts, answered, FILMS, PLACES, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import { plain, settle, startBrowse, stopBrowses, sync, type Browse } from './test-support.tsx';

beforeAll(addStylesAndFont);
afterEach(() => {
  stopBrowses();
  document.documentElement.removeAttribute('data-ui');
});

const LOCALES = { en: 'en-GB', fr: 'fr-FR' } as const;
interface Look {
  readonly width: number;
  readonly height: number;
  readonly uiMode: UiMode;
  readonly locale: 'en' | 'fr';
}
const inBoth = (uiMode: UiMode, ...sizes: readonly (readonly [number, number])[]): Look[] =>
  sizes.flatMap(([width, height]) =>
    (['en', 'fr'] as const).map((locale) => ({ width, height, uiMode, locale })),
  );
const PHONES = inBoth('touch', [344, 882], [412, 915]);
const SIDEWAYS = inBoth('touch', [882, 344], [915, 412]);
const WIDE = [...inBoth('touch', [884, 1104]), ...SIDEWAYS];
const LAPTOPS = inBoth('desktop', [1366, 768], [1920, 1080]);

const ALL: OriginFilters = { genres: ['science-fiction'], ratingMin: 7, availableIn: 'fr' };
const NONE: OriginFilters = { genres: [], ratingMin: null, availableIn: null };

async function opened(
  { width, height, uiMode, locale }: Look,
  start = '2026',
  filters: OriginFilters = NONE,
): Promise<{ readonly b: Browse; readonly fake: FakeOrigins }> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', uiMode);
  const fake = answered({ start, facts: { filters, availableIn: ['ar', 'fr'] } });
  const on = [...filters.genres, filters.ratingMin, filters.availableIn].filter(
    (each) => each !== null,
  );
  if (on.length > 0)
    fake.salon.setTitles(`${fake.id('ar', start)} ${on.join(' ')}`, titlesOf(FILMS));
  const b = await startBrowse({
    uiMode,
    locale: LOCALES[locale],
    accounts: accounts(),
    salon: fake.salon,
  });
  await atRest();
  return { b, fake };
}

const byId = (end: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-focus-id$="${end}"]`);
  if (found === null) throw new Error(`no ${end}`);
  return found;
};
const allIn = (zone: string): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(`[data-focus-id$="${zone}"] button`),
];
const box = (element: Element): DOMRect => element.getBoundingClientRect();
const choices = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[role="dialog"] [aria-pressed]'),
];
const tap = async (target: HTMLElement): Promise<void> => {
  sync(() => target.click());
  await settle();
  await atRest();
};

/** One after the other on their line, none over the next. */
function expectApart(keys: readonly Element[]): void {
  for (const [i, key] of keys.slice(1).entries()) {
    expect(box(key).left).toBeGreaterThanOrEqual(box(keys[i] as Element).right);
  }
}

/** Where a finger lands on `key`, `high` px at least: its own, and nobody else's. */
function expectTarget(key: HTMLElement, high: number): void {
  const { left, right, top, height } = box(key);
  const [x, y] = [(left + right) / 2, top + height / 2];
  const at = [
    [x, y - high / 2 + 1],
    [x, y + high / 2 - 1],
    [left + 2, y],
    [right - 2, y],
  ] as const;
  for (const [across, down] of at) {
    const hit = document.elementFromPoint(across, down)?.closest('button');
    expect(hit, `${plain(key.textContent)} at ${String(across)}, ${String(down)}`).toBe(key);
  }
}

it.each([...PHONES, ...WIDE])(
  '$width × $height, $locale: every title is whole beside its keys',
  async (o) => {
    const { b, fake } = await opened(o, 'all', o.width > 600 ? ALL : NONE);
    for (const place of PLACES) {
      fake.enter(place);
      await settle();
      await atRest();
      const title = byId('header/title');
      const words = title.firstElementChild as HTMLElement;
      const said = plain(words.textContent);
      expect(words.scrollWidth, said).toBeLessThanOrEqual(words.clientWidth);
      expect(words.scrollHeight, said).toBeLessThanOrEqual(words.clientHeight);
      const keys = [...b.host.querySelectorAll('header button')];
      expectApart(keys);
      expect(box(keys.slice(-1)[0] as Element).right).toBeLessThanOrEqual(o.width);
      expect(box(title).height).toBeGreaterThanOrEqual(48);
    }
  },
);

it.each(WIDE)('$width × $height, $locale: the filters’ key beside the title, whole', async (o) => {
  const { fake } = await opened(o);
  for (const filters of [
    NONE,
    ALL,
    { ...NONE, genres: ['documentary'] as const, ratingMin: 7 as const },
  ]) {
    fake.choose(filters);
    await settle();
    await atRest();
    expectWhole(byId('header/beside'));
  }
});

it.each(PHONES)(
  '$width, $locale: a filter that is on has 44 px under the finger, and nothing of the next one’s',
  async (o) => {
    const { b } = await opened(o, '2026', { ...ALL, genres: ['comedy'] });
    const chips = allIn('/on');
    expect(chips).toHaveLength(3);
    expectApart(chips);
    const inSight = chips.filter((each) => box(each).right <= o.width);
    expect(inSight.length).toBeGreaterThanOrEqual(2);
    for (const chip of inSight) {
      expectWhole(chip);
      expectTarget(chip, 44);
    }
    // And nothing of the title's line, nor of the posters under them.
    expect(box(chips[0] as Element).top).toBeGreaterThanOrEqual(box(byId('header/title')).bottom);
    expect(box(b.posters()[0] as Element).top).toBeGreaterThan(box(chips[0] as Element).bottom);
  },
);

it.each(PHONES)(
  '$width, $locale: the chips of the years stay between the two round keys',
  async (o) => {
    await opened(o);
    const [filters, all] = [byId('table/filters'), byId('chips.all')];
    const strip = byId('/chips');
    expect(box(strip).left).toBeGreaterThanOrEqual(box(filters).right);
    expect(box(strip).right).toBeLessThanOrEqual(box(all).left);
    for (const key of [filters, all]) expectTarget(key, 44);
    const open = allIn('/chips').find((each) => each.getAttribute('aria-current') === 'true');
    if (open === undefined) throw new Error('no open chip');
    expect(box(open).left).toBeGreaterThanOrEqual(box(strip).left);
    expect(box(open).right).toBeLessThanOrEqual(box(strip).right);
  },
);

it.each([...PHONES, ...WIDE, ...LAPTOPS])(
  '$width × $height, $locale: the filters’ choices are whole, and none moves when one is pressed',
  async (o) => {
    await opened(o);
    const isPhone = o.uiMode === 'touch' && o.width < 600;
    await tap(
      byId(isPhone ? 'table/filters' : o.uiMode === 'touch' ? 'header/beside' : '/filters'),
    );
    const sheet = document.querySelector('[role="dialog"]');
    if (sheet === null) throw new Error('no sheet');
    const before = choices().map(box);
    expect(before).toHaveLength(14);
    for (const choice of choices()) {
      expectWhole(choice);
      expect(box(choice).right).toBeLessThanOrEqual(o.width);
      expect(box(choice).height).toBeGreaterThanOrEqual(44);
    }
    const see = byId('.see');
    expect(box(see).bottom).toBeLessThanOrEqual(o.height);
    for (const at of [1, 4, 7, 8, 11]) await tap(choices()[at] as HTMLElement);
    expect(choices().filter((each) => each.getAttribute('aria-pressed') === 'true')).toHaveLength(
      5,
    );
    expect(choices().map(box)).toEqual(before);
    for (const choice of choices()) expectWhole(choice);
  },
);

it.each(SIDEWAYS)(
  '$width × $height, $locale: more under the foot is said, until the end',
  async (o) => {
    await opened(o);
    await tap(byId('header/beside'));
    const body = document.querySelector<HTMLElement>('[data-more]');
    if (body === null) throw new Error('nothing says that there is more');
    expect(getComputedStyle(body).webkitMaskImage).toContain('linear-gradient');
    const last = choices().slice(-1)[0] as HTMLElement;
    expect(box(last).bottom).toBeGreaterThan(box(body).bottom);
    body.scrollTop = body.scrollHeight;
    await atRest();
    expect(body.hasAttribute('data-more')).toBe(false);
    expect(box(last).bottom).toBeLessThanOrEqual(box(byId('.see')).top);
  },
);

it.each(PHONES)('$width, $locale: with all in sight nothing is faded', async (o) => {
  await opened(o);
  await tap(byId('table/filters'));
  expect(document.querySelector('[data-more]')).toBeNull();
});

it.each(LAPTOPS)(
  '$width × $height, $locale: with all in sight nothing is faded for the keyboard either, to the last one',
  async (o) => {
    const { b } = await opened(o);
    await tap(byId('/filters'));
    const last = choices().slice(-1)[0];
    for (let i = 0; i < 30 && document.activeElement !== last; i += 1) {
      const from = document.activeElement;
      b.press('right');
      // The end of its line.
      if (document.activeElement === from) b.press('down');
      await atRest();
      expect(document.querySelector('[data-more]')).toBeNull();
    }
    expect(document.activeElement).toBe(last);
  },
);

it.each([...PHONES, ...WIDE])(
  '$width × $height, $locale: the languages open with theirs in sight',
  async (o) => {
    const { fake } = await opened(o, 'all');
    for (const place of ['unsaid', 'ar/levant'] as const) {
      fake.enter(place);
      await settle();
      await tap(byId('header/title'));
      const open = document.querySelector<HTMLElement>('[role="dialog"] [aria-current]');
      if (open === null) throw new Error('no open one');
      expectWhole(open);
      expect(box(open).height).toBeGreaterThanOrEqual(44);
      expect(box(open).bottom).toBeLessThanOrEqual(o.height);
      expect(box(open).top).toBeGreaterThanOrEqual(box(byId('languages.close')).bottom);
      await tap(byId('languages.close'));
    }
  },
);

it.each(LAPTOPS)(
  '$width, $locale: the rail’s last line is whole, and the sheet is at the side',
  async (o) => {
    const { b } = await opened(o, '2026', ALL);
    const scroller = b.host.querySelector<HTMLElement>('main nav [data-focus-id$="/rail"]');
    const rail = b.rows()[0]?.closest('nav');
    if (rail == null) throw new Error('no rail');
    for (const each of [scroller, ...rail.querySelectorAll<HTMLElement>('*')]) {
      if (each !== null && each.scrollHeight > each.clientHeight + 100) each.scrollTop = 99_999;
    }
    await atRest();
    const last = b.rows().slice(-1)[0];
    if (last === undefined) throw new Error('no rows');
    expect(plain(last.textContent)).toBe(
      o.locale === 'en' ? 'From the provider' : 'Du fournisseur',
    );
    expectWhole(last);
    const key = b.select(o.locale === 'en' ? 'Science fiction +2' : 'Science-fiction +2');
    expectWhole(key);
    expectApart([key, byId('/sort')]);
    await tap(key);
    const sheet = byId('filters-sheet');
    expect(Math.round(box(sheet).right)).toBe(o.width);
    expect(Math.round(box(sheet).width)).toBe(420);
    // Its key is right under the choices, not at the foot of the window.
    expect(box(byId('.see')).top - box(choices().slice(-1)[0] as Element).bottom).toBeLessThan(40);
  },
);

it.each([...PHONES, ...LAPTOPS])(
  '$width, $locale: a place in the Top 500 is whole beside a long title',
  async (o) => {
    const { b, fake } = await opened(o, 'all');
    const long = filmsOf(MONDAY, 12).map((item) =>
      cardFor({ ...item, title: 'A Made Up Title That Goes On For Much Longer Than Its Poster' }),
    );
    fake.salon.setTitles(fake.id('all', 'best'), titlesOf(long));
    const entries = o.uiMode === 'touch' ? allIn('/chips') : b.rows();
    await tap(entries.find((each) => plain(each.textContent) === 'Top 500') as HTMLElement);
    const card = b.posters()[11];
    const place = [...(card?.querySelectorAll('span') ?? [])].find(
      (each) => plain(each.textContent).trim() === '12.',
    );
    if (place === undefined || card === undefined) throw new Error('no place');
    expectWhole(place);
    expect(box(place).right).toBeLessThanOrEqual(box(card).right);
  },
);
