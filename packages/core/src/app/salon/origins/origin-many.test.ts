// A household with many accounts going through the rows by language and by year (US-74; ADR-0024 §6.1):
// who is asked about a row, and what the cards do when the home server has been asked too often.
// Invented accounts and indexes only.
import { afterEach, describe, expect, it } from 'vitest';
import {
  asked,
  cardsNow,
  closeTitles,
  moved,
  passing,
  readyIn,
  watch,
  type Panel,
  type Title,
} from '../titles.test-support.ts';
import type { SalonEntryVisit } from '../types.ts';
import { cardsOf } from './cards-of.ts';
import {
  closeOrigins,
  filmOf,
  openIn,
  railIn,
  setupOrigins,
  showCards,
  type MADE,
} from './origins.test-support.ts';
import { NO_FILTERS } from './places.ts';
import type { OriginRailVisit } from './types.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

const YEAR = 'movie/from/ar/2026';
const idsOf = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, at) => from + at);
const egyptian = (from: number, count: number, added = 1_000): Title[] =>
  idsOf(from, count).map((id, at) => filmOf(id, 2026, 'egypt', { added: added - at }));

describe('an index that has nothing in a row', () => {
  const PANELS: Record<number, Panel> = {
    1: { 'AR | FILMS': [filmOf(1, 2026, 'egypt', { score: 800 }), filmOf(2, 1994, 'egypt')] },
    2: { 'AR | CINEMA': [filmOf(3, 2025, 'tunisia'), filmOf(4, null, 'ar')] },
    3: { 'FR | CINEMA': [filmOf(5, 2026, 'fr', { score: 700 }), filmOf(6, 1940, 'fr')] },
  };

  it.each([
    [YEAR, [1]],
    ['movie/from/ar/2025', [2]],
    ['movie/from/ar/1990-1999', [1]],
    ['movie/from/ar/undated', [2]],
    ['movie/from/ar/all', [1, 2]],
    ['movie/from/ar/tunisia/all', [2]],
    ['movie/from/ar/best', [1]],
    ['movie/from/fr/before-1950', [3]],
    ['movie/from/all/best', [1, 3]],
    ['movie/from/all/2026', [1, 3]],
  ])('isn’t asked about it, for the rail has said so: %s', async (id, those) => {
    const { t, openEntry, askedIndexes } = await setupOrigins(PANELS);
    const { visit, number } = await openEntry(id);
    expect(askedIndexes()).toEqual(those.map((n) => `${String(n)} 0`));
    expect(number().isWhole).toBe(true);
    expect(readyIn(visit).notes).toEqual([]);
    expect(cardsNow(t, visit).map((one) => Number(one[0]))).toEqual(
      expect.arrayContaining([...those]),
    );
    expect(asked(t)).toEqual([]);
  });

  it('is asked about a filter that the rail has no answer to yet, and after it isn’t', async () => {
    const s = await setupOrigins({
      1: { 'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' })] },
      2: { 'AR | CINEMA': [filmOf(3, 2026, 'egypt'), filmOf(4, 2025, 'egypt')] },
    });
    const rail = await s.open(YEAR);
    s.answer.ms = () => 400;
    rail.filter({ ...NO_FILTERS, genres: ['comedy'] });
    const visit = s.cards.open(railIn(rail).open.opens);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0', '2 0']);
    expect(cardsNow(s.t, visit)).toEqual(['1:1']);
    visit.close();
    rail.hold('movie/from/ar/all');
    const all = s.cards.open(railIn(rail).open.opens);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0']);
    expect(cardsNow(s.t, all)).toEqual(['1:1']);
  });

  it('and that was asked before the rail knew stays: nobody is asked twice, no card moves', async () => {
    const s = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 3) },
      2: { 'AR | CINEMA': [filmOf(50, 2025, 'egypt')] },
      3: { 'AR | EGYPT': egyptian(70, 2, 500) },
    });
    const rail = await s.open(YEAR);
    // The rail is asked anew about the filter, the second account the last.
    s.answer.ms = (n) => (n === 1 ? 100 : n === 2 ? 1_500 : 700);
    rail.filter({ ...NO_FILTERS, availableIn: 'ar' });
    const visit = showCards(s, rail);
    await passing(s.t, 400);
    const seen = watch(visit());
    await passing(s.t, 4_000);
    expect(s.askedIndexes().sort()).toEqual(['1 0', '2 0', '3 0']);
    expect(cardsNow(s.t, visit())).toEqual(['1:1', '1:2', '1:3', '3:70', '3:71']);
    expect(moved(seen)).toBeUndefined();
    expect(cardsOf(visit().state.get(), railIn(rail))).toEqual({ count: 5, isWhole: true });
  });

  it('is asked when nobody has anything: one of them says that the row is empty', async () => {
    const s = await setupOrigins({
      1: {
        'AR | FILMS': [filmOf(1, 2026, 'egypt'), filmOf(2, 2025, 'egypt', { genre: 'comedy' })],
      },
      2: {
        'AR | CINEMA': [filmOf(3, 2026, 'egypt'), filmOf(4, 2025, 'egypt', { genre: 'comedy' })],
      },
    });
    const rail = await s.open(YEAR);
    rail.hold('movie/from/ar/2025');
    rail.hold(YEAR);
    rail.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(s.t, 1_000);
    expect(openIn(rail)).toBe('ar/2026!');
    const visit = s.cards.open(railIn(rail).open.opens);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0']);
    expect(readyIn(visit)).toMatchObject({ rows: [], reading: { rest: 'none' }, notes: [] });
  });

  it.each([
    ['is broken', { status: () => 500 }],
    ['is silent', { ms: () => 60_000 }],
  ])('and %s, where nobody has anything: the row is empty with its note', async (_, how) => {
    const both = (from: number): Title[] => [
      filmOf(from, 2026, 'egypt'),
      filmOf(from + 1, 2025, 'egypt', { genre: 'comedy' }),
    ];
    const s = await setupOrigins({ 1: { 'AR | FILMS': both(1) }, 2: { 'AR | CINEMA': both(3) } });
    const rail = await s.open(YEAR);
    rail.hold('movie/from/ar/2025');
    rail.hold(YEAR);
    rail.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(s.t, 1_000);
    const { ms, status } = s.answer;
    Object.assign(s.answer, how);
    const visit = s.cards.open(railIn(rail).open.opens);
    const states: string[] = [];
    visit.state.subscribe(() => states.push(visit.state.get().s));
    await passing(s.t, 4_000);
    expect(s.askedIndexes()).toEqual(['1 0']);
    expect(readyIn(visit)).toMatchObject({ rows: [], reading: { rest: 'none' } });
    expect(readyIn(visit).notes.map(({ accountId }) => accountId)).toEqual([s.t.id(1)]);
    expect(cardsOf(visit.state.get(), railIn(rail))).toEqual({ count: 0, isWhole: false });
    Object.assign(s.answer, { ms, status });
    visit.retry();
    await passing(s.t, 1_000);
    expect(readyIn(visit)).toMatchObject({ rows: [], reading: { rest: 'none' }, notes: [] });
    expect(states).not.toContain('failed');
  });

  it('is asked while the rail has the account by its lists’ names: they would say more than it', async () => {
    const s = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 2) },
      2: { 'AR | EGYPT 2026': [filmOf(50, 2019, 'egypt')] },
    });
    (await s.open(YEAR)).close();
    // Nobody answers, then one index refuses: what was known before isn't what the rail is made of.
    s.answer.ms = () => 60_000;
    const away = await s.open(YEAR, 100);
    away.filter({ ...NO_FILTERS, ratingMin: 7 });
    away.filter(NO_FILTERS);
    await passing(s.t, 4_000);
    away.close();
    s.answer.ms = () => 20;
    s.answer.status = (n) => (n === 2 ? 500 : undefined);
    const rail = await s.open(YEAR);
    expect(railIn(rail).byNames).toEqual([s.t.id(2)]);
    s.answer.status = () => undefined;
    s.questions.length = 0;
    const visit = s.cards.open(railIn(rail).open.opens);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0', '2 0']);
    expect(cardsNow(s.t, visit)).toEqual(['1:1', '1:2']);
    expect(asked(s.t)).toEqual([]);
  });

  it('is asked when the section opens hours later: it may have got its first film there', async () => {
    const s = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 1) },
      2: { 'AR | CINEMA': [filmOf(50, 2025, 'egypt')] },
    });
    (await s.open(YEAR)).close();
    await passing(s.t, 3 * 60 * 60_000);
    // The same build, which the film database has been over again.
    s.panels[2] = { 'AR | CINEMA': [filmOf(50, 2025, 'egypt'), filmOf(51, 2026, 'egypt')] };
    s.filled.set(2, 3);
    const rail = s.origins.movie.open(YEAR);
    const visit = showCards(s, rail);
    await passing(s.t, 1_000);
    expect(s.askedIndexes().sort()).toEqual(['1 0', '2 0']);
    expect(cardsNow(s.t, visit()).sort()).toEqual(['1:1', '2:51']);
    expect(cardsOf(visit().state.get(), railIn(rail))).toEqual({ count: 2, isWhole: true });
  });

  it('that the film database hasn’t been through is believed for some minutes only', async () => {
    const s = await setupOrigins(
      {
        1: { 'AR | FILMS': egyptian(1, 2) },
        2: { 'FILMS HD': [filmOf(50, 2026, 'egypt', { added: 5 })] },
      },
      { sorted: [1] },
    );
    const first = await s.openEntry(YEAR);
    expect(s.askedIndexes()).toEqual(['1 0']);
    first.visit.close();
    // The section is left open, and its film is found to be Egyptian.
    await passing(s.t, 11 * 60_000);
    s.sorted.push(2);
    first.rail.hold('movie/from/ar/all');
    const visit = s.cards.open(railIn(first.rail).open.opens);
    await passing(s.t, 500);
    expect(s.askedIndexes().sort()).toEqual(['1 0', '2 0']);
    expect(cardsNow(s.t, visit)).toEqual(['1:1', '1:2', '2:50']);
  });
});

describe('a home server that has been asked too often (429)', () => {
  const TWO: Record<number, Panel> = {
    1: { 'AR | FILMS': [...egyptian(1, 3), filmOf(9, 2025, 'egypt')] },
    2: { 'AR | CINEMA': [...egyptian(50, 2, 500), filmOf(59, 2025, 'egypt')] },
  };
  /** The open row, with only the first question of a minute answered. */
  async function openTired(perMinute = 1) {
    const s = await setupOrigins(TWO);
    const rail = await s.open(YEAR);
    s.questions.length = 0;
    s.answer.perMinute = perMinute;
    const visit = s.cards.open(railIn(rail).open.opens);
    const number = () => cardsOf(visit.state.get(), railIn(rail));
    return { ...s, rail, visit, number };
  }

  it('has failed in nothing: the cards stay, more is coming, and it comes by itself', async () => {
    const { t, visit, number, askedIndexes, answer } = await openTired();
    await passing(t, 500);
    const seen = watch(visit);
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    await passing(t, 55_000);
    expect(askedIndexes()).toEqual([]);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2', '1:3']);
    expect(readyIn(visit)).toMatchObject({ reading: { rest: 'coming' }, notes: [] });
    expect(number().isWhole).toBe(false);
    answer.perMinute = Infinity;
    await passing(t, 6_000);
    expect(askedIndexes()).toEqual(['2 0']);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2', '1:3', '2:50', '2:51']);
    expect(number()).toEqual({ count: 5, isWhole: true });
    expect(moved(seen)).toBeUndefined();
  });

  it('a row that has no card yet is still being asked about, and never fails', async () => {
    const { t, visit, askedIndexes, answer } = await openTired(0);
    const states: string[] = [];
    visit.state.subscribe(() => states.push(visit.state.get().s));
    await passing(t, 30_000);
    expect(visit.state.get().s).toBe('loading');
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    answer.perMinute = Infinity;
    await passing(t, 31_000);
    expect(cardsNow(t, visit)).toHaveLength(5);
    expect(states).not.toContain('failed');
  });

  it('asks again after some seconds when nobody says how long, or what nobody can mean', async () => {
    for (const [said, ms] of [
      [undefined, 5_000],
      [0, 1_000],
      [86_400_000, 60_000],
    ] as const) {
      const { t, answer, askedIndexes } = await openTired(0);
      answer.retryAfterMs = () => said;
      await passing(t, ms - 200);
      expect(askedIndexes()).toEqual(['1 0', '2 0']);
      await passing(t, 400);
      expect(askedIndexes()).toEqual(['1 0', '2 0']);
      closeOrigins();
      closeTitles();
    }
  });

  it('a row that was left asks no more; the next one waits too, and sends nothing before', async () => {
    const { t, rail, visit, cards, questions, answer } = await openTired(0);
    await passing(t, 500);
    expect(questions).toHaveLength(2);
    questions.length = 0;
    visit.close();
    rail.hold('movie/from/ar/2025');
    const next = cards.open(railIn(rail).open.opens);
    await passing(t, 50_000);
    expect(questions).toEqual([]);
    answer.perMinute = Infinity;
    await passing(t, 12_000);
    expect(questions.map(({ n, request }) => [n, request.where?.yearFrom])).toEqual([
      [1, 2025],
      [2, 2025],
    ]);
    expect(cardsNow(t, next).sort()).toEqual(['1:9', '2:59']);
  });

  it('the next page of a long row waits in the same way', async () => {
    const s = await setupOrigins({ 1: { 'AR | FILMS': egyptian(1, 150) } });
    const { visit, number } = await s.openEntry(YEAR);
    s.answer.perMinute = 1;
    visit.hold(70);
    await passing(s.t, 1_000);
    visit.hold(95);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0', '1 100']);
    expect(readyIn(visit)).toMatchObject({ reading: { rest: 'coming' }, notes: [] });
    s.answer.perMinute = Infinity;
    await passing(s.t, 60_000);
    visit.hold(140);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 100']);
    expect(number()).toEqual({ count: 150, isWhole: true });
  });

  it('another one of the same lists isn’t asked in its place: the home server is the same', async () => {
    const s = await setupOrigins(
      { 1: { 'AR | FILMS': egyptian(1, 2) }, 2: { 'AR | FILMS': egyptian(1, 2) } },
      { servers: { 2: 1 } },
    );
    const rail = await s.open(YEAR);
    s.answer.perMinute = 0;
    const visit = s.cards.open(railIn(rail).open.opens);
    await passing(s.t, 1_000);
    expect(s.askedIndexes()).toEqual(['1 0']);
    s.answer.perMinute = Infinity;
    await passing(s.t, 60_000);
    expect(s.askedIndexes()).toEqual(['1 0']);
    expect(cardsNow(s.t, visit)).toEqual(['1:1 2:1', '1:2 2:2']);
  });
});

describe('22 accounts, and 40 rows in a minute', () => {
  const PLACES = ['ar', 'fr', 'en', 'turkish'] as const;
  const MADE_IN: Record<(typeof PLACES)[number], keyof typeof MADE> = {
    ...{ ar: 'ar', fr: 'fr', en: 'en', turkish: 'turkish' },
  };
  const YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2015, 2005, 1995];
  const keyOf = (year: number): string => {
    const decade = Math.floor(year / 10) * 10;
    return year >= 2020 ? String(year) : `${String(decade)}-${String(decade + 9)}`;
  };
  const accounts = idsOf(1, 22);
  /** One film a row in each account that `has` it, each account's its own. */
  const panels = (has: (n: number, year: number) => boolean): Record<number, Panel> =>
    Object.fromEntries(
      accounts.map((n) => [
        n,
        {
          [`FILMS ${String(n)}`]: PLACES.flatMap((place, at) =>
            YEARS.filter((year) => has(n, year)).map((year) =>
              filmOf(n * 100_000 + at * 10_000 + year, year, MADE_IN[place]),
            ),
          ),
        },
      ]),
    );

  /** Rests 1.5 s on each row. What each had when it was left, and every state on the way. */
  async function goThrough(
    s: Awaited<ReturnType<typeof setupOrigins>>,
    rail: OriginRailVisit,
  ): Promise<{ cards: number[]; visit: () => SalonEntryVisit; hasFailed: boolean }> {
    const visit = showCards(s, rail);
    const cards: number[] = [];
    let hasFailed = false;
    for (const place of PLACES) {
      rail.enter(place);
      for (const year of YEARS) {
        rail.hold(`movie/from/${place}/${keyOf(year)}`);
        expect(openIn(rail)).toBe(`${place}/${keyOf(year)}`);
        for (let at = 0; at < 15; at += 1) {
          await passing(s.t, 100);
          const now = visit().state.get();
          hasFailed ||= now.s === 'failed' || (now.s === 'ready' && now.notes.length > 0);
        }
        const now = visit().state.get();
        cards.push(now.s === 'ready' ? now.rows.length : 0);
      }
    }
    return { cards, visit, hasFailed };
  }

  it('no row fails nor waits with what the home server takes: 1,800 a minute', async () => {
    const s = await setupOrigins(panels(() => true));
    const rail = await s.open();
    s.answer.perMinute = 1_800;
    const { cards, hasFailed } = await goThrough(s, rail);
    expect(hasFailed).toBe(false);
    expect(s.refused).toEqual([]);
    expect(cards).toEqual(Array.from({ length: 40 }, () => 22));
  });

  it('no row fails with a third of it either: the last one has its cards by itself', async () => {
    const s = await setupOrigins(panels(() => true));
    const rail = await s.open();
    s.answer.perMinute = 600;
    const { cards, visit, hasFailed } = await goThrough(s, rail);
    expect(hasFailed).toBe(false);
    expect(s.refused.length).toBeGreaterThan(0);
    // Nothing is sent while the home server has said to wait: one row's questions were too many.
    expect(s.refused.length).toBeLessThanOrEqual(22);
    expect(cards.filter((count) => count === 22).length).toBeGreaterThanOrEqual(27);
    await passing(s.t, 20_000);
    expect(readyIn(visit()).rows).toHaveLength(22);
    expect(cardsOf(visit().state.get(), railIn(rail)).isWhole).toBe(true);
  });

  it('asks only those who have something: a third of the questions when one in three has', async () => {
    const s = await setupOrigins(panels((n, year) => (n + year) % 3 === 0));
    const rail = await s.open();
    s.questions.length = 0;
    const { cards, hasFailed } = await goThrough(s, rail);
    expect(hasFailed).toBe(false);
    // One film in each account that was asked.
    const total = cards.reduce((sum, one) => sum + one, 0);
    expect(s.questions.length).toBeLessThanOrEqual(total + accounts.length);
    expect(total).toBeLessThan(310);
  });
});
