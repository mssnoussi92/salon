// The rail of films and series by language and by year (US-74; ADR-0024 §2, §6.1; 05 §4.7.1), over
// invented accounts and indexes. B1 to B12 are the brief's (docs/briefs/CMP-08.md).
import { afterEach, describe, expect, it } from 'vitest';
import { closeTitles, films, passing, type Panel } from '../titles.test-support.ts';
import { ORIGIN_LIMITS } from './origin-rails.ts';
import {
  BY_ORIGIN,
  closeOrigins,
  filmOf,
  numbersOf,
  openIn,
  railIn,
  rowsIn,
  setupOrigins,
  watchRail,
} from './origins.test-support.ts';
import { NO_FILTERS } from './places.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

/** Films of each language, of some years. */
const MANY: Panel = {
  'AR | FILMS': [
    filmOf(1, 2026, 'egypt', { score: 812, genre: 'comedy' }),
    filmOf(2, 2024, 'egypt'),
    filmOf(3, 1994, 'egypt', { genre: 'comedy' }),
    filmOf(4, 2026, 'tunisia'),
    filmOf(5, 1948, 'ar'),
    filmOf(6, null, 'ar'),
  ],
  'FR | FILMS': [filmOf(11, 2026, 'fr', { score: 640 }), filmOf(12, 2025, 'fr')],
  'EN | FILMS': [
    filmOf(21, 2025, 'en'),
    filmOf(22, 1987, 'en', { genre: 'comedy' }),
    filmOf(31, 2024, 'turkish'),
  ],
  'EN | VOSTFR': [filmOf(41, 2023, 'en')],
  'TR | DUBBED AR': [filmOf(51, 2022, 'turkish')],
};

describe('the rail', () => {
  it('has the rows of 05 §4.7.1 in their order, of the household’s first language (B1)', async () => {
    const { open } = await setupOrigins({ 1: MANY });
    const visit = await open();
    expect(rowsIn(visit)).toEqual([
      'all',
      'best',
      '2026',
      '2024',
      '1990-1999',
      'before-1950',
      'undated',
    ]);
    expect(openIn(visit)).toBe('ar/all');
    expect(railIn(visit).places).toEqual([
      ...['all', 'ar', 'ar/egypt', 'ar/tunisia', 'fr', 'en', 'turkish', 'sub', 'dub-ar'],
    ]);
    expect(railIn(visit)).toMatchObject({ isAsking: false, isSorting: false, isAway: false });
  });

  it('a country has its own years, and "All languages" the Top 500 and no Best rated (B1)', async () => {
    const { open } = await setupOrigins({ 1: MANY });
    const visit = await open();
    visit.enter('ar/egypt');
    expect(rowsIn(visit)).toEqual(['all', 'best', '2026', '2024', '1990-1999']);
    visit.enter('all');
    expect(rowsIn(visit)).not.toContain('best');
    expect(railIn(visit).top?.id).toBe('movie/from/all/best');
    expect(railIn(visit).top?.opens).toMatchObject({ where: {}, from: { order: 'top' } });
  });

  it('a place opens on the same year when it has it, else on All years (B2)', async () => {
    const { open } = await setupOrigins({ 1: MANY });
    const visit = await open();
    visit.hold('movie/from/ar/2024');
    visit.enter('turkish');
    expect(openIn(visit)).toBe('turkish/2024');
    visit.enter('fr');
    expect(openIn(visit)).toBe('fr/all');
    // The best of a language, and the Top 500: one row.
    visit.hold('movie/from/fr/best');
    visit.enter('all');
    expect(openIn(visit)).toBe('all/best');
    expect(railIn(visit).open).toBe(railIn(visit).top);
  });

  it('the years of Subtitled and Dubbed are asked for when one opens them (B3)', async () => {
    const { t, open, askedShelves, shelfQuestions } = await setupOrigins({ 1: MANY });
    const visit = await open('movie/from/en/2023');
    expect(askedShelves()).toEqual([1]);
    visit.enter('sub');
    expect(rowsIn(visit)).toEqual(['all']);
    expect(railIn(visit)).toMatchObject({ isAsking: true, place: 'sub', availableIn: [] });
    await passing(t, 100);
    expect(shelfQuestions[shelfQuestions.length - 1]?.request.where).toEqual({
      languages: ['sub'],
    });
    expect(askedShelves()).toEqual([1]);
    expect(rowsIn(visit)).toEqual(['all', '2023']);
    expect(openIn(visit)).toBe('sub/all');
    // Known now: on the same year, and with no question.
    visit.enter('en');
    visit.hold('movie/from/en/2023');
    visit.enter('sub');
    expect(openIn(visit)).toBe('sub/2023');
    await passing(t, 1_000);
    expect(askedShelves()).toEqual([]);
  });

  it('opens where one left, and elsewhere when that has no title any more', async () => {
    const { origins, t } = await setupOrigins({ 1: MANY });
    const at = async (id: string): Promise<string> => {
      const visit = origins.movie.open(id);
      await passing(t, 1_000);
      const open = openIn(visit);
      visit.close();
      return open;
    };
    expect(await at('movie/from/ar/egypt/1990-1999')).toBe('ar/egypt/1990-1999');
    expect(await at('movie/from/all/best')).toBe('all/best');
    expect(await at('movie/from/ar/2023')).toBe('ar/all');
    expect(await at('movie/from/spanish/2023')).toBe('ar/all');
    expect(await at('movie/fr/action')).toBe('ar/all');
  });

  it('opens on the first of the household’s languages that has a title', async () => {
    const { open } = await setupOrigins({ 1: { 'FR | FILMS': [filmOf(1, 2026, 'fr')] } });
    const visit = await open();
    expect(openIn(visit)).toBe('fr/all');
    expect(railIn(visit).top).toBeNull();
  });

  it('what only the names of lists say stands at the end, and not in a country', async () => {
    const { open } = await setupOrigins({
      1: {
        'AR | FILMS': [filmOf(1, 2026, 'egypt')],
        'AR | CONCERTS': [filmOf(2, 2026, 'egypt')],
        'FR | 4K UHD': [filmOf(3, 2025, 'fr')],
      },
    });
    const visit = await open();
    expect(rowsIn(visit)).toEqual(['all', '2026', 'music']);
    expect(railIn(visit).entries[2]?.opens.category.id).toBe('movie/ar/music');
    visit.enter('ar/egypt');
    expect(rowsIn(visit)).toEqual(['all', '2026']);
    visit.enter('all');
    expect(rowsIn(visit)).toEqual(['all', '2026', '2025', 'uhd', 'music']);
  });
});

describe('the filters', () => {
  it('rule the whole rail and stay from place to place, one kind each (B7)', async () => {
    const { t, open, origins, start } = await setupOrigins({ 1: MANY });
    const visit = await open();
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 500);
    expect(rowsIn(visit)).toEqual(['all', 'best', '2026', '1990-1999']);
    expect(railIn(visit).places).toEqual(['all', 'ar', 'ar/egypt', 'en']);
    visit.enter('en');
    expect(rowsIn(visit)).toEqual(['all', '1980-1989']);
    expect(railIn(visit).entries[1]?.opens.where).toEqual({
      genres: ['comedy'],
      origins: ['en'],
      yearFrom: 1980,
      yearTo: 1989,
    });
    visit.close();
    // The section again: they are still on. Series has its own, and so has a new start.
    const back = await open();
    expect(railIn(back).filters.genres).toEqual(['comedy']);
    expect(rowsIn(back)).toEqual(['all', 'best', '2026', '1990-1999']);
    for (const rails of [origins.series, start('movie')]) {
      const other = rails.open();
      await passing(t, 1_000);
      expect(railIn(other).filters).toEqual(NO_FILTERS);
    }
  });

  it('a change asks each index once, and keeps the rows until all have answered (B8)', async () => {
    const { t, open, answer, askedShelves } = await setupOrigins({
      1: MANY,
      2: { 'AR | CINEMA': [filmOf(61, 2023, 'egypt', { genre: 'comedy' })] },
    });
    const visit = await open();
    visit.hold('movie/from/ar/2024');
    askedShelves();
    answer.ms = (n) => (n === 1 ? 100 : 600);
    const rows = rowsIn(visit);
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    expect(railIn(visit).isAsking).toBe(true);
    await passing(t, 500);
    expect(rowsIn(visit)).toEqual(rows);
    await passing(t, 300);
    // The open row stays, and says that it has nothing.
    expect(rowsIn(visit)).toEqual(['all', 'best', '2026', '2024!', '2023', '1990-1999']);
    expect(openIn(visit)).toBe('ar/2024!');
    expect(railIn(visit).isAsking).toBe(false);
    expect(askedShelves()).toEqual([1, 2]);
    visit.hold('movie/from/ar/all');
    expect(rowsIn(visit)).not.toContain('2024');
  });

  it('the lists’ own rows leave with a filter, and "Available in" offers what has a title', async () => {
    const { t, open } = await setupOrigins({
      1: {
        'AR | CONCERTS': [filmOf(1, 2026, 'egypt')],
        'TR | DUBBED AR': [filmOf(2, 2024, 'turkish')],
      },
    });
    const visit = await open();
    expect(railIn(visit).availableIn).toEqual(['ar']);
    visit.hold('movie/from/ar/music');
    visit.filter({ ...NO_FILTERS, availableIn: 'ar' });
    expect(openIn(visit)).toBe('ar/all');
    await passing(t, 500);
    expect(rowsIn(visit)).toEqual(['all', '2026']);
    expect(railIn(visit).places).toContain('turkish');
    expect(railIn(visit).open.opens.where).toEqual({
      languages: ['ar', 'dub-ar'],
      origins: ['ar'],
    });
  });
});

describe('which rail', () => {
  const films26: Panel = { 'FR | FILMS 2026': films(1, 2) };

  it('is today’s without the flag, and this device forgets that it had the years', async () => {
    const { origins, hadYears } = await setupOrigins(
      { 1: MANY },
      {
        had: true,
        capabilities: { ...BY_ORIGIN, features: { ...BY_ORIGIN.features, titleOrigins: false } },
      },
    );
    const visit = origins.movie.open();
    expect(visit.state.get()).toEqual({ s: 'today', isAway: false });
    expect(hadYears.get()).toBe(false);
  });

  it('is today’s when nothing is sorted, and no index is waited for the next time', async () => {
    const { t, open, origins, hadYears, askedShelves } = await setupOrigins(
      { 1: MANY },
      { sorted: [], had: true },
    );
    const visit = await open();
    expect(visit.state.get()).toEqual({ s: 'today', isAway: false });
    expect(hadYears.get()).toBe(false);
    visit.close();
    askedShelves();
    const again = origins.movie.open();
    expect(again.state.get().s).toBe('today');
    await passing(t, 500);
    expect(askedShelves()).toEqual([1]);
  });

  it('is this one with one sorted of two: the other by the names of its lists (B9)', async () => {
    const { t, open, names } = await setupOrigins({ 1: MANY, 2: films26 }, { sorted: [1] });
    const visit = await open();
    // Its index has answered: it is only not sorted yet.
    expect(railIn(visit)).toMatchObject({ isSorting: true, byNames: [] });
    expect(names.loads).toBe(0);
    expect(numbersOf(t, railIn(visit).byNames)).toEqual([]);
  });

  it('an account without an index, and one whose index says 404, join by their lists (B9)', async () => {
    const { t, open, answer, askedShelves } = await setupOrigins(
      { 1: MANY, 2: { 'AR | EGYPT 2019': films(1, 2) }, 3: films26 },
      { indexed: [1, 2] },
    );
    answer.status = (n) => (n === 2 ? 404 : undefined);
    const visit = await open();
    expect(rowsIn(visit)).toContain('2010-2019');
    expect(numbersOf(t, railIn(visit).byNames)).toEqual([2, 3]);
    const entry = railIn(visit).entries.find(({ id }) => id.endsWith('2010-2019'));
    expect(entry?.opens.lists?.members.map(({ accountId }) => t.number(accountId))).toEqual([2]);
    expect(entry?.opens.where).toEqual({ origins: ['ar'], yearFrom: 2010, yearTo: 2019 });
    // A 404 isn't asked again, and nothing without a list of its own has one.
    expect(railIn(visit).entries[1]?.opens.lists).toBeNull();
    askedShelves();
    visit.filter({ ...NO_FILTERS, ratingMin: 7 });
    await passing(t, 500);
    expect(askedShelves()).toEqual([1]);
  });

  it('a silent index joins by its lists after 3 s, and moves nothing (B9)', async () => {
    const { t, open, answer } = await setupOrigins({
      1: MANY,
      2: { 'AR | EGYPT 2019': films(1, 2) },
    });
    answer.ms = (n) => (n === 2 ? 60_000 : 20);
    const visit = await open();
    visit.hold('movie/from/ar/2024');
    expect(railIn(visit)).toMatchObject({ isAsking: true, byNames: [] });
    const seen = watchRail(visit);
    await passing(t, 2_500);
    expect(railIn(visit).isAsking).toBe(false);
    expect(rowsIn(visit)).toContain('2010-2019');
    expect(numbersOf(t, railIn(visit).byNames)).toEqual([2]);
    expect(seen.every(({ open: { id } }) => id === 'movie/from/ar/2024')).toBe(true);
  });

  it('a slow server: today’s after 1 s, this one at the next opening (the first ever)', async () => {
    const { t, origins, answer, hadYears } = await setupOrigins({ 1: MANY });
    answer.ms = () => 1_500;
    const visit = origins.movie.open();
    await passing(t, ORIGIN_LIMITS.firstAskingMs - 100);
    expect(visit.state.get()).toEqual({ s: 'asking' });
    await passing(t, 1_500);
    expect(visit.state.get()).toEqual({ s: 'today', isAway: false });
    visit.close();
    expect(hadYears.get()).toBe(true);
    const again = origins.movie.open();
    expect(rowsIn(again)).toContain('1990-1999');
  });

  it('a silent server on a device that had the years: today’s after 3 s, which says so (B9)', async () => {
    const { t, origins, answer, hadYears } = await setupOrigins({ 1: MANY }, { had: true });
    answer.ms = () => 60_000;
    const visit = origins.movie.open();
    await passing(t, ORIGIN_LIMITS.askingMs - 100);
    expect(visit.state.get().s).toBe('asking');
    await passing(t, 500);
    expect(visit.state.get()).toEqual({ s: 'today', isAway: true });
    visit.close();
    // The next time it isn't waited for so long, and the years are back with it.
    const again = origins.movie.open();
    await passing(t, ORIGIN_LIMITS.firstAskingMs);
    expect(again.state.get()).toEqual({ s: 'today', isAway: true });
    again.close();
    expect(hadYears.get()).toBe(true);
    answer.ms = () => 20;
    const back = origins.movie.open();
    await passing(t, 500);
    expect(railIn(back).isAway).toBe(false);
  });

  it('asks what the home server offers when nobody knows, and waits on a device that had the years', async () => {
    const first = await setupOrigins({ 1: MANY }, { capabilities: null });
    const visit = first.origins.movie.open();
    expect(visit.state.get()).toEqual({ s: 'today', isAway: false });
    expect(first.home.asks).toBe(1);
    visit.close();
    await passing(first.t, 0);
    const again = await first.open();
    expect(again.state.get().s).toBe('ready');
    closeOrigins();
    closeTitles();

    const other = await setupOrigins({ 1: MANY }, { capabilities: null, had: true });
    expect((await other.open()).state.get().s).toBe('ready');
    closeOrigins();
    closeTitles();

    const away = await setupOrigins({ 1: MANY }, { capabilities: null, had: true });
    away.home.answers = false;
    const lost = await away.open(undefined, 100);
    expect(lost.state.get()).toEqual({ s: 'today', isAway: true });
  });

  it('the server lost while the rail is open: the rail stays, and is asked again at will (B9)', async () => {
    const { t, open, answer } = await setupOrigins({ 1: MANY });
    const visit = await open();
    const rows = rowsIn(visit);
    answer.ms = () => 60_000;
    visit.filter({ ...NO_FILTERS, ratingMin: 7 });
    await passing(t, 3_500);
    expect(rowsIn(visit)).toEqual(rows);
    expect(railIn(visit)).toMatchObject({ isAway: true, isAsking: false, byNames: [] });
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 500);
    expect(railIn(visit).isAway).toBe(false);
    expect(rowsIn(visit)).toEqual(['all!']);
  });

  it('with one saved account, and with one chosen of several', async () => {
    const { t, open, askedShelves } = await setupOrigins({
      1: MANY,
      2: { 'AR | CINEMA': [filmOf(61, 2023, 'egypt')] },
    });
    const visit = await open();
    expect(askedShelves()).toEqual([1, 2]);
    expect(rowsIn(visit)).toContain('2023');
    await t.view.chooseAccount(t.id(1));
    await passing(t, 1_000);
    expect(rowsIn(visit)).not.toContain('2023');
    visit.close();
  });
});

describe('the questions', () => {
  const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8];
  const panels = (of: readonly number[], panel: (n: number) => Panel): Record<number, Panel> =>
    Object.fromEntries(of.map((n) => [n, panel(n)]));

  it('are four at most on their way, over all the accounts', async () => {
    const { t, open, answer, askedShelves } = await setupOrigins(
      panels(EIGHT, (n) => ({ [`AR | FILMS ${String(n)}`]: [filmOf(n, 2020 + (n % 5), 'ar')] })),
    );
    answer.ms = () => 300;
    const visit = await open(undefined, 200);
    expect(askedShelves()).toHaveLength(4);
    await passing(t, 200);
    expect(askedShelves()).toHaveLength(4);
    // What comes later adds rows and moves none.
    const seen = watchRail(visit);
    await passing(t, 1_000);
    expect(railIn(visit).isAsking).toBe(false);
    for (const [at, { entries }] of seen.entries()) {
      const next = seen[at + 1]?.entries.map(({ id }) => id) ?? entries.map(({ id }) => id);
      const kept = next.filter((id) => entries.some((one) => one.id === id));
      expect(kept).toEqual(entries.map(({ id }) => id));
    }
  });

  it('are one for the accounts of the same lists, once that is known', async () => {
    const { t, open, askedShelves, origins } = await setupOrigins(
      panels([1, 2, 3], () => MANY),
      { servers: { 2: 1, 3: 1 } },
    );
    const visit = await open();
    expect(askedShelves()).toEqual([1, 2, 3]);
    visit.enter('sub');
    await passing(t, 500);
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 500);
    // One for the whole rail, and one for the place by language that is open.
    expect(askedShelves()).toEqual([1, 1, 1]);
    visit.close();
    origins.movie.open();
    await passing(t, 500);
    expect(askedShelves()).toEqual([1]);
  });

  it('are asked again behind a rail that is known, and a new answer is for the next opening', async () => {
    const { t, open, origins, panels: now, askedShelves } = await setupOrigins({ 1: MANY });
    (await open()).close();
    now[1] = { ...MANY, 'FR | FILMS': [filmOf(11, 2021, 'fr')] };
    askedShelves();
    const visit = origins.movie.open('movie/from/fr/all');
    expect(rowsIn(visit)).toEqual(['all', 'best', '2026', '2025']);
    await passing(t, 1_000);
    expect(askedShelves()).toEqual([1]);
    expect(rowsIn(visit)).toEqual(['all', 'best', '2026', '2025']);
    visit.close();
    expect(rowsIn(origins.movie.open('movie/from/fr/all'))).toEqual(['all', '2021']);
  });

  it('leave out what the household hides, and are asked again when that changes', async () => {
    const { t, open, rails, shelfQuestions, askedShelves } = await setupOrigins({
      1: MANY,
      2: { 'AR | CINEMA': [filmOf(61, 2023, 'egypt')] },
    });
    const visit = await open();
    expect(rowsIn(visit)).toContain('2023');
    askedShelves();
    const [cinema] = rails.movie.categories(t.id(2));
    if (cinema === undefined) throw new Error('no list');
    await t.choices.of(t.key(2)).setOverride('movie', cinema, 'hide');
    await passing(t, 1_000);
    expect(shelfQuestions).toEqual([
      expect.objectContaining({
        n: 2,
        request: {
          ...{ kind: 'movie', where: {}, excludeCategoryIds: ['1'], includeAdultItems: false },
        },
      }),
    ]);
    expect(rowsIn(visit)).not.toContain('2023');
  });

  it('have the adult lists and the marked titles in the adult entry alone', async () => {
    const { t, open } = await setupOrigins({
      1: {
        'FR | FILMS': [filmOf(1, 2026, 'fr'), filmOf(2, 1999, 'fr', { adult: true })],
        'XXX | FILMS': [filmOf(3, 1988, 'fr')],
      },
    });
    const visit = await open();
    expect(rowsIn(visit)).toEqual(['all', '2026']);
    await t.choices.of(t.key(1)).setShowAdult(true);
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', 'adult']);
    visit.enter('all');
    expect(rowsIn(visit)).toEqual(['all', '2026', 'adult']);
  });

  it('say no number of the home server’s, and nothing but a yes or no is kept (B11, B12)', async () => {
    const { open, t, hadYears } = await setupOrigins({
      1: {
        'AR | FILMS': Array.from({ length: 937 }, (_, n) =>
          filmOf(n + 1, 2026, 'egypt', { score: 811 }),
        ),
      },
    });
    const visit = await open();
    const said = JSON.stringify(visit.state.get());
    expect(said).not.toContain('937');
    expect(said).not.toContain('811');
    expect(hadYears.get()).toBe(true);
    expect(JSON.stringify(t.log.lines)).not.toMatch(/egypt|937|movie\/from/);
  });
});

it('twenty accounts, ten of them by the names of their lists: one question an index, one drawing each', async () => {
  const twenty = Array.from({ length: 20 }, (_, n) => n + 1);
  const made = ['egypt', 'tunisia', 'ar', 'fr', 'en', 'turkish', 'nobody'] as const;
  const listsOf = (n: number): Panel =>
    Object.fromEntries(
      Array.from({ length: 30 }, (_, list) => [
        `${['AR', 'FR', 'EN'][list % 3] ?? ''} | LIST ${String(n)} ${String(1990 + list)}`,
        [filmOf(list + 1, 1990 + list, made[list % 7] ?? 'ar')],
      ]),
    );
  const s = await setupOrigins(Object.fromEntries(twenty.map((n) => [n, listsOf(n)])), {
    indexed: twenty.filter((n) => n % 2 === 0),
  });
  const visit = s.origins.movie.open();
  const seen = watchRail(visit);
  await passing(s.t, 3_000);
  expect(railIn(visit)).toMatchObject({ isAsking: false, isAway: false });
  expect(railIn(visit).byNames).toHaveLength(10);
  expect(s.askedShelves().sort((a, b) => a - b)).toEqual(twenty.filter((n) => n % 2 === 0));
  expect(seen.length).toBeLessThan(10);
});
