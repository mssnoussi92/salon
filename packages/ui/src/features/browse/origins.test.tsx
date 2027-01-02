// The rail of Movies and Series by the language they were made in, by country and by year, on the TV
// (UI-22 a; 05 §4.7.1), through the real shell, engine and virtualiser, with a stand-in for the service
// (./origins.test-support.ts): its rows, the languages and the countries in its place, every wish of the
// design pressed one key at a time, the wall, what one sees when something is missing, one saved account
// and two, and what Back brings back. Placeholders only: every title is made up.
import type { OriginFilters } from '@salon/core/app';
import { appError } from '@salon/core/domain';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmUp } from '../../shell/test-support.tsx';
import { RAIL_STEP_MS } from '../../shell/tv/rail.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { liveEn } from '../live/messages.en.ts';
import { railOf } from '../live/salon.test-support.ts';
import {
  BACKUP,
  fakeTitles,
  favourite,
  filmsOf,
  group,
  MONDAY,
  sharedFilm,
  starsOf,
  together,
  type Together,
} from './grouped.test-support.ts';
import { MOVIES, SERIES } from './index.ts';
import { browseEn } from './messages.en.ts';
import { fakeOrigins, PLACES, ROWS, type FakeOrigins } from './origins.test-support.ts';
import { cardFor, titlesEntry, titlesOf } from './salon.test-support.ts';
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
import type { BrowseKind, ItemOpener } from './types.ts';

warmUp(() => import('./origins-model.ts'));

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  document.documentElement.removeAttribute(KEY_REPEAT_ATTRIBUTE);
  stopBrowses();
  dom.restore();
});

const FILMS = [
  cardFor(sharedFilm(MONDAY, 90, { rating: 8.64 }), [MONDAY, BACKUP]),
  ...filmsOf(MONDAY, 79).map((item) => cardFor(item)),
];
const of = (
  genres: OriginFilters['genres'],
  ratingMin: OriginFilters['ratingMin'] = null,
  availableIn: OriginFilters['availableIn'] = null,
): OriginFilters => ({ genres, ratingMin, availableIn });
const WAY = liveEn['live.salon.to.provider'];
const BACK = liveEn['live.salon.to.salon'];

/** Every entry of every place answered, each with the same eighty films. */
function answered(o: Parameters<typeof fakeOrigins>[0] = {}): FakeOrigins {
  const fake = fakeOrigins(o);
  const kind: BrowseKind = o.kind ?? 'movie';
  const rows = ['all', 'best', 'before-1950', 'undated'];
  for (const row of ROWS) {
    if (row.by === 'theme') rows.push(row.theme);
    if (row.by === 'years') {
      const { from, to } = row;
      rows.push(from === to ? String(from) : `${String(from)}-${String(to)}`);
    }
  }
  for (const place of PLACES) {
    for (const row of rows) {
      fake.salon.setTitles(`${kind}/from/${place}/${row}`, titlesOf(FILMS));
    }
  }
  return fake;
}

/** The accounts, whose own list has two categories. */
function accounts(): Together {
  const titles = fakeTitles();
  titles.rail.mockResolvedValue({
    groups: [group('Westerns', { n: 3, in: [MONDAY] }), group('Dramas', { n: 4, in: [BACKUP] })],
    notes: [],
  });
  titles.items.mockImplementation(({ accountId }) =>
    Promise.resolve(filmsOf(accountId === MONDAY.id ? MONDAY : BACKUP, 3)),
  );
  return together({ titles });
}

/** Two saved accounts or more. */
const start = (
  fake: FakeOrigins,
  options: BrowseOptions = {},
  all: Together = accounts(),
): Promise<Browse> => startBrowse({ uiMode: 'tv', ...options, accounts: all, salon: fake.salon });

/** One saved account: no `across`, its own provider's categories behind the rail. */
function startAlone(
  o: Parameters<typeof fakeOrigins>[0] = {},
  options: BrowseOptions = {},
): { readonly fake: FakeOrigins; readonly b: Promise<Browse> } {
  const fake = answered({ ...o, across: together({ accounts: [MONDAY] }) });
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(films(4)));
  return {
    fake,
    b: startBrowse({ uiMode: 'tv', catalogue, ...options, salon: fake.salon }),
  };
}

const rowsOf = (b: Browse): readonly HTMLElement[] => [
  ...b.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]'),
];
/** The rows drawn, as they are written, with the name over the first of a language. */
const written = (b: Browse): string[] => rowsOf(b).map((row) => plain(row.textContent));
/** The list of languages, while it stands in the rail's place. */
const languages = (b: Browse): string[] =>
  [
    ...b.host.querySelectorAll<HTMLElement>(
      '[data-focus-id$="/languages-list"] [data-focus-index]',
    ),
  ].map((row) => plain(row.textContent));
const onRow = (b: Browse): string =>
  plain(b.host.querySelector('main nav .is-focused')?.textContent);
const main = (b: Browse): string => plain(b.host.querySelector('main')?.textContent);
const wall = (b: Browse): string[] =>
  [...(b.wall()?.querySelectorAll('p') ?? [])].map((p) => plain(p.textContent));

type Key = 'up' | 'down' | 'left' | 'right' | 'ok';
/** One press after the other, each let go at once. */
const press = async (b: Browse, ...keys: readonly Key[]): Promise<void> => {
  for (const key of keys) {
    b.press(key);
    b.press(key, 'up');
    await settle();
  }
};
const times = (n: number, key: Key): Key[] => new Array<Key>(n).fill(key);
const rested = async (b: Browse): Promise<void> => {
  b.clock.advance(RAIL_STEP_MS);
  await settle();
};
/** In the grid, on a poster. */
const isOnPoster = (b: Browse): boolean => b.focused()?.startsWith('grid-') === true;

describe('the rail (B1)', () => {
  it('its rows, in their order: the language over the first, the adult entry after the lists’ names', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered();
    const b = await start(fake, {}, all);
    // As many as the TV draws of them: the others come as one goes down.
    expect(written(b).slice(0, 8)).toEqual([
      'Favourites',
      'Top 500',
      'Filters',
      'ArabicAll years',
      'Best rated',
      '2027',
      '2026',
      '2025',
    ]);
    const seen = new Set<string>(written(b));
    await press(b, 'left');
    for (let n = 0; n < 30; n += 1) {
      await press(b, 'down');
      written(b).forEach((name) => seen.add(name));
    }
    expect([...seen]).toEqual([
      'Favourites',
      'Top 500',
      'Filters',
      'ArabicAll years',
      'Best rated',
      ...['2027', '2026', '2025', '2024', '2023', '2022', '2021', '2020'],
      ...['2010–2019', '2000–2009', '1990–1999', '1980–1989', '1970–1979', '1960–1969'],
      '1950–1959',
      'Before 1950',
      'Year not known',
      ...['Ramadan', 'Platforms', 'Collections', '4K', 'Music', 'Sport', 'Shows'],
      'Adult',
      WAY,
    ]);
    expect(onRow(b)).toBe(WAY);
  });

  it('opens on all years of the household’s first language, the remote on the first poster', async () => {
    const fake = answered();
    const b = await start(fake);
    expect(fake.opened).toEqual([null]);
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
    expect(b.heading()).toBe('Arabic · 80 films');
    await press(b, 'left');
    expect(onRow(b)).toBe('ArabicAll years');
  });

  it('“All languages” has no best of its own: the Top 500 is it; a country is named with its language', async () => {
    const fake = answered();
    const b = await start(fake);
    await press(b, 'left', 'left', 'up', 'ok');
    expect(written(b).slice(0, 4)).toEqual([
      'Top 500',
      'Filters',
      'All languagesAll years',
      '2027',
    ]);
    await press(b, 'left', 'down', 'ok', 'left', 'ok', 'ok');
    expect(written(b).slice(0, 4)).toEqual([
      'Top 500',
      'Filters',
      'Arabic · EgyptAll years',
      'Best rated',
    ]);
    expect(written(b)).not.toContain('Ramadan');
  });

  it('a row without a title isn’t there, and the Top 500 neither; the filters always are', async () => {
    const fake = answered({ facts: { top: null } });
    fake.give('ar', [{ by: 'all' }, { by: 'years', from: 2024, to: 2024 }]);
    const b = await start(fake, {});
    fake.set({});
    await settle();
    expect(written(b)).toEqual(['Filters', 'ArabicAll years', '2024', WAY]);
  });

  it('a screen reader hears each row whole; no row has a number', async () => {
    const b = await start(answered());
    const labels = rowsOf(b).map((row) => plain(row.getAttribute('aria-label')));
    expect(labels.slice(0, 5)).toEqual([
      'Top 500',
      'Filters',
      'Arabic',
      'Arabic · Best rated',
      'Arabic · 2027',
    ]);
  });

  it('Series, in French: its own words', async () => {
    const fake = answered({ kind: 'series' });
    const b = await start(fake, { sections: [SERIES], locale: 'fr-FR' });
    expect(written(b).slice(0, 5)).toEqual([
      'Top 500',
      'Filtres',
      'ArabeToutes les années',
      'Les mieux notées',
      '2027',
    ]);
    await press(b, 'left', 'left');
    expect(languages(b)).toEqual([
      'Toutes les langues',
      'Arabe',
      'Français',
      'Anglais',
      'Turc',
      'Asie',
      'Inde',
      'Espagnol',
      'Autres langues',
      'Sous-titré',
      'Doublées en arabe',
      'Langue non indiquée',
    ]);
    expect(wall(b)).toEqual(['Arabe', 'OK\u202f: Égypte, Tunisie, Golfe, Syrie, Liban']);
  });
});

describe('the languages (B2)', () => {
  it('Left opens them on the open one; Right on it, and Back, go back to the row Left was pressed on', async () => {
    const fake = answered();
    const b = await start(fake);
    await press(b, 'left', 'down', 'down');
    await rested(b);
    expect(onRow(b)).toBe('2027');
    // Not opened yet: one went on by one row.
    await press(b, 'down', 'left');
    expect(onRow(b)).toBe('Arabic');
    await press(b, 'right');
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
    await press(b, 'left');
    b.press('back');
    await settle();
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
    expect(fake.rail().place).toBe('ar');
  });

  it.each(['right', 'ok'] as const)(
    '%s opens another on the same year, and the remote is on that row',
    async (key) => {
      const fake = answered({ start: '2025' });
      const b = await start(fake);
      await press(b, 'left', 'left', 'down', key);
      expect(languages(b)).toEqual([]);
      expect([b.focused(), onRow(b)]).toEqual(['rail', '2025']);
      expect(b.heading()).toBe('French · 2025 · 80 films');
      expect(written(b)).toContain('FrenchAll years');
    },
  );

  it('without that year, on all years', async () => {
    const fake = answered({ start: '2025' });
    fake.give('fr', [{ by: 'all' }, { by: 'years', from: 1990, to: 1999 }]);
    const b = await start(fake);
    await press(b, 'left', 'left', 'down', 'right');
    expect(onRow(b)).toBe('FrenchAll years');
    expect(b.heading()).toBe('French · 80 films');
  });

  it('from Favourites: Right on the open one goes back to them, another one leaves them', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered({ start: '2026' });
    const b = await start(fake, {}, all);
    await press(b, 'left', ...times(6, 'up'), 'ok');
    expect(b.heading()).toBe('Favourites · 1 film');
    await press(b, 'left', 'left', 'right');
    expect(onRow(b)).toBe('Favourites');
    await press(b, 'left', 'down', 'right');
    expect(onRow(b)).toBe('2026');
    expect(b.heading()).toBe('French · 2026 · 80 films');
  });

  it('a language that has no years yet: all its titles at once, the years when they are known', async () => {
    const fake = answered({ start: '2026' });
    fake.give('sub', [{ by: 'all' }]);
    const b = await start(fake);
    await press(b, 'left', 'left', ...times(8, 'down'));
    expect(onRow(b)).toBe('Subtitled');
    await press(b, 'ok');
    fake.set({ isAsking: true });
    await settle();
    expect([onRow(b), b.heading()]).toEqual(['SubtitledAll years', 'Subtitled · 80 films']);
    fake.give('sub', ROWS);
    fake.set({ isAsking: false });
    await settle();
    expect(onRow(b)).toBe('SubtitledAll years');
    expect(written(b)).toContain('2026');
  });
});

describe('the countries (B3)', () => {
  it('OK on Arabic, open, unfolds them, the remote on the first; Left folds them', async () => {
    const b = await start(answered({ start: '2026' }));
    await press(b, 'left', 'left');
    expect(wall(b)).toEqual(['Arabic', 'OK: Egypt, Tunisia, Gulf, Syria, Lebanon']);
    const arabic = (): Element | undefined =>
      [...b.host.querySelectorAll('[data-focus-id$="/languages-list"] button')].find(
        (each) => each.textContent === 'Arabic',
      );
    expect(arabic()?.getAttribute('aria-expanded')).toBe('false');
    await press(b, 'ok');
    expect(onRow(b)).toBe('Egypt');
    expect(arabic()?.getAttribute('aria-expanded')).toBe('true');
    expect(languages(b).slice(0, 7)).toEqual([
      'All languages',
      'Arabic',
      'Egypt',
      'Tunisia',
      'Gulf (Khaliji)',
      'Syria and Lebanon',
      'French',
    ]);
    expect(wall(b)).toEqual(['Arabic · Egypt', 'OK opens its years']);
    await press(b, 'down', 'left');
    expect([onRow(b), languages(b)[2]]).toEqual(['Arabic', 'French']);
  });

  it('a country has its own rail, and the list then opens unfolded, on it; Arabic is a line like the others', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake);
    await press(b, 'left', 'left', 'ok', 'down', 'right');
    expect([onRow(b), b.heading()]).toEqual(['2026', 'Arabic · Tunisia · 2026 · 80 films']);
    await press(b, 'left');
    expect(onRow(b)).toBe('Tunisia');
    await press(b, 'up', 'up');
    expect(wall(b)).toEqual(['Arabic', 'OK opens its years']);
    await press(b, 'ok');
    expect([onRow(b), b.heading()]).toEqual(['2026', 'Arabic · 2026 · 80 films']);
  });

  it('folded while a country is open: OK on Arabic shows them again', async () => {
    const b = await start(answered({ start: '2026' }));
    await press(b, 'left', 'left', 'ok', 'ok', 'left', 'left');
    expect(onRow(b)).toBe('Arabic');
    await press(b, 'ok');
    expect(onRow(b)).toBe('Egypt');
  });

  it('a language without countries has nothing to unfold: OK goes back to its rail', async () => {
    const fake = answered({ start: '2026', places: ['all', 'ar', 'fr'] });
    const b = await start(fake);
    await press(b, 'left', 'left');
    expect(wall(b)).toEqual(['Arabic', 'OK opens its years']);
    await press(b, 'ok');
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
  });
});

describe('the wishes of the design, one key at a time from the first poster, Arabic · 2027 open (B4)', () => {
  interface Wish {
    readonly wish: string;
    readonly presses: number;
    readonly keys: readonly Key[];
    readonly lands: string;
    readonly kind?: BrowseKind;
  }
  const WISHES: readonly Wish[] = [
    { wish: 'a recent Arabic film', presses: 0, keys: [], lands: 'Arabic · 2027' },
    {
      wish: 'an Egyptian film of the 1990s',
      presses: 15,
      keys: ['left', 'left', 'ok', 'ok', ...times(10, 'down'), 'right'],
      lands: 'Arabic · Egypt · 1990–1999',
    },
    {
      wish: 'a Turkish series of 2024',
      presses: 10,
      keys: ['left', 'left', ...times(3, 'down'), 'right', ...times(3, 'down'), 'right'],
      lands: 'Turkish · 2024',
      kind: 'series',
    },
    {
      wish: 'the best French films',
      presses: 6,
      keys: ['left', 'left', 'down', 'right', 'up', 'right'],
      lands: 'French · Best rated',
    },
    {
      wish: 'from 2027 to 2010–2019',
      presses: 10,
      keys: ['left', ...times(8, 'down'), 'right'],
      lands: 'Arabic · 2010–2019',
    },
  ];

  it.each(WISHES)('$wish: $presses', async ({ presses, keys, lands, kind = 'movie' }) => {
    const fake = answered({ kind, start: '2027' });
    const b = await start(fake, { sections: [kind === 'movie' ? MOVIES : SERIES] });
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
    expect(keys).toHaveLength(presses);
    await press(b, ...keys);
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
    expect(b.heading()).toBe(`${lands} · 80 ${kind === 'movie' ? 'films' : 'series'}`);
  });

  it('a comedy from last year available in Arabic: 15; the next year with the same filters: 3', async () => {
    const fake = answered({ start: '2027', facts: { availableIn: ['ar', 'fr'] } });
    leaves(fake, fake.id('all', '2027'), 'ar', 21);
    leaves(fake, fake.id('all', '2027'), 'comedy ar', 2);
    leaves(fake, fake.id('all', '2026'), 'comedy ar', 6);
    leaves(fake, fake.id('all', '2025'), 'comedy ar', 7);
    const b = await start(fake);
    const keys: Key[] = [
      ...(['left', 'left', 'up', 'right'] as const),
      ...(['up', 'up', 'ok', 'up', 'ok'] as const),
      ...(['down', 'down', 'down', 'ok', 'down', 'right'] as const),
    ];
    expect(keys).toHaveLength(15);
    await press(b, ...keys);
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([true, 0, '2026 · 6 films']);
    expect(fake.rail().filters).toEqual(of(['comedy'], null, 'ar'));
    await press(b, 'left', 'down', 'right');
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([true, 0, '2025 · 7 films']);
  });

  it('the same, with a rest on each row: every one that it rests on opens, and the last one is the one', async () => {
    const fake = answered({ start: '2027' });
    const b = await start(fake);
    for (const key of ['left', 'left', 'down', 'right', 'up', 'right'] as const) {
      await press(b, key);
      await rested(b);
    }
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'French · Best rated · 80 films']);
  });

  it('the year before, from the tenth row of posters: 5', async () => {
    const b = await start(answered({ start: '2027' }));
    await press(b, 'right', 'right', ...times(9, 'down'));
    expect(b.index()).toBe(56);
    await press(b, 'left', 'left', 'left', 'down', 'right');
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
    expect(b.heading()).toBe('Arabic · 2026 · 80 films');
  });

  it('another account: two presses to the accounts, whose sheet takes the last two (B10, US-07)', async () => {
    const b = await start(answered());
    await press(b, 'up', 'up');
    expect(b.engine.focused.get()?.id).toBe('header/account');
  });
});

describe('the remote on the rail', () => {
  it('held Down through its thirty-one rows: nothing opens on the way, and the last one does at the key-up', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered();
    const b = await start(fake, {}, all);
    await press(b, 'left', 'up', 'up', 'up');
    expect(b.index()).toBe(0);
    await rested(b);
    const opened = fake.salon.asked.length;
    document.documentElement.setAttribute(KEY_REPEAT_ATTRIBUTE, '');
    b.press('down');
    for (let n = 1; n < 29; n += 1) {
      sync(() => b.clock.advance(50));
      sync(() => dom.frames());
      b.press('down', 'repeat');
      expect([b.focused(), b.index()]).toEqual(['rail', n + 1]);
    }
    expect(fake.held).toEqual([]);
    expect(fake.salon.asked).toHaveLength(opened);
    b.press('down', 'up');
    document.documentElement.removeAttribute(KEY_REPEAT_ATTRIBUTE);
    await rested(b);
    expect(fake.held).toEqual([fake.id('ar', 'adult')]);
    expect([onRow(b), b.heading()]).toEqual(['Adult', 'Arabic · Adult · 80 films']);
    b.press('down');
    b.press('down', 'repeat');
    b.press('down', 'up');
    await settle();
    // The end of it: the remote stays there, and the last row opens on OK alone.
    await rested(b);
    expect([b.focused(), onRow(b), fake.held.length]).toEqual(['rail', WAY, 1]);
  });

  it('rows that come or go above it: the remote stays on its own', async () => {
    const few = ROWS.filter((row) => row.by !== 'years' || row.to < 2024);
    const fake = answered({ start: '2023' });
    fake.give('ar', few);
    const b = await start(fake);
    await press(b, 'left', 'down');
    await rested(b);
    expect(onRow(b)).toBe('2022');
    fake.give('ar', ROWS);
    await settle();
    expect([b.focused(), onRow(b), b.heading()]).toEqual([
      'rail',
      '2022',
      'Arabic · 2022 · 80 films',
    ]);
    fake.give('ar', few);
    await settle();
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2022']);
  });

  it('a row that leaves under it, before it opened: the remote is on another one, never in the header', async () => {
    const fake = answered({ start: '2027' });
    const b = await start(fake);
    await press(b, 'left', 'down');
    expect(onRow(b)).toBe('2026');
    fake.give(
      'ar',
      ROWS.filter((row) => row.by !== 'years' || row.to !== 2026),
    );
    await settle();
    expect(b.focused()).toBe('rail');
    await rested(b);
    expect(isOnPoster(b)).toBe(false);
    await press(b, 'right');
    expect(isOnPoster(b)).toBe(true);
  });

  it.each([
    // The last of the language: the one under it.
    ['its row', WAY],
    ['a poster', 'ArabicAll years'],
  ] as const)(
    'the open row is switched off, the remote on %s: All years opens, the remote on a row, never in the header',
    async (on, lands) => {
      const fake = answered({ start: 'adult' });
      const b = await start(fake);
      if (on === 'its row') await press(b, 'left');
      const { entries } = fake.rail();
      const [first] = entries;
      if (first === undefined) throw new Error('no row');
      fake.set({ entries: entries.filter(({ id }) => !id.endsWith('/adult')), open: first });
      await settle();
      expect(written(b)).not.toContain('Adult');
      expect(b.heading()).toBe('Arabic · 80 films');
      expect([b.focused(), onRow(b)]).toEqual(['rail', lands]);
    },
  );

  it('Right on a row that isn’t open yet enters its films; OK too', async () => {
    const fake = answered({ start: '2027' });
    const b = await start(fake);
    await press(b, 'left', 'down', 'right');
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'Arabic · 2026 · 80 films']);
    await press(b, 'left', 'down', 'ok');
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'Arabic · 2025 · 80 films']);
  });
});

describe('the Top 500 (B11)', () => {
  it('each film’s place is on the wall, before its facts, and on no poster; no Sort; the next entry has one', async () => {
    const b = await start(answered({ start: '2027' }));
    await press(b, 'left', ...times(4, 'up'), 'right');
    expect(b.heading()).toBe('Top 500 · 80 films');
    expect(wall(b)).toEqual(['Shared 90', 'No. 1 · 2021, rated 8.6']);
    await press(b, 'down', ...times(5, 'right'));
    expect(wall(b)).toEqual(['Film 11 of Trial Monday', 'No. 12']);
    expect(
      b
        .posters()
        .map((each) => plain(each.textContent))
        .join(' '),
    ).not.toContain('No.');
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual([]);
    await press(b, ...times(6, 'left'), ...times(4, 'down'), 'right');
    expect(b.heading()).toBe('Arabic · 2027 · 80 films');
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual(['sort']);
  });

  it('a language’s best has no Sort either, and no place on the wall', async () => {
    const b = await start(answered({ start: 'best' }));
    expect(b.heading()).toBe('Arabic · Best rated · 80 films');
    expect(b.choices()?.rows.map(({ id }) => id)).toEqual([]);
    expect(wall(b)).toEqual(['Shared 90', '2021, rated 8.6']);
  });
});

/** What `comedy`, `7` … leave of an entry: its first films. */
function leaves(fake: FakeOrigins, at: string, by: string, count: number): void {
  fake.salon.setTitles(`${at} ${by}`, titlesOf(FILMS.slice(0, count)));
}
/** The rows of the sheet: what is written, its value after it, and a tick on the one in use. */
const sheet = (): string[] =>
  [...document.querySelectorAll('[role="dialog"] button')].map(
    (row) =>
      plain(row.textContent) + (row.getAttribute('aria-checked') === 'true' ? ' (in use)' : ''),
  );
const inSheet = (): string =>
  plain(document.querySelector('[role="dialog"] .is-focused')?.textContent);
/** The sheet whole: the rows that one doesn't see first come after its first picture. */
const whole = (rows: number): Promise<boolean> =>
  vi.waitUntil(() => {
    sync(() => dom.frames());
    return sheet().length === rows;
  });
/** The name of a row as a screen reader says it. */
const label = (b: Browse, at: number): string => plain(rowsOf(b)[at]?.getAttribute('aria-label'));
const GENRES = [
  'Action',
  'Comedy',
  'Drama',
  'Crime',
  'Horror',
  'Science fiction',
  'Children',
  'Documentaries',
];
/** OK down for 2 s, as a remote says it: it repeats, and what it does shows meanwhile. */
const held = async (b: Browse): Promise<void> => {
  b.press('ok');
  for (let n = 0; n < 20; n += 1) {
    sync(() => b.clock.advance(100));
    b.press('ok', 'repeat');
    await settle();
  }
  b.press('ok', 'up');
  await settle();
};
/** From the first poster of a year to the sheet: the row stands over All years. */
const toFilters = (rows: number): Key[] => ['left', ...times(rows, 'up'), 'ok'];

describe('the filters (B5 to B7)', () => {
  it('the row opens them with OK alone: one rests on it, and goes Right from it, as if it weren’t there', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake);
    await press(b, 'left', ...times(4, 'up'));
    expect(onRow(b)).toBe('Filters');
    await rested(b);
    expect(sheet()).toEqual([]);
    expect(fake.held).toEqual([]);
    // What they will rule stays on the wall.
    expect(wall(b)).toEqual(['Arabic · 2026', '80 films']);
    await press(b, 'right');
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'Arabic · 2026 · 80 films']);
  });

  it('none on: rating, available in, and the eight genres, the remote on “All genres”', async () => {
    const fake = answered({ start: '2026', facts: { availableIn: ['ar', 'fr'] } });
    const b = await start(fake);
    await press(b, ...toFilters(4));
    await whole(11);
    expect(document.querySelector('[role="dialog"]')?.textContent).toMatch(/^Filters/);
    expect(sheet()).toEqual(['RatingAll', 'Available inAll', 'All genres (in use)', ...GENRES]);
    expect(inSheet()).toBe('All genres');
  });

  it('a genre closes it: the remote on the open entry, which is said in the three places', async () => {
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    const b = await start(fake);
    await press(b, 'down', 'right', 'left');
    await press(b, ...toFilters(4), 'down', 'down', 'ok');
    expect(fake.filtered).toEqual([{ genres: ['comedy'], ratingMin: null, availableIn: null }]);
    expect(sheet()).toEqual([]);
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026Comedy']);
    expect(written(b).slice(0, 6)).toEqual([
      'Top 500',
      'Comedy',
      'ArabicAll years',
      'Best rated',
      '2027',
      '2026Comedy',
    ]);
    expect([label(b, 1), label(b, 5)]).toEqual(['Filters: comedy', 'Arabic · 2026 · Comedy']);
    expect(wall(b)).toEqual(['Arabic · 2026', 'Comedy · 38 films']);
    // Another list, seen from its first film.
    await press(b, 'right');
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
  });

  it('rating and available in change on the spot and the sheet stays; Back closes it', async () => {
    const fake = answered({ start: '2026', facts: { availableIn: ['ar', 'fr'] } });
    leaves(fake, fake.id('ar', '2026'), '8 ar', 5);
    const b = await start(fake);
    await press(b, ...toFilters(4), 'up', 'up', 'ok');
    expect([inSheet(), sheet()[0]]).toEqual(['Rating7 and more', 'Rating7 and more']);
    await press(b, 'ok');
    expect(inSheet()).toBe('Rating8 and more');
    await press(b, 'down', 'ok');
    expect(inSheet()).toBe('Available inArabic');
    // It neither comes nor goes under the hand.
    expect(sheet()).not.toContain('Clear the filters');
    b.press('back');
    await settle();
    expect(sheet()).toEqual([]);
    expect([b.focused(), onRow(b)]).toEqual(['rail', '20262 filters']);
    expect([written(b)[1], label(b, 1)]).toEqual(['2 filters', 'Filters: rated 8+, in Arabic']);
    expect(wall(b)).toEqual(['Arabic · 2026', 'Rated 8+, in Arabic · 5 films']);
  });

  it('each goes round: 7, 8, all; Arabic, French, all', async () => {
    const fake = answered({ start: '2026', facts: { availableIn: ['ar', 'fr'] } });
    const b = await start(fake);
    await press(b, ...toFilters(4), 'up', ...times(3, 'ok'), 'up', ...times(3, 'ok'));
    expect(fake.filtered.map(({ ratingMin, availableIn }) => ratingMin ?? availableIn)).toEqual([
      'ar',
      'fr',
      null,
      7,
      8,
      null,
    ]);
    expect(written(b)[1]).toBe('Filters');
  });

  it('the remote arrives on the genre in use; “Clear the filters” is the first row, and clears all', async () => {
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    leaves(fake, fake.id('ar', '2026'), 'comedy 7', 12);
    const b = await start(fake);
    await press(b, ...toFilters(4), 'down', 'down', 'ok');
    await press(b, ...times(4, 'up'), 'ok');
    expect(inSheet()).toBe('Comedy');
    await whole(11);
    expect(sheet().slice(0, 2)).toEqual(['Clear the filters', 'RatingAll']);
    await press(b, ...times(3, 'up'), 'ok');
    b.press('back');
    await settle();
    expect(onRow(b)).toBe('2026Comedy +1');
    expect(wall(b)).toEqual(['Arabic · 2026', 'Comedy, rated 7+ · 12 films']);
    await press(b, ...times(4, 'up'), 'ok');
    await whole(11);
    await press(b, ...times(4, 'up'), 'ok');
    expect(fake.rail().filters).toEqual({ genres: [], ratingMin: null, availableIn: null });
    expect([b.focused(), onRow(b), written(b)[1]]).toEqual(['rail', '2026', 'Filters']);
    expect(wall(b)).toEqual(['Arabic · 2026', '80 films']);
  });

  it('“All genres” takes the genre off and leaves the rating', async () => {
    const fake = answered({ start: '2026', facts: { filters: of(['comedy'], 7) } });
    leaves(fake, fake.id('ar', '2026'), 'comedy 7', 12);
    const b = await start(fake);
    await press(b, ...toFilters(4), ...times(2, 'up'), 'ok');
    expect(fake.filtered).toEqual([of([], 7)]);
  });

  it('closed without a choice: the same films, at the poster one left', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake);
    await press(b, 'down', 'left');
    const asked = fake.salon.asked.length;
    await press(b, ...times(4, 'up'), 'ok');
    b.press('back');
    await settle();
    expect([onRow(b), fake.filtered]).toEqual(['2026', []]);
    expect(fake.salon.asked).toHaveLength(asked);
    await press(b, 'right');
    expect(b.index()).toBe(6);
  });

  it('a list with them, and the same without, are seen from the first film, not from another’s place', async () => {
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    leaves(fake, fake.id('ar', '2025'), 'comedy', 38);
    const b = await start(fake);
    // The seventh of 2026, then of 2025.
    await press(b, 'down', 'left', 'down', 'right', 'down', 'left');
    expect(onRow(b)).toBe('2025');
    await press(b, ...times(5, 'up'), 'ok', 'down', 'down', 'ok');
    expect(onRow(b)).toBe('2025Comedy');
    await press(b, 'up', 'right');
    expect([b.heading(), b.index()]).toEqual(['Arabic · 2026 · 38 films', 0]);
    await press(b, 'left', ...times(4, 'up'), 'ok');
    await whole(11);
    await press(b, ...times(4, 'up'), 'ok', 'right');
    expect([b.heading(), b.index()]).toEqual(['Arabic · 2026 · 80 films', 0]);
    // The one that nothing changed since keeps its place.
    await press(b, 'left', 'down', 'right');
    expect([b.heading(), b.index()]).toEqual(['Arabic · 2025 · 80 films', 6]);
  });

  it('too long for the wall beside the number: said there as on the rail, and the number is whole', async () => {
    const fake = answered({ start: '2026', facts: { filters: of(['kids'], 7, 'ar') } });
    const b = await start(fake);
    for (const [films, said] of [
      [8, 'Children, rated 7+, in Arabic · 8 films'],
      [38, 'Children +2 · 38 films'],
    ] as const) {
      leaves(fake, fake.id('ar', '2026'), 'kids 7 ar', films);
      await settle();
      await press(b, 'left');
      expect(wall(b)).toEqual(['Arabic · 2026', said]);
      await press(b, 'right');
    }
    expect(label(b, 1)).toBe('Filters: children, rated 7+, in Arabic');
  });

  it('they stay from year to year and from language to language', async () => {
    const fake = answered({ start: '2026' });
    for (const [place, row] of [
      ['ar', '2025'],
      ['fr', '2025'],
    ] as const) {
      leaves(fake, fake.id(place, row), 'comedy', 9);
    }
    const b = await start(fake);
    await press(b, ...toFilters(4), 'down', 'down', 'ok', 'down');
    await rested(b);
    expect(wall(b)).toEqual(['Arabic · 2025', 'Comedy · 9 films']);
    expect(written(b)).toContain('2026');
    await press(b, 'left', 'down', 'right');
    expect(onRow(b)).toBe('2025Comedy');
    expect(wall(b)).toEqual(['French · 2025', 'Comedy · 9 films']);
  });

  it('on the first row of a language, beside its name; on the Top 500 too', async () => {
    const fake = answered({ facts: { filters: of(['comedy'], 7) } });
    leaves(fake, fake.id('ar', 'all'), 'comedy 7', 12);
    const b = await start(fake);
    await press(b, 'left');
    expect(onRow(b)).toBe('Arabic · Comedy +1All years');
    expect(label(b, 2)).toBe('Arabic · Comedy +1');
    await press(b, 'up', 'up');
    await rested(b);
    expect(onRow(b)).toBe('Top 500Comedy +1');
    expect(written(b)).toContain('ArabicAll years');
  });

  it.each([
    ['ar', of(['science-fiction'], 7, 'fr'), 'Arabic · 3 filters'],
    ['ar', of(['science-fiction']), 'Arabic · 1 filter'],
    ['ar', of([], 7), 'Arabic · Rated 7+'],
    ['ar', of([], 7, 'fr'), 'Arabic · 2 filters'],
    // A country gives up its language first.
    ['ar/egypt', of(['comedy'], 7), 'Egypt · Comedy +1'],
    ['ar/gulf', of(['drama']), 'Gulf · Drama'],
    ['all', of(['drama']), 'All languages · 1 filter'],
  ] as const)(
    'beside the name of %s no filter is cut: a number instead (%o)',
    async (place, filters, said) => {
      const b = await start(answered({ place, facts: { filters } }));
      expect(written(b)[2]).toBe(`${said}All years`);
    },
  );

  it('a genre from a row that the lists’ names make: all the years of the language', async () => {
    const fake = answered({ start: 'ramadan' });
    leaves(fake, fake.id('ar', 'all'), 'action', 4);
    const b = await start(fake);
    await press(b, 'left', ...times(20, 'up'), 'ok', 'down', 'ok');
    expect([b.focused(), onRow(b)]).toEqual(['rail', 'Arabic · ActionAll years']);
    expect(wall(b)).toEqual(['Arabic', 'Action · 4 films']);
  });

  it.each(['sub', 'dub-ar'] as const)(
    'in %s no “available in”, nor what it says, but over the Top 500, which it rules there too',
    async (place) => {
      const fake = answered({ facts: { filters: of([], null, 'ar'), availableIn: ['ar', 'fr'] } });
      leaves(fake, fake.id('ar', 'all'), 'ar', 12);
      leaves(fake, fake.id('all', 'best'), 'ar', 12);
      leaves(fake, fake.id(place, 'all'), 'ar', 12);
      const b = await start(fake);
      expect(written(b)[1]).toBe('In Arabic');
      fake.enter(place);
      await settle();
      expect(written(b)[1]).toBe('Filters');
      await press(b, 'up', 'ok');
      expect(sheet().slice(0, 2)).toEqual(['RatingAll', 'All genres (in use)']);
      b.press('back');
      await settle();
      await press(b, 'up', 'up');
      await rested(b);
      expect(written(b).slice(0, 2)).toEqual(['Top 500In Arabic', 'In Arabic']);
      await press(b, 'down', 'ok');
      expect(sheet().slice(0, 3)).toEqual(['Clear the filters', 'RatingAll', 'Available inArabic']);
      await press(b, 'up', 'ok');
      expect(fake.filtered).toEqual([of([])]);
      expect(written(b).slice(0, 2)).toEqual(['Top 500', 'Filters']);
    },
  );

  it('a language that is offered no more, chosen: it stays in the sheet, to be taken off', async () => {
    const fake = answered({ facts: { filters: of([], null, 'fr'), availableIn: [] } });
    leaves(fake, fake.id('ar', 'all'), 'fr', 12);
    const b = await start(fake);
    await press(b, ...toFilters(1), 'up');
    expect(inSheet()).toBe('Available inFrench');
    await press(b, 'ok');
    expect(fake.filtered).toEqual([of([], null, null)]);
  });

  it('another screen over it, then Back: the remote is where it was, on the row', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake);
    await press(b, ...toFilters(4));
    await b.open('/settings/languages');
    expect(sheet()).toEqual([]);
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect([b.focused(), onRow(b)]).toEqual(['rail', 'Filters']);
  });

  it('the service decides its rail anew behind the sheet: it says what it said', async () => {
    const fake = answered({ start: '2026', facts: { filters: of([], 7) } });
    leaves(fake, fake.id('ar', '2026'), '7', 12);
    const b = await start(fake);
    await press(b, ...toFilters(4));
    await whole(11);
    const said = sheet();
    fake.set({ s: 'asking' });
    await settle();
    expect(sheet()).toEqual(said);
    expect(inSheet()).toBe('All genres');
  });

  it('over Favourites: closed without a choice they stay; a choice opens what was behind them', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'action', 4);
    const b = await start(fake, {}, all);
    await press(b, 'left', ...times(6, 'up'), 'ok');
    expect(b.heading()).toBe('Favourites · 1 film');
    await press(b, 'left', 'down', 'down', 'ok');
    b.press('back');
    await settle();
    expect(onRow(b)).toBe('Favourites');
    await press(b, 'down', 'down', 'ok', 'down', 'ok');
    expect([onRow(b), b.heading()]).toEqual(['2026Action', 'Arabic · 2026 · 4 films']);
  });

  it('Series, in French: its own words; none of Movies’', async () => {
    const movies = { start: '2026' };
    const fake = answered({ ...movies, kind: 'series', facts: { availableIn: ['ar', 'fr'] } });
    leaves(fake, fake.id('ar', '2026'), 'comedy 7 ar', 2);
    const b = await start(fake, { sections: [SERIES], locale: 'fr-FR' });
    await press(b, ...toFilters(4), 'up', 'ok', 'up', 'ok');
    expect(sheet().slice(0, 4)).toEqual([
      'Note7 et plus',
      'Disponible enArabe',
      'Tous les genres (in use)',
      'Action',
    ]);
    await press(b, ...times(4, 'down'), 'ok');
    expect(onRow(b)).toBe('2026Comédie +2');
    expect(wall(b)).toEqual(['Arabe · 2026', 'Comédie, note 7+, en arabe · 2 séries']);
    expect(label(b, 1)).toBe('Filtres\u202f: comédie, note 7+, en arabe');
  });

  it('Movies and Series have their own, kept from one to the other; a new start has none', async () => {
    const fake = answered({ start: '2026' });
    const series = fakeOrigins({ kind: 'series', start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    fake.salon.setTitles(series.id('ar', '2026'), titlesOf(FILMS.slice(0, 9)));
    leaves(fake, series.id('ar', '2026'), '7', 3);
    const rails = {
      movie: fake.salon.origins?.rails.movie,
      series: series.salon.origins?.rails.series,
    };
    Object.assign(fake.salon.origins ?? {}, { rails });
    const stored = JSON.stringify({ ...localStorage });
    const b = await start(fake, { sections: [MOVIES, SERIES] });
    await press(b, ...toFilters(4), 'down', 'down', 'ok');
    expect(wall(b)).toEqual(['Arabic · 2026', 'Comedy · 38 films']);
    await b.open('/series');
    expect([written(b)[1], b.heading()]).toEqual(['Filters', 'Arabic · 2026 · 9 series']);
    await press(b, ...toFilters(4), 'up', 'ok');
    b.press('back');
    await settle();
    expect(wall(b)).toEqual(['Arabic · 2026', 'Rated 7+ · 3 series']);
    await b.open('/movies');
    expect([written(b)[1], b.heading()]).toEqual(['Comedy', 'Arabic · 2026 · 38 films']);
    await b.open('/series');
    expect([written(b)[1], b.heading()]).toEqual(['Rated 7+', 'Arabic · 2026 · 3 series']);
    expect([fake.filtered, series.filtered]).toEqual([[of(['comedy'])], [of([], 7)]]);
    // Only the service keeps them, in memory: a new start of Salon is a new service.
    expect(JSON.stringify({ ...localStorage })).toBe(stored);
  });

  it('an account joins, then leaves, while one is on: the films follow, and the remote doesn’t move', async () => {
    const fake = answered({ start: '2026', facts: { filters: of(['comedy']) } });
    const list = fake.id('ar', '2026');
    leaves(fake, list, 'comedy', 38);
    const b = await start(fake);
    await press(b, 'down', 'right');
    const asked = fake.salon.asked.length;
    for (const [films, byNames] of [
      [60, [BACKUP.id]],
      [60, []],
      [38, []],
    ] as const) {
      fake.takePart({ byNames });
      leaves(fake, list, 'comedy', films);
      await settle();
      expect([isOnPoster(b), b.index()]).toEqual([true, 7]);
      expect(b.heading()).toBe(`Arabic · 2026 · ${String(films)} films`);
      expect([written(b)[1], written(b)[5]]).toEqual(['Comedy', '2026Comedy']);
    }
    expect(fake.salon.updated).toEqual(Array(3).fill(`${list} comedy`));
    expect(fake.salon.asked).toHaveLength(asked);
    // The same with the sheet open.
    await press(b, 'left', ...toFilters(4));
    await whole(11);
    const said = sheet();
    fake.takePart({ byNames: [BACKUP.id] });
    await settle();
    expect([sheet(), inSheet()]).toEqual([said, 'Comedy']);
  });

  it('OK held is one press in the sheet: a rating moves once, and “Clear the filters” doesn’t open it again', async () => {
    const fake = answered({ start: '2026', facts: { filters: of(['comedy']) } });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    leaves(fake, fake.id('ar', '2026'), 'comedy 7', 12);
    const b = await start(fake);
    await press(b, ...toFilters(4));
    await whole(11);
    await press(b, 'up', 'up', 'up');
    await held(b);
    expect([inSheet(), fake.filtered]).toEqual(['Rating7 and more', [of(['comedy'], 7)]]);
    await press(b, 'up');
    expect(inSheet()).toBe('Clear the filters');
    await held(b);
    expect(fake.filtered.slice(1)).toEqual([of([])]);
    expect([sheet(), b.focused(), onRow(b)]).toEqual([[], 'rail', '2026']);
    expect(wall(b)).toEqual(['Arabic · 2026', '80 films']);
  });

  it('Back from a film finds the list with its filters, and the poster', async () => {
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2026'), 'comedy', 38);
    const open: ItemOpener['open'] = (pages) => pages.navigate('/settings/languages');
    const b = await start(fake, { details: { open } });
    await press(b, ...toFilters(4), 'down', 'down', 'ok', 'right', 'down', 'right');
    expect(b.index()).toBe(7);
    await press(b, 'ok');
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([true, 7, 'Arabic · 2026 · 38 films']);
    expect(written(b)[1]).toBe('Comedy');
  });

  it('OK held on a year opens them on it, a shortcut (J13); on Favourites and on the last row nothing', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered({ start: '2026' });
    leaves(fake, fake.id('ar', '2024'), 'action', 4);
    const b = await start(fake, {}, all);
    await press(b, 'left', 'down');
    b.clock.advance(600);
    // At this pace a row waits longer than OK is held, before it opens.
    await press(b, 'down');
    await held(b);
    expect(fake.held).toEqual([fake.id('ar', '2025'), fake.id('ar', '2024')]);
    expect(inSheet()).toBe('All genres');
    await press(b, 'down', 'ok');
    expect([onRow(b), b.heading()]).toEqual(['2024Action', 'Arabic · 2024 · 4 films']);
    await press(b, ...times(8, 'up'));
    expect(onRow(b)).toBe('Favourites');
    await held(b);
    expect(sheet()).toEqual([]);
  });
});

describe('nothing with the filters (B9)', () => {
  const NOTHING = 'Nothing in Arabic · 2026 with these filters.';
  const empty = async (saved: 'two' | 'one' = 'two'): Promise<{ fake: FakeOrigins; b: Browse }> => {
    const o = { start: '2026', facts: { filters: of(['horror'], 8) } };
    const { fake, b: alone } =
      saved === 'one' ? startAlone(o) : { fake: answered(o), b: undefined };
    leaves(fake, fake.id('ar', '2026'), 'horror 8', 0);
    return { fake, b: await (alone ?? start(fake)) };
  };

  it.each(['two', 'one'] as const)(
    '%s: it is said, and Right goes to the key that clears them: the open entry, whole again',
    async (saved) => {
      const { fake, b } = await empty(saved);
      expect(main(b)).toContain(NOTHING);
      expect(main(b)).not.toContain(browseEn['browse.salon.empty']);
      // One arrives on it, as on a Try again.
      expect(b.focused()).toBe('retry');
      await press(b, 'left');
      expect(onRow(b)).toBe('2026Horror +1');
      expect(wall(b)).toEqual(['Arabic · 2026', 'Horror, rated 8+ · 0 films']);
      await press(b, 'right');
      expect(b.focused()).toBe('retry');
      expect(plain(b.host.querySelector('main .is-focused')?.textContent)).toBe(
        'Clear the filters',
      );
      await press(b, 'ok');
      expect(fake.rail().filters).toEqual(of([]));
      expect([b.focused(), onRow(b), b.heading()]).toEqual([
        'rail',
        '2026',
        'Arabic · 2026 · 80 films',
      ]);
    },
  );

  it('OK held on that key clears them once, and the sheet doesn’t open', async () => {
    const { fake, b } = await empty();
    await held(b);
    expect(fake.filtered).toEqual([of([])]);
    expect([sheet(), b.focused(), onRow(b)]).toEqual([[], 'rail', '2026']);
  });

  it('the films come later than the press: the remote is on the open entry all the same', async () => {
    const { fake, b } = await empty();
    fake.salon.setTitles(fake.id('ar', '2026'), { s: 'loading' });
    await press(b, 'ok');
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
    fake.salon.setTitles(fake.id('ar', '2026'), titlesOf(FILMS));
    await settle();
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
  });

  it('the rows that they had taken away come back above it: the remote stays on the open entry', async () => {
    const fake = answered({ start: '2026', facts: { filters: of(['horror'], 8), top: null } });
    leaves(fake, fake.id('ar', '2026'), 'horror 8', 0);
    const b = await start(fake);
    const { entries, open } = fake.rail();
    fake.set({ entries: entries.filter((each) => each === open || each.row.by === 'all') });
    await settle();
    expect(written(b)).toEqual(['Horror +1', 'ArabicAll years', '2026Horror +1', WAY]);
    await press(b, 'left', 'right');
    expect(b.focused()).toBe('retry');
    await press(b, 'ok');
    expect(written(b)[3]).toBe('Best rated');
    expect([b.focused(), onRow(b)]).toEqual(['rail', '2026']);
    await rested(b);
    expect(b.heading()).toBe('Arabic · 2026 · 80 films');
  });

  it('the sentence follows: still sorting, once they are off', async () => {
    const o = { start: 'undated', facts: { isSorting: true, filters: of(['horror']) } };
    const fake = answered(o);
    leaves(fake, fake.id('ar', 'undated'), 'horror', 0);
    fake.salon.setTitles(fake.id('ar', 'undated'), titlesOf([]));
    const b = await start(fake);
    expect(main(b)).toContain('Nothing in Arabic · Year not known with these filters.');
    await press(b, 'ok');
    expect(main(b)).toContain('Your home server is still sorting.');
    expect(onRow(b)).toBe('Year not known');
  });
});

describe('the number of films (B12)', () => {
  it.each(['two', 'one'] as const)(
    '%s: the cards here, “and more” until the service says that it is a total',
    async (saved) => {
      const o = { start: '2026' };
      const { fake, b: alone } =
        saved === 'one' ? startAlone(o) : { fake: answered(o), b: undefined };
      fake.isWhole = false;
      const b = await (alone ?? start(fake));
      await press(b, 'left');
      expect(wall(b)).toEqual(['Arabic · 2026', '80 films and more']);
      expect(b.choices()?.rows.map(({ id }) => id)).toEqual([]);
      fake.isWhole = true;
      fake.set({});
      await settle();
      expect(wall(b)).toEqual(['Arabic · 2026', '80 films']);
    },
  );

  it.each([
    ['the Top 500', 'Top 500', ['up', 'up']],
    ['a language’s best', 'Arabic · Best rated', ['down']],
  ] as const)(
    '%s ends at 500 cards: a total there, also while somebody hasn’t answered',
    async (_, name, towards) => {
      const fake = answered();
      fake.isWhole = false;
      const at = fake.id(towards.length === 2 ? 'all' : 'ar', 'best');
      const cards = filmsOf(MONDAY, 500).map((item) => cardFor(item));
      fake.salon.setTitles(at, titlesOf(cards.slice(0, 499), { rest: 'coming' }));
      const b = await start(fake);
      await press(b, 'left', ...towards);
      await rested(b);
      expect(wall(b)).toEqual([name, '499 films and more']);
      sync(() => fake.salon.setTitles(at, titlesOf(cards, { rest: 'coming' })));
      await settle();
      expect(wall(b)).toEqual([name, '500 films']);
    },
  );

  it('nothing before the first ones', async () => {
    const fake = answered({ start: '2026' });
    fake.salon.setTitles(fake.id('ar', '2026'), { s: 'loading' });
    const b = await start(fake);
    expect(onRow(b)).toBe('2026');
    await rested(b);
    expect(wall(b)).toEqual(['Arabic · 2026', browseEn['browse.loading.here']]);
  });
});

describe('what is missing (B9)', () => {
  const YEAR = titlesEntry('movie/all/2026', null);
  const TODAY = railOf([YEAR, titlesEntry('movie/ar/action', 1)]);

  it('while the service asks, neither rail shows; then the one it says, in one step', async () => {
    const fake = answered({ first: { s: 'asking' }, today: TODAY });
    const b = await start(fake);
    expect(written(b)).toEqual([]);
    expect(main(b)).toContain(browseEn['browse.loading.categories']);
    expect(fake.opened).toEqual([null]);
    // Today's rail isn't even asked for.
    expect(fake.salon.asked).toEqual([]);
    fake.set({ s: 'ready', rail: fakeOrigins().rail() });
    await vi.waitFor(() => expect(written(b)[0]).toBe('Top 500'));
    await settle();
    expect([isOnPoster(b), b.index()]).toEqual([true, 0]);
    expect(fake.opened).toEqual([null]);
  });

  it('no sorted index with two accounts: today’s rail, and nothing of the other', async () => {
    const fake = answered({ first: { s: 'asking' }, today: TODAY });
    fake.salon.setTitles('movie/all/2026', titlesOf(FILMS));
    const b = await start(fake);
    fake.set({ s: 'today', isAway: false });
    await settle();
    expect(written(b)).toEqual(['Films 2026', 'ArabicAction', WAY]);
    expect(b.heading()).toBe('Films 2026 · 80 films');
    expect(isOnPoster(b)).toBe(true);
    expect(main(b)).not.toContain('The years come back');
  });

  it('this device had the years and the server is silent: today’s rail, and one line at the foot', async () => {
    const fake = answered({ first: { s: 'today', isAway: true }, today: TODAY });
    fake.salon.setTitles('movie/all/2026', titlesOf(FILMS));
    const b = await start(fake);
    expect(written(b)[0]).toBe('Films 2026');
    expect(main(b)).toContain('Your home server doesn’t answer. The years come back with it.');
  });

  it('with one account: the provider’s categories, with the same line, and no way to another list', async () => {
    const { b: starting } = startAlone(
      { first: { s: 'today', isAway: true } },
      { locale: 'fr-FR' },
    );
    const b = await starting;
    expect(written(b)).toEqual(['Category 1', 'Category 2', 'Category 3']);
    expect(b.heading()).toBe('Category 1 · 4 films');
    expect(main(b)).toContain(
      'Le serveur de la maison ne répond pas. Les années reviendront avec lui.',
    );
  });

  it('with one account whose index isn’t there: the home server hears that the section is on screen', async () => {
    const { fake, b: starting } = startAlone(
      { first: { s: 'today', isAway: false } },
      { sections: [MOVIES, SERIES] },
    );
    const b = await starting;
    expect(b.heading()).toBe('Category 1 · 4 films');
    expect(fake.salon.sections.now).toBe(1);
    await b.open('/home');
    expect(fake.salon.sections.now).toBe(0);
  });

  it('an account that is in it by the names of its lists: the foot names it', async () => {
    const b = await start(answered({ facts: { byNames: [BACKUP.id] } }));
    expect(main(b)).toContain('Not all here yet: Backup.');
  });

  it('one still sorts: said on the year not known and the language not said, and nowhere else', async () => {
    const fake = answered({ start: 'undated', facts: { isSorting: true } });
    const b = await start(fake);
    await press(b, 'left');
    expect(wall(b)).toEqual(['Arabic · Year not known', '80 films · still sorting']);
    await press(b, 'up', 'ok', 'left');
    expect(wall(b)).toEqual(['Arabic · Before 1950', '80 films']);
    await press(b, 'left', ...times(10, 'down'), 'ok');
    expect(wall(b)).toEqual(['Language not said · Before 1950', '80 films · still sorting']);
  });

  it('and nothing there yet: the whole sentence in the grid’s place, as long as the server sorts', async () => {
    const fake = answered({ start: 'undated', facts: { isSorting: true } });
    fake.salon.setTitles(fake.id('ar', 'undated'), titlesOf([]));
    fake.salon.setTitles(fake.id('ar', 'before-1950'), titlesOf([]));
    const b = await start(fake);
    const SORTING =
      'Your home server is still sorting. These films will find their place in the coming days.';
    expect(main(b)).toContain(SORTING);
    fake.set({ isSorting: false });
    await settle();
    expect(main(b)).not.toContain(SORTING);
    expect(main(b)).toContain(browseEn['browse.salon.empty']);
    fake.set({ isSorting: true });
    await press(b, 'up');
    await rested(b);
    expect(b.heading()).toBe('Arabic · Before 1950 · 0 films');
    expect(main(b)).toContain(browseEn['browse.salon.empty']);
  });

  it('the server went away: the rail stays, an entry that isn’t loaded says it, and Try again asks', async () => {
    const fake = answered({ start: '2025' });
    const b = await start(fake);
    fake.set({ isAway: true });
    fake.salon.setTitles(fake.id('ar', '2024'), {
      s: 'failed',
      accountId: MONDAY.id,
      error: appError('COMPANION_UNAVAILABLE', 'search'),
    });
    await press(b, 'left', 'down');
    await rested(b);
    expect(main(b)).toContain('Couldn’t load Arabic · 2024');
    // The other years are the home server's too: not "The others still work".
    expect(main(b)).toContain('Your home server doesn’t answer, and it alone can make this list.');
    expect(main(b)).not.toContain('others');
    await press(b, 'right', 'ok');
    expect(fake.retried.times).toBe(1);
    expect(fake.salon.retryTitles).toHaveBeenCalledOnce();
    await press(b, 'left', 'up', 'right');
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'Arabic · 2025 · 80 films']);
  });

  it('OK on the row of an entry that failed is a Try again; on one that is there it isn’t', async () => {
    const fake = answered({ start: '2025' });
    const b = await start(fake);
    await press(b, 'left', 'ok');
    expect(fake.salon.retryTitles).not.toHaveBeenCalled();
    fake.salon.setTitles(fake.id('ar', '2024'), {
      s: 'failed',
      accountId: MONDAY.id,
      error: appError('PROVIDER_UNREACHABLE', 'load-category'),
    });
    // The first OK went into its films.
    expect(isOnPoster(b)).toBe(true);
    await press(b, 'left', 'down');
    await rested(b);
    await press(b, 'ok');
    expect(fake.salon.retryTitles).toHaveBeenCalledOnce();
    expect(onRow(b)).toBe('2024');
  });

  it('a row whose lists come later: its cards are given them, nothing is opened again', async () => {
    const fake = answered({ start: 'ramadan' });
    const b = await start(fake);
    await press(b, 'right');
    const asked = [...fake.salon.asked];
    const { open, entries } = fake.rail();
    const now = { ...open, opens: { ...open.opens } };
    fake.set({ open: now, entries: entries.map((each) => (each === open ? now : each)) });
    await settle();
    expect(fake.salon.updated).toEqual([fake.id('ar', 'ramadan')]);
    expect(fake.salon.asked).toEqual(asked);
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([
      true,
      1,
      'Arabic · Ramadan · 80 films',
    ]);
  });

  it('a row of the lists’ names that couldn’t be asked for: Try again asks for the rail and for the cards', async () => {
    const fake = answered({ start: '2027' });
    const b = await start(fake);
    fake.salon.setTitles(fake.id('ar', 'ramadan'), {
      s: 'failed',
      accountId: MONDAY.id,
      error: appError('PROVIDER_UNREACHABLE', 'load-category'),
    });
    await press(b, 'left', ...times(ROWS.findIndex(({ by }) => by === 'theme') - 2, 'down'));
    await rested(b);
    expect(main(b)).toContain('Couldn’t load Arabic · Ramadan');
    expect(fake.retried.times).toBe(0);
    await press(b, 'right', 'ok');
    expect(fake.retried.times).toBe(1);
    expect(fake.salon.retryTitles).toHaveBeenCalledOnce();
  });

  it('more than the device holds: under all years the last line says where the rest is, elsewhere as today', async () => {
    const fake = answered();
    const over = titlesOf(FILMS, { rest: 'over' });
    fake.salon.setTitles(fake.id('ar', 'all'), over);
    fake.salon.setTitles(fake.id('ar', '2027'), over);
    fake.isWhole = false;
    const b = await start(fake);
    expect(main(b)).toContain('The older ones are under their years.');
    await press(b, 'left', 'down', 'down', 'right');
    expect(main(b)).not.toContain('The older ones are under their years.');
  });
});

describe('the providers’ categories, one step away', () => {
  it.each(['two', 'one'] as const)(
    '%s: OK alone opens them, and the way back finds the place',
    async (saved) => {
      const { fake, b: alone } =
        saved === 'one' ? startAlone() : { fake: answered(), b: undefined };
      const b = await (alone ?? start(fake));
      await press(b, 'left', 'left', 'down', 'right', ...times(40, 'down'));
      await rested(b);
      expect(wall(b)).toEqual([WAY, liveEn['live.salon.way']]);
      await press(b, 'ok');
      expect(written(b)[0]).toBe(BACK);
      expect(written(b)[1]).toBe(saved === 'one' ? 'Category 1' : 'Westerns');
      expect(isOnPoster(b)).toBe(true);
      // Nothing of the rail is asked for meanwhile.
      expect(fake.visits.now).toBe(0);
      await press(b, 'left', 'up', 'ok');
      expect(b.heading()).toBe('French · 80 films');
      expect(isOnPoster(b)).toBe(true);
      expect(fake.opened).toEqual([null, fake.id('fr', 'all')]);
    },
  );
});

describe('leaving and coming back', () => {
  const opens = (): ItemOpener['open'] => (pages) => pages.navigate('/settings/languages');

  it.each(['two', 'one'] as const)(
    '%s: Back from a film finds the country, the year and the poster',
    async (saved) => {
      const details = { open: opens() };
      const o = { start: '2026' };
      const { fake, b: alone } =
        saved === 'one' ? startAlone(o, { details }) : { fake: answered(o), b: undefined };
      const b = await (alone ?? start(fake, { details }));
      await press(b, 'left', 'left', 'ok', 'ok', 'right', 'down', 'right');
      const at = [b.focused(), b.index(), b.heading()];
      expect(at.slice(1)).toEqual([7, 'Arabic · Egypt · 2026 · 80 films']);
      await press(b, 'ok');
      expect(fake.visits.now).toBe(0);
      sync(() => void b.shell.context.navigation.back());
      await settle();
      expect([b.focused(), b.index(), b.heading()]).toEqual(at);
      expect(fake.opened).toEqual([null, fake.id('ar/egypt', '2026')]);
      expect(fake.visits.now).toBe(1);
    },
  );

  it('the same while the service asks again: the poster has the remote once it is there', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake, { details: { open: opens() } });
    await press(b, 'down', 'right');
    const at = [b.focused(), b.index(), b.heading()];
    await press(b, 'ok');
    fake.set({ s: 'asking' });
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect(written(b)).toEqual([]);
    fake.set({ s: 'ready', rail: fakeOrigins({ start: '2026' }).rail() });
    await settle();
    expect([b.focused(), b.index(), b.heading()]).toEqual(at);
  });

  it('one account that has a film in HD and in 4K, one card: OK opens one of them, and Back finds the card', async () => {
    const copy = (n: number, quality: string) =>
      favourite(MONDAY, sharedFilm(MONDAY, n, { name: `Shared 90 (2021) ${quality}` }));
    const twice = { key: 'twice', sources: [copy(90, 'HD'), copy(91, '4K')] } as const;
    const open = vi.fn<ItemOpener['open']>((pages) => pages.navigate('/settings/languages'));
    const { fake, b: starting } = startAlone({ start: 'best' }, { details: { open } });
    const others = filmsOf(MONDAY, 20).map((item) => cardFor(item));
    fake.salon.setTitles(
      fake.id('ar', 'best'),
      titlesOf([...others.slice(0, 8), twice, ...others.slice(8)]),
    );
    const b = await starting;
    await press(b, 'down', 'right', 'right');
    expect(b.index()).toBe(8);
    await press(b, 'ok');
    expect(open).toHaveBeenCalledOnce();
    const [, item, , list] = open.mock.lastCall ?? [];
    expect(item?.name).toBe('Shared 90 (2021) 4K');
    // Previous and Next film go by the cards: this one is there once.
    expect([list?.index, list?.entries.length]).toEqual([8, 21]);
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([
      true,
      8,
      'Arabic · Best rated · 21 films',
    ]);
  });

  it('from a favourite: Favourites again, and the language that was behind them', async () => {
    const all = accounts();
    all.stars.set([starsOf(favourite(MONDAY, sharedFilm(MONDAY, 5)))]);
    const fake = answered({ start: '2026' });
    const b = await start(fake, { details: { open: opens() } }, all);
    await press(b, 'left', 'left', 'down', 'ok', ...times(6, 'up'), 'right');
    expect(b.heading()).toBe('Favourites · 1 film');
    await press(b, 'ok');
    sync(() => void b.shell.context.navigation.back());
    await settle();
    expect([isOnPoster(b), b.heading()]).toEqual([true, 'Favourites · 1 film']);
    expect(fake.rail().place).toBe('fr');
  });

  it('Back to another language than the one that is open since: that one again, its year and its poster', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake, {
      sections: [MOVIES],
      root: '/movies',
      details: { open: opens() },
    });
    await press(b, 'right', 'ok');
    // From the film's page to a category's own address, over it: the same rail, and another language there.
    await b.open('/movies/c/100');
    while (isOnPoster(b)) await press(b, 'left');
    await press(b, 'left', 'down', 'right');
    expect(b.heading()).toBe('French · 2026 · 80 films');
    const back = async (): Promise<void> => {
      sync(() => void b.shell.context.navigation.back());
      await settle();
    };
    await back();
    await back();
    expect([isOnPoster(b), b.index(), b.heading()]).toEqual([true, 1, 'Arabic · 2026 · 80 films']);
  });

  it('another section and back: where it was left; another choice of accounts: from the start', async () => {
    const fake = answered({ start: '2026' });
    const b = await start(fake, { sections: [MOVIES], root: '/movies' });
    await press(b, 'left', 'left', 'down', 'down', 'right', 'right');
    expect(b.heading()).toBe('English · 2026 · 80 films');
    await b.open('/settings/languages');
    await b.open('/movies');
    expect(b.heading()).toBe('English · 2026 · 80 films');
    expect(fake.opened[fake.opened.length - 1]).toBe(fake.id('en', '2026'));
  });
});

describe('who has it', () => {
  it.each(['desktop', 'touch'] as const)(
    'not the %s yet: today’s rail, whole, and the service isn’t asked',
    async (uiMode) => {
      const today = railOf([titlesEntry('movie/all/2026', null)]);
      const fake = answered({ today });
      fake.salon.setTitles('movie/all/2026', titlesOf(FILMS));
      const b = await start(fake, { uiMode });
      expect(b.heading()).toBe('Films 2026 · 80 films');
      expect(fake.opened).toEqual([]);
    },
  );

  it.each(['desktop', 'touch'] as const)(
    'with one account on the %s: the provider’s',
    async (uiMode) => {
      const { fake, b: starting } = startAlone({}, { uiMode });
      const b = await starting;
      expect(b.heading()).toBe('Category 1 · 4 films');
      expect(main(b)).not.toContain(BACK);
      expect(fake.opened).toEqual([]);
    },
  );

  it('with one account the TV alone asks for it, and again at each opening until it is there', async () => {
    const { salon } = answered({ across: together({ accounts: [MONDAY] }) });
    const ask = vi.fn<(alsoForOne?: boolean) => Promise<typeof salon | null>>();
    ask.mockResolvedValue(null);
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(3)));
    catalogue.items.mockResolvedValue(cached(films(4)));
    const b = await startBrowse({
      uiMode: 'tv',
      catalogue,
      salon: ask,
      sections: [MOVIES, SERIES],
    });
    expect(ask.mock.calls).toEqual([[true]]);
    expect(b.heading()).toBe('Category 1 · 4 films');
    // The home server has sorted them since.
    ask.mockResolvedValue(salon);
    await b.open('/series');
    await b.open('/movies');
    expect(b.heading()).toBe('Arabic · 80 films');
  });

  it('the household starts with the providers’ list: the rail is a step away', async () => {
    const fake = answered();
    fake.salon.view.mockReturnValue('provider');
    const b = await start(fake);
    expect(written(b).slice(0, 2)).toEqual([BACK, 'Westerns']);
    expect(fake.opened).toEqual([]);
    await press(b, 'left', 'up', 'ok');
    expect(b.heading()).toBe('Arabic · 80 films');
  });
});
