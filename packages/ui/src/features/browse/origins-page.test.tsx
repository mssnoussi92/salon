// Films and series by language and by year on the phone, the Fold and the laptop (UI-22 c; 05 §4.7.1, its
// last block; B12, B13), through the real shell, with a stand-in for the service (./origins.test-support.ts):
// the title's key and the languages, the slot, the filters' key, their sheet and their chips, the places of
// the Top 500, one saved account and two. Placeholders only: every title is made up.
import type { OriginFilters } from '@salon/core/app';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { warmUp } from '../../shell/test-support.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { liveEn } from '../live/messages.en.ts';
import {
  favourite,
  filmsOf,
  MONDAY,
  sharedFilm,
  starsOf,
  together,
  type Together,
} from './grouped.test-support.ts';
import { SERIES } from './index.ts';
import { accounts, answered, FILMS, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesOf } from './salon.test-support.ts';
import {
  cached,
  categories,
  fakeCatalogue,
  films,
  plain,
  settle,
  startBrowse,
  stopBrowses,
  sync,
  type Browse,
  type BrowseOptions,
} from './test-support.tsx';

warmUp(
  () => import('./origins-model.ts'),
  () => import('./origins-page.tsx'),
);

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopBrowses();
  dom.restore();
});

const PHONE = { uiMode: 'touch' } as const;
const FOLD = { uiMode: 'touch', viewport: { width: 884, height: 1104 } } as const;
const SIDEWAYS = { uiMode: 'touch', viewport: { width: 915, height: 412 } } as const;
const LAPTOP = { uiMode: 'desktop' } as const;

const start = (
  fake: FakeOrigins,
  options: BrowseOptions = PHONE,
  all = accounts(),
): Promise<Browse> => startBrowse({ ...options, accounts: all, salon: fake.salon });

/** With a favourite. */
function starred(): Together {
  const all = accounts();
  all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
  return all;
}

const of = (
  genres: OriginFilters['genres'],
  ratingMin: OriginFilters['ratingMin'] = null,
  availableIn: OriginFilters['availableIn'] = null,
): OriginFilters => ({ genres, ratingMin, availableIn });

const words = (each: Element): string => plain(each.textContent);
const nameOf = (each: Element): string => plain(each.getAttribute('aria-label')) || words(each);
const within = (b: Browse, zone: string): HTMLElement[] => [
  ...b.host.querySelectorAll<HTMLElement>(`[data-focus-id$="${zone}"] button`),
];
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const inSheet = (): HTMLElement[] => [...(dialog()?.querySelectorAll('button') ?? [])];
const title = (b: Browse): HTMLElement | undefined =>
  within(b, '/line').find((each) => each.dataset['focusId']?.endsWith('/title') === true);
const beside = (b: Browse): HTMLElement | undefined =>
  within(b, '/line').find((each) => each.dataset['focusId']?.endsWith('/beside') === true);
const chips = (b: Browse): HTMLElement[] => within(b, '/chips');
const ons = (b: Browse): string[] => within(b, '/on').map(nameOf);
const slotKey = (b: Browse, name: string): HTMLElement | undefined =>
  within(b, '/slot').find((each) => nameOf(each) === name);

const tap = async (target: HTMLElement | undefined): Promise<void> => {
  if (target === undefined) throw new Error('nothing to tap');
  sync(() => target.click());
  await settle();
};
const tapIn = (name: string): Promise<void> => tap(inSheet().find((each) => nameOf(each) === name));
/** What is on in the sheet, by its question. */
const pressed = (): string[] =>
  inSheet()
    .filter((each) => each.getAttribute('aria-pressed') === 'true')
    .map(words);

describe('which language', () => {
  it('the phone’s title is a key: the languages, the countries set in under Arabic, the provider’s last', async () => {
    const b = await start(answered());
    expect(words(title(b) as HTMLElement)).toBe('Arabic');
    expect(nameOf(title(b) as HTMLElement)).toBe('Arabic · Languages');
    await tap(title(b));
    expect(title(b)?.getAttribute('aria-expanded')).toBe('true');
    expect(inSheet().slice(1).map(words)).toEqual([
      'All languages',
      'Arabic',
      'Egypt',
      'Tunisia',
      'Gulf (Khaliji)',
      'Syria and Lebanon',
      'French',
      'English',
      'Turkish',
      'Asia',
      'India',
      'Spanish',
      'Other languages',
      'Subtitled',
      'Dubbed into Arabic',
      'Language not said',
      'Provider’s categories',
    ]);
    expect(
      inSheet()
        .filter((each) => each.getAttribute('aria-current') === 'true')
        .map(words),
    ).toEqual(['Arabic']);
  });

  it('one of them opens its films of the same year, and closes the sheet', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake);
    expect(b.heading()).toBe('Arabic · 2026 · 80 films');
    await tap(title(b));
    await tapIn('Egypt');
    expect(dialog()).toBeNull();
    expect(b.heading()).toBe('Arabic · Egypt · 2026 · 80 films');
    expect(words(title(b) as HTMLElement)).toBe('Egypt');
    await tap(title(b));
    await tapIn('Gulf (Khaliji)');
    expect(words(title(b) as HTMLElement)).toBe('Gulf');
  });

  it('the provider’s categories are at its foot, with their way back', async () => {
    const b = await start(answered());
    await tap(title(b));
    await tapIn(liveEn['live.salon.to.provider']);
    expect(b.heading()).toBe('Westerns · 3 films');
    expect(title(b)).toBeUndefined();
  });

  it('Favourites and the Top 500 are of no language: the title says them, and is still the key', async () => {
    const b = await start(answered(), PHONE, starred());
    await tap(chips(b).find((each) => words(each) === 'Favourites'));
    expect(words(title(b) as HTMLElement)).toBe('Favourites');
    await tap(chips(b).find((each) => words(each) === 'Top 500'));
    expect(words(title(b) as HTMLElement)).toBe('Top 500');
    await tap(title(b));
    await tapIn('Arabic');
    expect(words(title(b) as HTMLElement)).toBe('Arabic');
  });

  it('the laptop: over the first row, as on the TV, with the countries in sight', async () => {
    const b = await start(answered(), LAPTOP);
    const first = b.rows().find((each) => words(each).startsWith('Arabic'));
    await tap(first?.querySelector<HTMLElement>('svg')?.parentElement ?? undefined);
    const list = (): HTMLElement[] => [
      ...b.host.querySelectorAll<HTMLElement>('[data-focus-id$="/languages-list"] button'),
    ];
    expect(list().slice(0, 4).map(words)).toEqual(['All languages', 'Arabic', 'Egypt', 'Tunisia']);
    expect(list()[1]?.hasAttribute('aria-expanded')).toBe(false);
    await tap(list()[3]);
    expect(b.heading()).toBe('Arabic · Tunisia · 80 films');
  });

  it('the laptop: Left opens them too, the countries in sight there as well', async () => {
    const b = await start(answered(), LAPTOP);
    for (const action of ['left', 'left'] as const) {
      b.press(action);
      await settle();
    }
    const list = [...b.host.querySelectorAll('[data-focus-id$="/languages-list"] button')];
    expect(list.slice(0, 4).map(words)).toEqual(['All languages', 'Arabic', 'Egypt', 'Tunisia']);
  });
});

describe('which year', () => {
  it('the phone’s chips, in the rail’s order; a tap opens one', async () => {
    const b = await start(answered());
    expect(chips(b).slice(0, 5).map(words)).toEqual([
      'Top 500',
      'All years',
      'Best rated',
      '2027',
      '2026',
    ]);
    expect(chips(b).find((each) => each.getAttribute('aria-current') === 'true')?.textContent).toBe(
      'All years',
    );
    await tap(chips(b)[4]);
    expect(b.heading()).toBe('Arabic · 2026 · 80 films');
    expect(words(title(b) as HTMLElement)).toBe('Arabic');
  });

  it('the key at their end opens the whole rail, without a row of the filters', async () => {
    const b = await start(answered());
    await tap(slotKey(b, liveEn['live.category.all']));
    expect(b.rows().slice(0, 4).map(words)).toEqual([
      'Top 500',
      'ArabicAll years',
      'Best rated',
      '2027',
    ]);
  });

  it('the Fold: the slot’s key names the open year and opens the rail', async () => {
    const b = await start(answered({ start: '2026' }), FOLD);
    await tap(slotKey(b, '2026'));
    expect(words(b.rows()[0] as HTMLElement)).toBe('Top 500');
    await tap(b.rows().find((each) => words(each) === '2025'));
    expect(b.heading()).toBe('Arabic · 2025 · 80 films');
    expect(slotKey(b, '2025')).toBeDefined();
  });

  it('the laptop: the rail, without a row of the filters, and its last line', async () => {
    const b = await start(answered(), LAPTOP);
    const rows = b.rows().map(words);
    expect(rows.slice(0, 4)).toEqual(['Top 500', 'ArabicAll years', 'Best rated', '2027']);
    expect(rows).not.toContain('Filters');
  });
});

describe('the filters', () => {
  it('the phone: a round key at the start of the chips opens them, all their choices in sight', async () => {
    const b = await start(answered({ facts: { availableIn: ['ar', 'fr'] } }));
    await tap(slotKey(b, 'Filters'));
    const sheet = dialog();
    expect([...(sheet?.querySelectorAll('h2, h3') ?? [])].map(words)).toEqual([
      'Filters',
      'Rating',
      'Available in',
      'Genre',
    ]);
    expect(pressed()).toEqual(['All', 'All']);
    expect(inSheet().slice(1, -1).map(words)).toEqual([
      ...['All', '7 and more', '8 and more'],
      ...['All', 'Arabic', 'French'],
      ...['Action', 'Comedy', 'Drama', 'Crime', 'Horror', 'Science fiction'],
      ...['Children', 'Documentaries'],
    ]);
  });

  it('several genres at once, in the order of the sheet; it stays open and the films change behind it', async () => {
    const fake = answered();
    fake.salon.setTitles(
      'movie/from/ar/all comedy drama',
      titlesOf(filmsOf(MONDAY, 1).map((item) => cardFor(item))),
    );
    const b = await start(fake);
    await tap(slotKey(b, 'Filters'));
    await tapIn('Drama');
    await tapIn('Comedy');
    expect(fake.filtered).toEqual([of(['drama']), of(['comedy', 'drama'])]);
    expect(pressed()).toEqual(['All', 'Comedy', 'Drama']);
    expect(dialog()).not.toBeNull();
    expect(b.heading()).toBe('Arabic · 1 film');
    await tapIn('Drama');
    expect(fake.filtered.slice(-1)).toEqual([of(['comedy'])]);
  });

  it('its key says how many there are once that is a total, and closes it', async () => {
    const fake = answered();
    const b = await start(fake);
    await tap(slotKey(b, 'Filters'));
    expect(words(inSheet().slice(-1)[0] as HTMLElement)).toBe('See the 80 films');
    fake.isWhole = false;
    sync(() => fake.set({}));
    await settle();
    expect(words(inSheet().slice(-1)[0] as HTMLElement)).toBe('See the films');
    await tapIn('See the films');
    expect(dialog()).toBeNull();
  });

  it('on the phone each that is on is a chip under the title: a tap takes it off', async () => {
    const fake = answered({ facts: { filters: of(['comedy', 'drama'], 7, 'fr') } });
    const b = await start(fake);
    expect(within(b, '/on').map(words)).toEqual(['Comedy', 'Drama', 'Rated 7+', 'In French']);
    expect(ons(b)[2]).toBe('Remove the filter rated 7+');
    expect(slotKey(b, 'Filters: comedy, drama, rated 7+, in French')).toBeDefined();
    await tap(within(b, '/on')[0]);
    await tap(within(b, '/on')[1]);
    await tap(within(b, '/on')[1]);
    expect(fake.filtered).toEqual([
      of(['drama'], 7, 'fr'),
      of(['drama'], null, 'fr'),
      of(['drama']),
    ]);
    await tap(within(b, '/on')[0]);
    expect(ons(b)).toEqual([]);
  });

  it('Clear, in the sheet’s title, is there while one is on, and takes them all off', async () => {
    const fake = answered({ facts: { filters: of(['comedy'], 7) } });
    const b = await start(fake);
    await tap(slotKey(b, 'Filters: comedy, rated 7+'));
    await tapIn('Clear the filters');
    expect(fake.filtered).toEqual([of([])]);
    expect(inSheet().map(nameOf)).not.toContain('Clear the filters');
    expect(dialog()).not.toBeNull();
  });

  it.each([
    ['the Fold', FOLD],
    ['a phone held sideways', SIDEWAYS],
  ] as const)('%s: their key stands beside the title, and says them', async (_, look) => {
    const fake = answered();
    fake.salon.setTitles('movie/from/ar/all comedy 7', titlesOf(FILMS));
    const b = await start(fake, look);
    expect(words(beside(b) as HTMLElement)).toBe('Filters');
    await tap(beside(b));
    await tapIn('Comedy');
    await tapIn('7 and more');
    await tapIn('See the 80 films');
    expect(words(beside(b) as HTMLElement)).toBe('Comedy +1');
    expect(nameOf(beside(b) as HTMLElement)).toBe('Filters: comedy, rated 7+');
    expect(ons(b)).toEqual([]);
  });

  it('the laptop: a key before Sort, which says them, and the same sheet', async () => {
    const fake = answered();
    fake.salon.setTitles('movie/from/ar/all comedy drama', titlesOf(FILMS));
    const b = await start(fake, LAPTOP);
    const keys = (): string[] =>
      [...b.host.querySelectorAll('button[aria-haspopup="menu"]')].map(words);
    expect(keys().slice(0, 2)).toEqual(['Filters', expect.stringContaining('Sort')]);
    await tap(b.select('Filters'));
    await tapIn('Comedy');
    await tapIn('Drama');
    expect(fake.filtered.slice(-1)).toEqual([of(['comedy', 'drama'])]);
    await tapIn('See the 80 films');
    expect(keys()[0]).toBe('Comedy +1');
  });

  it.each([
    ['the phone', PHONE],
    ['the Fold', FOLD],
    ['the laptop', LAPTOP],
  ] as const)(
    '%s: no “available in” in Subtitled, but over the Top 500, which it rules there too',
    async (_, look) => {
      const fake = answered({ facts: { filters: of([], null, 'ar'), availableIn: ['ar', 'fr'] } });
      for (const id of [fake.id('ar', 'all'), fake.id('sub', 'all'), fake.id('all', 'best')]) {
        fake.salon.setTitles(`${id} ar`, titlesOf(FILMS));
      }
      const b = await start(fake, look);
      const key = (name: string): HTMLElement | undefined =>
        [...b.host.querySelectorAll<HTMLElement>('button')].find((each) => nameOf(each) === name);
      fake.enter('sub');
      await settle();
      await tap(key('Filters'));
      expect(inSheet().map(words)).not.toContain('Arabic');
      expect(inSheet().map(nameOf)).not.toContain('Clear the filters');
      await tapIn('See the 80 films');
      const { top } = fake.rail();
      if (top !== null) fake.set({ open: top });
      await settle();
      expect(b.heading()).toBe('Top 500 · 80 films');
      await tap(key('Filters: in Arabic'));
      expect(pressed()).toEqual(['All', 'Arabic']);
      // The one that is on alone: none is offered there.
      expect(inSheet().map(words)).not.toContain('French');
      await tapIn('Clear the filters');
      expect(fake.filtered).toEqual([of([])]);
      expect(pressed()).toEqual(['All']);
    },
  );

  it('from Favourites: a choice opens the entry behind them, with it', async () => {
    const b = await start(answered(), PHONE, starred());
    await tap(chips(b).find((each) => words(each) === 'Favourites'));
    await tap(slotKey(b, 'Filters'));
    await tapIn('Comedy');
    expect(words(title(b) as HTMLElement)).toBe('Arabic');
  });

  it.each([
    ['the phone', PHONE],
    ['the Fold', FOLD],
    ['the laptop', LAPTOP],
  ] as const)(
    '%s: Favourites is ruled by none: none is said there, and the sheet counts none',
    async (_, look) => {
      const fake = answered({ facts: { filters: of(['action'], 8) } });
      fake.salon.setTitles('movie/from/ar/all action 8', titlesOf(FILMS));
      const b = await start(fake, look, starred());
      const keys = (): string[] =>
        [...b.host.querySelectorAll('button')].map(nameOf).filter((each) => /filter/i.test(each));
      const on = ['Filters: action, rated 8+'];
      const crosses = ['Remove the filter action', 'Remove the filter rated 8+'];
      expect(keys().sort()).toEqual(look === PHONE ? [...on, ...crosses] : on);
      // As its chip, or its row, does.
      const first = [...b.host.querySelectorAll<HTMLElement>('button')].find(
        (each) => words(each) === 'Favourites',
      );
      if (first === undefined) await tap(slotKey(b, 'All years'));
      await tap(first ?? b.rows().find((each) => words(each) === 'Favourites'));
      expect(b.heading()).toBe('Favourites · 1 film');
      expect(keys()).toEqual(['Filters']);
      await tap(slotKey(b, 'Filters') ?? beside(b) ?? b.select('Filters'));
      // Those of the entry behind them: a choice opens it.
      expect(pressed()).toEqual(['8 and more', 'Action']);
      expect(words(inSheet().slice(-1)[0] as HTMLElement)).toBe('See the films');
      await tapIn('7 and more');
      expect(b.heading()).toMatch(/^Arabic/);
      expect(fake.filtered).toEqual([of(['action'], 7)]);
    },
  );

  it('the Top 500: a cross takes its own off, and stays there', async () => {
    const fake = answered({ facts: { filters: of(['action'], 8, 'fr') } });
    const top = fake.id('all', 'best');
    for (const on of ['action 8 fr', '8 fr', 'fr', '']) {
      fake.salon.setTitles(`${top} ${on}`.trim(), titlesOf(FILMS));
    }
    const b = await start(fake);
    await tap(chips(b).find((each) => words(each) === 'Top 500'));
    expect(within(b, '/on').map(words)).toEqual(['Action', 'Rated 8+', 'In French']);
    for (const left of [['Rated 8+', 'In French'], ['In French'], []]) {
      await tap(within(b, '/on')[0]);
      expect(within(b, '/on').map(words)).toEqual(left);
      expect(b.heading()).toBe('Top 500 · 80 films');
    }
    expect(fake.filtered).toEqual([of([], 8, 'fr'), of([], null, 'fr'), of([])]);
  });

  it('nothing with them: the sentence, and its key that clears them', async () => {
    const fake = answered({ facts: { filters: of(['comedy']) } });
    fake.salon.setTitles('movie/from/ar/all comedy', titlesOf([]));
    const b = await start(fake);
    await tap(b.button('Clear the filters'));
    expect(fake.filtered).toEqual([of([])]);
    expect(b.heading()).toBe('Arabic · 80 films');
  });
});

describe('the rest', () => {
  it.each([
    ['the phone', PHONE],
    ['the laptop', LAPTOP],
  ] as const)(
    '%s: in the Top 500 each title has its place before it, nowhere else',
    async (_, look) => {
      const b = await start(answered(), look);
      expect(words(b.posters()[1] as HTMLElement)).not.toMatch(/^2\./);
      const entry = look === PHONE ? chips(b) : b.rows();
      await tap(entry.find((each) => words(each) === 'Top 500'));
      expect(words(b.posters()[0] as HTMLElement)).toMatch(/^1\. /);
      expect(words(b.posters()[11] as HTMLElement)).toMatch(/^12\. /);
    },
  );

  it.each([
    ['the phone', PHONE],
    ['the laptop', LAPTOP],
  ] as const)('%s with one saved account has it too', async (_, look) => {
    const fake = answered({ across: together({ accounts: [MONDAY] }) });
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    catalogue.items.mockResolvedValue(cached(films(4)));
    const b = await startBrowse({ ...look, catalogue, salon: fake.salon });
    expect(b.heading()).toBe('Arabic · 80 films');
  });

  it('the laptop’s wall: one still sorts, after the number of films', async () => {
    const b = await start(answered({ start: 'undated', facts: { isSorting: true } }), LAPTOP);
    const wall = [...b.host.querySelectorAll('[data-focus-id$="/wall/says"] > *')].map(words);
    expect(wall.slice(0, 2)).toEqual(['Arabic · Year not known', '80 films · still sorting']);
  });

  it('the laptop’s wall: Favourites is never being sorted, whatever is open behind them', async () => {
    const fake = answered({ start: 'undated', facts: { isSorting: true } });
    const b = await start(fake, LAPTOP, starred());
    await tap(b.rows().find((each) => words(each) === 'Favourites'));
    const wall = [...b.host.querySelectorAll('[data-focus-id$="/wall/says"] > *')].map(words);
    expect(wall.slice(0, 2)).toEqual(['Favourites', '1 film']);
  });

  it('another look chosen in Settings: the same rail, at the same year', async () => {
    const b = await start(answered({ start: '2026' }), { uiMode: 'tv' });
    expect(b.rows().map(words)).toContain('Filters');
    // No library here keeps the choice; the look changes all the same.
    sync(() => void b.shell.context.ui.choose('desktop').catch(() => undefined));
    await settle();
    expect(b.heading()).toBe('Arabic · 2026 · 80 films');
    expect(b.rows().map(words)).not.toContain('Filters');
  });

  it('Series, in French: its own words', async () => {
    const fake = answered({ kind: 'series' });
    const b = await start(fake, { ...PHONE, locale: 'fr-FR', sections: [SERIES] });
    expect(words(title(b) as HTMLElement)).toBe('Arabe');
    await tap(slotKey(b, 'Filtres'));
    expect(words(inSheet().slice(-1)[0] as HTMLElement)).toBe('Voir les 80 séries');
    await tapIn('Voir les 80 séries');
    await tap(chips(b).find((each) => words(each) === 'Les mieux notées'));
    expect(b.heading()).toBe('Arabe · Les mieux notées · 80 séries');
  });
});
