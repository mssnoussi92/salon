// An actor's page over several accounts (US-75, UI-23's B6, and the facts behind its B5; 05 §4.9.1), over
// ./people.test-support.ts. Every title and every person is invented.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fail } from '../../domain/index.ts';
import { personOf } from '../salon/indexes.test-support.ts';
import { closeTitles, passing, type Panel, type Title } from '../salon/titles.test-support.ts';
import {
  closePeople,
  copiesIn,
  filmsIn,
  filmWith,
  GONE,
  MARCHELIN,
  movedAt,
  NAMESAKE,
  PEOPLE,
  rowsOf,
  SAMIR,
  setupPeople,
  STRANGER,
  watchCards,
  WITH_PEOPLE,
} from './people.test-support.ts';

afterEach(() => {
  closePeople();
  closeTitles();
});

const film = (id: number, year: number | null, more: Parameters<typeof filmWith>[3] = {}): Title =>
  filmWith(MARCHELIN, id, year, { only: 'movie', ...more });
/** `count` films from the number `from`, one a year back from `year`. */
const filmsFrom = (from: number, count: number, year: number): Title[] =>
  Array.from({ length: count }, (_, at) => film(from + at, year - at));

/** The years of the films' cards, in order. */
const yearsIn = (visit: Parameters<typeof filmsIn>[0]): number[] =>
  filmsIn(visit).map((name) => Number(/\((\d+)\)/.exec(name)?.[1]));

/** The titles of an actor's page, which isn't ready. */
const titlesOf = (visit: Awaited<ReturnType<Awaited<ReturnType<typeof setupPeople>>['actor']>>) =>
  visit.state.get().titles;

describe('B6: the films with an actor, of several accounts', () => {
  const ONE: Panel = {
    'FR | Films': [
      film(1, 2019),
      film(2, 2026),
      { id: '3', name: 'Quince', only: 'movie', cast: [[MARCHELIN, 'Self']] },
      filmWith(NAMESAKE, 4, 2024),
      film(6, 2025, { adult: true }),
      { id: '8', name: 'Example 8 4K (2026)', only: 'movie', cast: [[MARCHELIN]] },
      filmWith(MARCHELIN, 9, 2020, { only: 'series' }),
    ],
    'FR | ADULTS XXX': [film(7, 2023)],
  };
  const TWO: Panel = { 'AR | Films': [film(21, 2021), { ...(film(1, 2019) as object) } as Title] };

  it('are one card a title, the newest first, and the number is that of the cards', async () => {
    const s = await setupPeople({ 1: ONE, 2: TWO });
    const visit = await s.actor(MARCHELIN);
    expect(visit.state.get().who).toEqual(PEOPLE[MARCHELIN]);
    expect(filmsIn(visit)).toEqual([
      ...['Example 2 (2026)', 'Example 8 4K (2026)', 'Example 21 (2021)'],
      ...['Example 1 (2019)', 'Quince'],
    ]);
    // Two accounts have six between them.
    expect(copiesIn(s, visit)[3]).toBe('1:1 2:1');
    expect(rowsOf(visit).movie).toMatchObject({ number: 5, isComing: false });
    expect(filmsIn(visit, 'series')).toEqual(['Example 9 (2020)']);
    expect(rowsOf(visit).series.number).toBe(1);
  });

  it('are one card a title with one account too, its HD and its 4K', async () => {
    const both: Title[] = [
      film(1, 2019),
      { id: '2', name: 'Example 1 4K (2019)', only: 'movie', cast: [[MARCHELIN]] },
    ];
    const s = await setupPeople({ 1: { 'FR | Films': both } });
    const visit = await s.actor(MARCHELIN);
    expect(copiesIn(s, visit)).toEqual(['1:1 1:2']);
    expect(rowsOf(visit).movie.number).toBe(1);
  });

  it('each index is asked once for films and once for series, without what its household hides', async () => {
    const s = await setupPeople({ 1: ONE, 2: TWO, 3: {} });
    await s.actor(MARCHELIN);
    expect(s.questions.map(({ request }) => request.excludeCategoryIds)).toEqual([
      ...[['2'], ['2'], [], [], [], []],
    ]);
    expect(s.questions.every(({ request }) => !request.includeAdultItems)).toBe(true);
    expect(s.askedTitles()).toEqual([
      ...['1 movie 0', '1 series 0', '2 movie 0', '2 series 0', '3 movie 0', '3 series 0'],
    ]);
  });

  it('and without its adult lists, which it may show elsewhere; nor a title that is in one of them too', async () => {
    const s = await setupPeople({
      1: {
        'FR | Films': [film(1, 2019), film(2, 2026)],
        'AR | Films': [film(3, 2020)],
        'FR | ADULTS XXX': [film(7, 2023)],
      },
    });
    const library = s.t.choices.of(s.t.key(1));
    await library.setSelection({ fr: true, ar: false, en: true, sub: true });
    await library.setShowAdult(true);
    s.edit.page = (page) => ({
      ...page,
      items: page.items.map((one) => (one.id === '2' ? { ...one, categoryIds: ['1', '3'] } : one)),
    });
    const visit = await s.actor(MARCHELIN);
    expect(s.questions.map(({ request }) => request.excludeCategoryIds)).toEqual([
      ['2', '3'],
      ['2', '3'],
    ]);
    expect(filmsIn(visit)).toEqual(['Example 1 (2019)']);
  });

  it('series alone: nobody says "none" before they are there', async () => {
    const s = await setupPeople({
      1: { 'FR | Séries': [filmWith(MARCHELIN, 1, 2020, { only: 'series' })] },
    });
    const visit = s.service.actor(personOf(MARCHELIN));
    const seen: string[] = [];
    visit.state.subscribe(({ titles }) => seen.push(titles.s));
    await passing(s.t, 1_000);
    expect([...new Set(seen)]).toEqual(['loading', 'ready']);
    expect(rowsOf(visit).movie).toEqual({ cards: [], number: 0, isComing: false });
    expect(rowsOf(visit).series.number).toBe(1);
  });

  it('a list of 250 is asked for a part at a time: no number before it was read to the end', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': filmsFrom(1_000, 250, 2026) },
      2: { 'FR | Films': filmsFrom(5_000, 3, 2026) },
    });
    const visit = await s.actor(MARCHELIN);
    const seen = watchCards(visit);
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0', '2 movie 0', '2 series 0']);
    expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: false });
    expect(filmsIn(visit)).toHaveLength(40);
    visit.need('movie', 90);
    await passing(s.t, 500);
    expect(s.askedTitles()).toEqual(['1 movie 100']);
    expect(rowsOf(visit).movie.number).toBeNull();
    visit.need('movie', 250);
    await passing(s.t, 500);
    expect(s.askedTitles()).toEqual(['1 movie 200']);
    expect(rowsOf(visit).movie.number).toBe(253);
    expect(movedAt(seen)).toBe(-1);
  });

  it.each([
    ['the film database fell silent over its series', 503, null],
    ['its index was gone when its series were asked for', 404, 'sorting'],
    ['this device has no index of it any more', undefined, 'sorting'],
  ] as const)(
    'a list of 250 that can’t be read on has no number: %s',
    async (_, httpStatus, number) => {
      const s = await setupPeople({ 1: { 'FR | Films': filmsFrom(1_000, 250, 2026) } });
      s.edit.page = (page, { kind }) => {
        if (kind === 'movie' || httpStatus === undefined) return page;
        throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus });
      };
      const visit = await s.actor(MARCHELIN);
      if (httpStatus === undefined) s.have.delete(1);
      visit.need('movie', 150);
      await passing(s.t, 500);
      expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0']);
      expect(filmsIn(visit)).toHaveLength(100);
      expect(rowsOf(visit).movie.number).toBe(number);
    },
  );

  it('one told the first part of its films, and its index is gone at the next opening: still sorting', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': filmsFrom(1_000, 250, 2025) },
      2: { 'FR | Films': [film(2, 1700)] },
    });
    const first = await s.actor(MARCHELIN);
    expect(rowsOf(first).movie.number).toBeNull();
    first.close();
    s.have.delete(1);
    s.built.set(2, 2);
    const visit = await s.actor(MARCHELIN, 2_000);
    visit.need('movie', 150);
    await passing(s.t, 2_000);
    expect(filmsIn(visit)).toHaveLength(101);
    expect(rowsOf(visit).movie.number).toBe('sorting');
  });

  it('an index that is written again between two pages gives no title twice', async () => {
    const s = await setupPeople({ 1: { 'FR | Films': filmsFrom(1_000, 150, 2026) } });
    const visit = await s.actor(MARCHELIN);
    const seen = watchCards(visit);
    s.panels[1] = { 'FR | Films': [film(900, 2026), ...filmsFrom(1_000, 150, 2026)] };
    s.filled.set(1, 3);
    visit.need('movie', 200);
    await passing(s.t, 500);
    const all = filmsIn(visit);
    expect([all.length, new Set(all).size, rowsOf(visit).movie.number]).toEqual([151, 151, 151]);
    expect(all[150]).toBe('Example 900 (2026)');
    expect(movedAt(seen)).toBe(-1);
  });

  describe.each([1, 2, 3])('account %i is late', (late) => {
    const panels: Record<number, Panel> = {
      1: { 'FR | Films': [film(1, 2026), film(2, 2020), film(5, 2015)] },
      2: { 'FR | Films': [film(3, 2025), film(2, 2020)] },
      3: { 'FR | Films': [film(4, 2024), film(5, 2015), film(6, 2010)] },
    };

    it('the others’ films after 1.5 s; its own come after them all, and no drawn card moves', async () => {
      const s = await setupPeople(panels);
      s.answer.ms = (n) => (n === late ? 4_000 : 20);
      const visit = await s.actor(MARCHELIN, 1_400);
      expect(titlesOf(visit)).toEqual({ s: 'loading' });
      const seen = watchCards(visit);
      await passing(s.t, 300);
      const before = filmsIn(visit);
      expect(before).toHaveLength(late === 3 ? 4 : 5);
      expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: true });
      await passing(s.t, 4_000);
      expect(filmsIn(visit).slice(0, before.length)).toEqual(before);
      expect(rowsOf(visit).movie).toMatchObject({ number: 6, isComing: false });
      expect(movedAt(seen)).toBe(-1);

      // Opened anew, each is in its place by its year.
      visit.close();
      const again = s.service.actor(personOf(MARCHELIN));
      again.settle();
      expect(yearsIn(again)).toEqual([2026, 2025, 2024, 2020, 2015, 2010]);
    });

    it('and never answers: the others’ films, and no number for good', async () => {
      const s = await setupPeople(panels);
      s.answer.status = (n) => (n === late ? 502 : undefined);
      const visit = await s.actor(MARCHELIN);
      expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: false });
      // Asked again, and it is there.
      s.answer.status = () => undefined;
      visit.retry();
      await passing(s.t, 1_000);
      expect(rowsOf(visit).movie.number).toBe(6);
    });
  });

  it('wait for the film database together: the first to answer is not drawn alone', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': [film(1, 2020)] },
      2: { 'FR | Films': [film(2, 2026)] },
    });
    // The home server asks the film database who that is, once for all of them.
    s.answer.ms = (n) => 3_000 + n * 40;
    const visit = await s.actor(MARCHELIN, 3_500);
    await passing(s.t, 4_000);
    expect(filmsIn(visit)).toEqual(['Example 2 (2026)', 'Example 1 (2020)']);
  });

  it.each([500, 1_200, 1_600, 3_000])(
    'one that fails at once doesn’t put the others out of order, when the film database takes %i ms',
    async (ms) => {
      const s = await setupPeople({
        1: { 'FR | Films': [film(1, 2026)] },
        2: { 'FR | Films': [film(2, 2010)] },
        3: { 'FR | Films': [film(3, 2024)] },
        4: { 'FR | Films': [film(4, 2022)] },
      });
      // The name is known from a row, so the indexes are the first to wait for the film database.
      (await s.film(1, '1')).close();
      s.unread.add(1);
      const from = s.t.clock.monotonic();
      s.answer.ms = (n) => Math.max(0, from + ms - s.t.clock.monotonic()) + n * 20;
      expect(yearsIn(await s.actor(MARCHELIN, 6_000))).toEqual([2024, 2022, 2010]);
    },
  );

  it('one row has its films, and nobody has answered for the other: shown after 1.5 s', async () => {
    const s = await setupPeople({ 1: { 'FR | Films': [film(1, 2020)] } });
    s.answer.ms = () => (s.questions.slice(-1)[0]?.request.kind === 'series' ? 8_000 : 20);
    const visit = await s.actor(MARCHELIN, 1_400);
    expect(titlesOf(visit)).toEqual({ s: 'loading' });
    await passing(s.t, 300);
    expect(rowsOf(visit).movie.number).toBe(1);
    expect(rowsOf(visit).series).toEqual({ cards: [], number: null, isComing: true });
    await passing(s.t, 8_000);
    expect(rowsOf(visit).series).toEqual({ cards: [], number: 0, isComing: false });
  });

  it('the first 503 is about the person: no other account is asked', async () => {
    const panels = Object.fromEntries(
      Array.from({ length: 12 }, (_, at) => [at + 1, { 'FR | Films': [film(at + 1, 2020)] }]),
    );
    const s = await setupPeople(panels);
    s.answer.isDatabaseSilent = true;
    s.answer.ms = (n) => 20 * n;
    // The name is known from a row.
    s.answer.isDatabaseSilent = false;
    (await s.film(1, '1')).close();
    s.answer.isDatabaseSilent = true;
    const visit = await s.actor(MARCHELIN, 5_000);
    // As many as are asked at once, and not one more.
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0', '2 movie 0', '2 series 0']);
    expect(visit.state.get()).toEqual({
      who: PEOPLE[MARCHELIN],
      titles: { s: 'failed', why: 'film-database-silent' },
    });
    const { times } = s.looked;
    await passing(s.t, 1_000);
    expect(s.looked.times).toBe(times);
    // Try again.
    s.answer.isDatabaseSilent = false;
    visit.retry();
    await passing(s.t, 2_000);
    expect(rowsOf(visit).movie.number).toBe(12);
  });

  it('a 503 after the first films leaves them there, without a number', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': filmsFrom(1_000, 120, 2026) },
    });
    const visit = await s.actor(MARCHELIN);
    s.answer.isDatabaseSilent = true;
    visit.need('movie', 100);
    await passing(s.t, 1_000);
    expect(filmsIn(visit).length).toBeGreaterThanOrEqual(40);
    expect(rowsOf(visit).movie.number).toBeNull();
  });
});

describe('what is missing on an actor’s page (B5)', () => {
  const HAS: Panel = { 'FR | Films': [film(1, 2020)] };
  const LACKS: Panel = { 'FR | Films': [{ id: '1', name: 'Kettle (2025)' }] };

  it.each([
    ['the film database hasn’t been through it', { sorted: [1] }, 'sorting'],
    ['it has no index yet', { indexed: [1] }, 'sorting'],
    ['its index can’t be made', { indexed: [1], refused: [2] }, null],
  ] as const)(
    'one account can’t tell, because %s',
    async (
      _,
      {
        refused,
        ...options
      }: {
        refused?: readonly number[];
        sorted?: readonly number[];
        indexed?: readonly number[];
      },
      number,
    ) => {
      const with1 = await setupPeople({ 1: HAS, 2: HAS }, options);
      for (const n of refused ?? []) with1.refused.add(n);
      const visit = await with1.actor(MARCHELIN);
      expect(filmsIn(visit)).toEqual(['Example 1 (2020)']);
      expect(rowsOf(visit).movie).toMatchObject({ number, isComing: false });
      visit.close();
      closePeople();
      closeTitles();
      // And the other one has nothing: that isn't "none".
      const without = await setupPeople({ 1: LACKS, 2: HAS }, options);
      for (const n of refused ?? []) without.refused.add(n);
      expect(titlesOf(await without.actor(MARCHELIN))).toEqual({
        s: 'empty',
        why: number === null ? 'untold' : 'sorting',
      });
    },
  );

  it('every account says that it has nothing', async () => {
    const s = await setupPeople({ 1: HAS, 2: LACKS });
    const visit = await s.actor(STRANGER);
    expect(visit.state.get()).toEqual({
      who: PEOPLE[STRANGER],
      titles: { s: 'empty', why: 'none' },
    });
  });

  it('one doesn’t answer and the others have nothing: nobody says "none"', async () => {
    const s = await setupPeople({ 1: LACKS, 2: HAS });
    s.answer.status = (n) => (n === 2 ? 502 : undefined);
    expect(titlesOf(await s.actor(MARCHELIN))).toEqual({ s: 'empty', why: 'untold' });
  });

  it('the home server has one’s index no more: it is asked once, and nobody has a number', async () => {
    const s = await setupPeople({ 1: HAS, 2: HAS });
    s.answer.status = (n) => (n === 2 ? 404 : undefined);
    const visit = await s.actor(MARCHELIN, 3_000);
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0', '2 movie 0', '2 series 0']);
    expect(copiesIn(s, visit)).toEqual(['1:1']);
    expect(rowsOf(visit).movie).toMatchObject({ number: 'sorting', isComing: false });
  });

  it('what an account hides can’t be read: its films aren’t asked for', async () => {
    const s = await setupPeople({ 1: HAS, 2: HAS });
    s.unread.add(2);
    const visit = await s.actor(MARCHELIN);
    expect(s.askedTitles()).toEqual(['1 movie 0', '1 series 0']);
    expect(copiesIn(s, visit)).toEqual(['1:1']);
    expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: false });
    visit.close();
    s.unread.add(1);
    const alone = await s.actor(SAMIR);
    expect(titlesOf(alone)).toEqual({ s: 'failed', why: 'accounts' });
    s.unread.clear();
    alone.retry();
    await passing(s.t, 1_000);
    expect(titlesOf(alone)).toEqual({ s: 'empty', why: 'none' });
  });

  it('the home server doesn’t answer', async () => {
    const s = await setupPeople({ 1: HAS, 2: HAS });
    (await s.film(1, '1')).close();
    s.answer.status = () => 502;
    const visit = await s.actor(MARCHELIN);
    expect(visit.state.get()).toEqual({
      who: PEOPLE[MARCHELIN],
      titles: { s: 'failed', why: 'home-server-silent' },
    });
    s.answer.status = () => undefined;
    visit.retry();
    await passing(s.t, 1_000);
    expect(rowsOf(visit).movie.number).toBe(1);
  });

  it('the address alone, and the film database is silent: nobody can say who it is, and no account is asked', async () => {
    const s = await setupPeople({ 1: HAS });
    s.answer.isDatabaseSilent = true;
    const visit = await s.actor(MARCHELIN);
    expect(visit.state.get()).toEqual({
      who: null,
      titles: { s: 'failed', why: 'film-database-silent' },
    });
    expect(s.askedTitles()).toEqual([]);
    s.answer.isDatabaseSilent = false;
    visit.retry();
    await passing(s.t, 1_000);
    expect(visit.state.get().who).toEqual(PEOPLE[MARCHELIN]);
    expect(rowsOf(visit).movie.number).toBe(1);
  });

  it('somebody whom nobody knows: no account is asked', async () => {
    const s = await setupPeople({ 1: HAS });
    const visit = await s.actor(GONE);
    expect(visit.state.get()).toEqual({ who: null, titles: { s: 'unknown' } });
    expect(s.askedTitles()).toEqual([]);
  });

  it('a home server without actors, or one that nobody has heard yet', async () => {
    const older = { ...WITH_PEOPLE, features: { ...WITH_PEOPLE.features, people: false } };
    const s = await setupPeople({ 1: HAS }, { capabilities: older });
    expect(titlesOf(await s.actor(MARCHELIN))).toEqual({ s: 'off' });
    expect([s.asked, s.askedTitles(), s.home.asks]).toEqual([[], [], 0]);

    s.said.set(null);
    s.home.says = null;
    const visit = await s.actor(MARCHELIN);
    expect(titlesOf(visit)).toEqual({ s: 'failed', why: 'home-server-silent' });
    s.home.says = WITH_PEOPLE;
    visit.retry();
    await passing(s.t, 1_000);
    expect([rowsOf(visit).movie.number, s.home.asks]).toEqual([1, 2]);
  });

  it('asked too often, the home server takes the question later', async () => {
    const s = await setupPeople({ 1: HAS, 2: LACKS });
    s.answer.perMinute = 3;
    const visit = await s.actor(MARCHELIN);
    expect(titlesOf(visit).s).not.toBe('empty');
    await passing(s.t, 61_000);
    expect(rowsOf(visit).movie.number).toBe(1);
    expect(rowsOf(visit).series.number).toBe(0);
  });
});

describe('an actor’s page that is closed', () => {
  it('asks nothing more, and takes back what was on its way', async () => {
    const panels = Object.fromEntries(
      Array.from({ length: 12 }, (_, at) => [at + 1, { 'FR | Films': [film(at + 1, 2001 + at)] }]),
    );
    const s = await setupPeople(panels);
    s.answer.ms = () => 200;
    // The name takes 200 ms too.
    const visit = await s.actor(MARCHELIN, 300);
    visit.close();
    await passing(s.t, 5_000);
    expect(s.askedTitles()).toHaveLength(4);
    // Nothing was drawn, so they are all asked together again: the films are in order.
    const again = await s.actor(MARCHELIN, 5_000);
    expect(rowsOf(again).movie.number).toBe(12);
    expect([copiesIn(s, again)[0], copiesIn(s, again)[11]]).toEqual(['12:12', '1:1']);
  });

  it('asks an account that couldn’t tell again, at the next opening', async () => {
    const panel = { 'FR | Films': [film(1, 2020)] };
    const s = await setupPeople(
      { 1: panel, 2: { 'FR | Films': [film(2, 2026)] } },
      { sorted: [1] },
    );
    const visit = await s.actor(MARCHELIN);
    expect(rowsOf(visit).movie.number).toBe('sorting');
    s.sorted.push(2);
    visit.close();
    s.askedTitles();
    const again = await s.actor(MARCHELIN);
    expect(s.askedTitles()).toEqual(['2 movie 0', '2 series 0']);
    expect(filmsIn(again)).toEqual(['Example 1 (2020)', 'Example 2 (2026)']);
    expect(rowsOf(again).movie.number).toBe(2);
  });

  it('says that cards may come, as soon as who didn’t answer is asked again', async () => {
    const s = await setupPeople({ 1: { 'FR | Films': filmsFrom(1_000, 150, 2026) } });
    const visit = await s.actor(MARCHELIN);
    s.answer.status = () => 502;
    visit.need('movie', 150);
    await passing(s.t, 500);
    expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: false });
    s.answer.status = () => undefined;
    visit.retry();
    await passing(s.t, 1);
    expect(rowsOf(visit).movie).toMatchObject({ number: null, isComing: true });
    await passing(s.t, 500);
    expect(rowsOf(visit).movie).toMatchObject({ number: 150, isComing: false });
  });

  it('shows nothing of an account whose choices are being read: nobody knows what it hides', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': [film(1, 2020)] },
      2: { 'FR | Films': [film(2, 2026)] },
      3: { 'FR | Films': [film(3, 2015)] },
    });
    (await s.actor(MARCHELIN)).close();
    s.built.set(3, 2);
    // The choices of the two are read again: the one in use before, and the one in use now.
    s.t.use(2);
    expect(s.t.choices.of(s.t.key(2)).state.get().loaded).toBe(false);
    const visit = s.service.actor(personOf(MARCHELIN));
    await passing(s.t, 1);
    expect(yearsIn(visit)).toEqual([2015]);
    await passing(s.t, 1_000);
    expect([...yearsIn(visit)].sort()).toEqual([2015, 2020, 2026]);
  });

  describe('opened anew when an index was made again since', () => {
    const late = async () => {
      const s = await setupPeople({
        1: { 'FR | Films': filmsFrom(1_000, 150, 2025) },
        2: { 'FR | Films': [film(2, 2026), film(3, 2024, { year: 2024 })] },
      });
      s.answer.ms = (n) => (n === 2 ? 4_000 : 20);
      const visit = await s.actor(MARCHELIN);
      await passing(s.t, 2_000);
      visit.need('movie', 150);
      await passing(s.t, 5_000);
      expect(filmsIn(visit).slice(-2)).toEqual(['Example 2 (2026)', 'Example 3 (2024)']);
      visit.close();
      s.answer.ms = () => 20;
      s.built.set(1, 2);
      return s;
    };

    it('`settle` at once: each film is in its place when they have answered', async () => {
      const s = await late();
      const visit = s.service.actor(personOf(MARCHELIN));
      visit.settle();
      // What is there stays until they have.
      expect(filmsIn(visit)).toHaveLength(152);
      await passing(s.t, 2_000);
      expect(filmsIn(visit)).toHaveLength(152);
      expect(yearsIn(visit).slice(0, 4)).toEqual([2026, 2025, 2024, 2024]);
      expect(rowsOf(visit).movie.number).toBe(152);
    });

    it('an account that had failed the last time isn’t waited for: its films go last', async () => {
      const s = await setupPeople({
        1: { 'FR | Films': [film(1, 2000)] },
        2: { 'FR | Films': [film(2, 2026)] },
      });
      s.answer.status = (n) => (n === 2 ? 500 : undefined);
      (await s.actor(MARCHELIN, 2_000)).close();
      s.answer.status = () => undefined;
      const visit = s.service.actor(personOf(MARCHELIN));
      visit.settle();
      await passing(s.t, 2_000);
      expect(yearsIn(visit)).toEqual([2000, 2026]);
    });

    it('a Back, which doesn’t: no card moves', async () => {
      const s = await late();
      const visit = s.service.actor(personOf(MARCHELIN));
      const seen = watchCards(visit);
      await passing(s.t, 2_000);
      expect(movedAt(seen)).toBe(-1);
      expect(rowsOf(visit).movie.number).toBe(152);
    });

    it('a Back after one that was settled and left at once: no card moves', async () => {
      const s = await late();
      const left = s.service.actor(personOf(MARCHELIN));
      left.settle();
      left.close();
      const visit = s.service.actor(personOf(MARCHELIN));
      const seen = watchCards(visit);
      await passing(s.t, 2_000);
      expect(movedAt(seen)).toBe(-1);
    });

    describe('on a slow TV, which puts the cards together a slice at a time', () => {
      /** The accounts have answered, and their cards are being put together. */
      async function joining() {
        const s = await late();
        const { clock } = s.t;
        const now = clock.monotonic.bind(clock);
        let spent = 0;
        vi.spyOn(clock, 'monotonic').mockImplementation(() => now() + (spent += 10));
        const visit = s.service.actor(personOf(MARCHELIN));
        visit.settle();
        await passing(s.t, 60);
        expect(yearsIn(visit)[0]).toBe(2025);
        return { ...s, visit };
      }

      it('they are in their places once that is done', async () => {
        const { t, visit } = await joining();
        await passing(t, 2_000);
        expect(yearsIn(visit).slice(0, 3)).toEqual([2026, 2025, 2024]);
      });

      it('the remote goes along the row in the middle of it', async () => {
        const { t, visit } = await joining();
        const before = filmsIn(visit).slice(0, 9);
        visit.hold('movie', 9);
        await passing(t, 2_000);
        expect(filmsIn(visit).slice(0, 9)).toEqual(before);
        expect(filmsIn(visit)[9]).toBe('Example 2 (2026)');
      });

      it('what a household hides changes in the middle of it', async () => {
        const { t, visit } = await joining();
        await t.choices.of(t.key(1)).setSelection({ fr: true, ar: false, en: true, sub: true });
        await passing(t, 3_000);
        expect(yearsIn(visit).slice(0, 3)).toEqual([2026, 2025, 2024]);
      });
    });

    it('and the remote goes along the row meanwhile: no card that it has passed moves', async () => {
      const s = await late();
      const visit = s.service.actor(personOf(MARCHELIN));
      visit.settle();
      const before = filmsIn(visit).slice(0, 9);
      visit.hold('movie', 9);
      await passing(s.t, 2_000);
      expect(filmsIn(visit).slice(0, 9)).toEqual(before);
      // The one of 2026 is the next, and no longer the last but one.
      expect(filmsIn(visit)[9]).toBe('Example 2 (2026)');
    });
  });

  it('does nothing more by its old visit, once it was opened again', async () => {
    const s = await setupPeople({ 1: { 'FR | Films': filmsFrom(1_000, 150, 2026) } });
    const old = await s.actor(MARCHELIN);
    const visit = await s.actor(MARCHELIN);
    s.askedTitles();
    old.need('movie', 150);
    old.close();
    await passing(s.t, 500);
    expect(s.askedTitles()).toEqual([]);
    visit.need('movie', 150);
    await passing(s.t, 500);
    expect(rowsOf(visit).movie.number).toBe(150);
  });

  it('is asked again after 12 hours: the accounts have got new films', async () => {
    const s = await setupPeople({ 1: { 'FR | Films': [film(1, 2020)] } });
    (await s.actor(MARCHELIN)).close();
    s.panels[1] = { 'FR | Films': [film(1, 2020), film(2, 2026)] };
    s.t.clock.advance(11 * 3_600_000);
    const before = await s.actor(MARCHELIN);
    expect(filmsIn(before)).toEqual(['Example 1 (2020)']);
    before.close();
    s.t.clock.advance(2 * 3_600_000);
    const after = await s.actor(MARCHELIN);
    expect(after.state.get().who).toEqual(PEOPLE[MARCHELIN]);
    expect(filmsIn(after)).toEqual(['Example 2 (2026)', 'Example 1 (2020)']);
    expect(s.asked).toEqual(['person 1']);
  });
});

describe('the accounts change while an actor’s page is open', () => {
  it('one account alone is asked when the household looks at one', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': [film(1, 2020)] },
      2: { 'FR | Films': [film(2, 2026)] },
    });
    const visit = await s.actor(MARCHELIN);
    expect(rowsOf(visit).movie.number).toBe(2);
    await s.t.view.setView('one');
    await passing(s.t, 1_000);
    expect(filmsIn(visit)).toEqual(['Example 1 (2020)']);
    expect(rowsOf(visit).movie.number).toBe(1);
  });

  it('an index that is made meanwhile is asked, and its films come last', async () => {
    const s = await setupPeople(
      { 1: { 'FR | Films': [film(1, 2020)] }, 2: { 'FR | Films': [film(2, 2026)] } },
      { indexed: [1] },
    );
    const visit = await s.actor(MARCHELIN);
    expect(rowsOf(visit).movie.number).toBe('sorting');
    s.have.add(2);
    s.plan.set([{ accountId: s.t.id(2), phase: { at: 'rest' }, askedAgain: false }]);
    await passing(s.t, 1_000);
    expect(filmsIn(visit)).toEqual(['Example 1 (2020)', 'Example 2 (2026)']);
    expect(rowsOf(visit).movie.number).toBe(2);
  });

  it('what the household hides is gone at once', async () => {
    const s = await setupPeople({
      1: { 'FR | Films': [film(1, 2020)], 'AR | Films': [film(2, 2026)] },
    });
    const visit = await s.actor(MARCHELIN);
    expect(rowsOf(visit).movie.number).toBe(2);
    await s.t.choices.of(s.t.key(1)).setSelection({ fr: true, ar: false, en: true, sub: true });
    await passing(s.t, 1_000);
    expect(filmsIn(visit)).toEqual(['Example 1 (2020)']);
    expect(rowsOf(visit).movie.number).toBe(1);
  });
});
