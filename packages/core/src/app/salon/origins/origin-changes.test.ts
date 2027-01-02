// What changes under the rail of films and series by language and by year while it is open, or since it
// was left (US-74; ADR-0024 §2, §6.1; 05 §4.7.1): who takes part, what the household switched off, and a
// row that only the names of lists make, before they are known. Invented accounts and indexes only.
import { afterEach, describe, expect, it } from 'vitest';
import {
  cardsNow,
  closeTitles,
  films,
  passing,
  randomOf,
  type Panel,
} from '../titles.test-support.ts';
import {
  closeOrigins,
  filmOf,
  numbersOf,
  openIn,
  railIn,
  rowsIn,
  setupOrigins,
  showCards,
} from './origins.test-support.ts';
import { NO_FILTERS } from './places.ts';
import type { OriginRailVisit } from './types.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

/** What a screen went through: each state's name, or the rows with the open one in brackets. */
function watch(visit: OriginRailVisit): string[] {
  const seen: string[] = [];
  const see = (): void => {
    const now = visit.state.get();
    seen.push(now.s === 'ready' ? `[${openIn(visit)}] ${rowsIn(visit).join(' ')}` : now.s);
  };
  see();
  visit.state.subscribe(see);
  return seen;
}

describe('who takes part changes while the section is open', () => {
  const ONE: Panel = {
    'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' }), filmOf(2, 2024, 'egypt')],
  };
  const TWO: Panel = { 'AR | CINEMA': [filmOf(61, 2023, 'egypt', { genre: 'comedy' })] };

  it('one that joins is asked, and the rail stays on the screen meanwhile', async () => {
    const { t, open, askedShelves, answer } = await setupOrigins({ 1: ONE, 2: TWO });
    await t.view.chooseAccount(t.id(1));
    const visit = await open('movie/from/ar/2024');
    expect(askedShelves()).toEqual([1]);
    const seen = watch(visit);
    answer.ms = () => 400;
    await t.view.chooseAll();
    await passing(t, 200);
    expect(openIn(visit)).toBe('ar/2024');
    await passing(t, 1_000);
    expect(askedShelves()).toEqual([2]);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024', '2023']);
    expect(numbersOf(t, railIn(visit).byNames)).toEqual([]);
    expect(railIn(visit).isAsking).toBe(false);
    expect(seen.every((one) => one.startsWith('[ar/2024] all 2026 2024'))).toBe(true);
  });

  it('one that was away when the section opened and comes back is asked too', async () => {
    const { t, open, askedShelves } = await setupOrigins({ 1: ONE, 2: TWO });
    const both = t.views.get();
    t.views.set(both.slice(0, 1));
    const visit = await open();
    expect(rowsIn(visit)).not.toContain('2023');
    askedShelves();
    const seen = watch(visit);
    t.views.set(both);
    await passing(t, 1_000);
    expect(askedShelves()).toEqual([2]);
    expect(rowsIn(visit)).toContain('2023');
    expect(seen).not.toContain('asking');
  });

  it('one that leaves takes its rows along at once, and nothing is asked', async () => {
    const { t, open, askedShelves } = await setupOrigins({ 1: ONE, 2: TWO });
    const visit = await open('movie/from/ar/2024');
    askedShelves();
    const seen = watch(visit);
    await t.view.chooseAccount(t.id(1));
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    await passing(t, 1_000);
    expect(seen.every((one) => one.startsWith('[ar/2024] '))).toBe(true);
    expect(askedShelves()).toEqual([]);
  });

  it('while a filter is being answered: the rail stays too, and has both answers in the end', async () => {
    const { t, open, answer } = await setupOrigins({ 1: ONE, 2: TWO });
    await t.view.chooseAccount(t.id(1));
    const visit = await open();
    const seen = watch(visit);
    answer.ms = () => 400;
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 100);
    await t.view.chooseAll();
    await passing(t, 200);
    // What was there before the filter, until the one that was there has answered.
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    await passing(t, 1_500);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2023']);
    expect(seen).not.toContain('asking');
    expect(seen.every((one) => one.includes(' all 2026'))).toBe(true);
  });

  it('nobody of before is left: another rail is decided', async () => {
    const { t, open } = await setupOrigins({
      1: ONE,
      2: { 'FR | FILMS': [filmOf(9, 2020, 'fr')] },
    });
    await t.view.chooseAccount(t.id(1));
    const visit = await open();
    t.use(2);
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('fr/all');
    expect(rowsIn(visit)).toEqual(['all', '2020']);
  });
});

describe('adult titles switched off', () => {
  const ADULT = 'movie/from/all/adult';
  /** A list of them, or titles that are marked in another one. */
  const LISTED: Panel = { 'FR | FILMS': [filmOf(1, 2026, 'fr')], 'XXX | FILMS': films(50, 2) };
  const MARKED: Panel = {
    'FR | FILMS': [filmOf(1, 2026, 'fr'), filmOf(2, 1999, 'fr', { adult: true })],
  };

  it.each([
    ['a list', LISTED],
    ['marked titles', MARKED],
  ])('while the section is open on them (%s): gone at once, row and cards', async (_, panel) => {
    const s = await setupOrigins({ 1: panel });
    const { t, open, answer } = s;
    await t.choices.of(t.key(1)).setShowAdult(true);
    const visit = await open(ADULT);
    // Not by a screen that follows the rail: the cards are gone by themselves too.
    const adult = s.cards.open(railIn(visit).open.opens);
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('all/adult');
    expect(cardsNow(t, adult).length).toBeGreaterThan(0);
    // Nobody has to answer for it.
    answer.ms = () => 60_000;
    await t.choices.of(t.key(1)).setShowAdult(false);
    expect(openIn(visit)).toBe('all/all');
    expect(rowsIn(visit)).not.toContain('adult');
    expect(JSON.stringify(adult.state.get())).not.toContain('Example');
    await passing(t, 4_000);
    expect(JSON.stringify(adult.state.get())).not.toContain('Example');
    expect(JSON.stringify(visit.state.get())).not.toContain('adult');
  });

  it.each([
    ['a list', LISTED],
    ['marked titles', MARKED],
  ])(
    'since the section was left on them (%s): never there again, at a new start either',
    async (_, panel) => {
      const { t, open, origins, start } = await setupOrigins({ 1: panel });
      await t.choices.of(t.key(1)).setShowAdult(true);
      const left = await open(ADULT);
      expect(openIn(left)).toBe('all/adult');
      left.close();
      await t.choices.of(t.key(1)).setShowAdult(false);
      for (const rails of [origins.movie, start('movie')]) {
        const visit = rails.open(ADULT);
        const seen = watch(visit);
        await passing(t, 2_000);
        expect(openIn(visit)).toBe('all/all');
        expect(seen.join()).not.toContain('adult');
        visit.close();
      }
    },
  );

  it('in one of two libraries: the other’s are still there', async () => {
    const { t, open } = await setupOrigins({
      1: MARKED,
      2: { 'EN | CINEMA': [filmOf(7, 2001, 'en'), filmOf(8, 2002, 'en', { adult: true })] },
    });
    for (const n of [1, 2]) await t.choices.of(t.key(n)).setShowAdult(true);
    const visit = await open(ADULT);
    await t.choices.of(t.key(1)).setShowAdult(false);
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('all/adult');
    await t.choices.of(t.key(2)).setShowAdult(false);
    expect(openIn(visit)).toBe('all/all');
  });

  it('a row of all languages that is lost gives way as any other: to All years', async () => {
    const { t, origins } = await setupOrigins({ 1: LISTED });
    for (const row of ['uhd', '2010-2019', 'adult']) {
      const visit = origins.movie.open(`movie/from/all/${row}`);
      await passing(t, 1_000);
      expect(openIn(visit)).toBe('all/all');
      expect(rowsIn(visit)).toEqual(['all', '2026']);
      visit.close();
    }
  });

  it('a row that the household took off the rail goes at once too', async () => {
    const { open, choices } = await setupOrigins({
      1: { 'AR | FILMS': [filmOf(1, 2026, 'ar')], 'AR | CONCERTS': [filmOf(2, 2025, 'ar')] },
    });
    const visit = await open('movie/from/ar/music');
    expect(openIn(visit)).toBe('ar/music');
    await choices.hide('movie/ar/music');
    expect(openIn(visit)).toBe('ar/all');
    expect(rowsIn(visit)).not.toContain('music');
  });
});

describe('a row that only lists’ names make, before they are known', () => {
  const MUSIC = 'movie/from/ar/music';
  const ONE: Panel = { 'AR | FILMS': [filmOf(1, 2026, 'egypt'), filmOf(2, 2024, 'egypt')] };
  const CONCERTS: Panel = { 'AR | CONCERTS': [filmOf(61, 2023, 'egypt')] };

  it('asks nothing and is loading, then has its own lists’ cards', async () => {
    const s = await setupOrigins({ 1: ONE, 2: CONCERTS });
    const { t, origins, questions } = s;
    t.transport.pace = (n) => (n === 2 ? 1_500 : 0);
    const visit = origins.movie.open(MUSIC);
    const cards = showCards(s, visit);
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('ar/music');
    expect(railIn(visit).open.opens).toMatchObject({ where: null, lists: null, awaits: 'lists' });
    expect(cards().state.get()).toEqual({ s: 'loading' });
    cards().retry();
    cards().hold(1);
    expect(questions).toEqual([]);
    await passing(t, 4_000);
    expect(openIn(visit)).toBe('ar/music');
    expect(railIn(visit).open.opens.awaits).toBeUndefined();
    expect(cardsNow(t, cards())).toEqual(['2:61']);
    // The entry's own question of US-72, and never the whole language's.
    expect(questions.length).toBeGreaterThan(0);
    expect(questions.every(({ request }) => request.where?.origins === undefined)).toBe(true);
  });

  it('gives way to All years when no account has it, once all have answered', async () => {
    const s = await setupOrigins({ 1: ONE, 2: { 'FR | FILMS': [filmOf(9, 2020, 'fr')] } });
    const { t, origins, questions } = s;
    t.transport.pace = (n) => (n === 2 ? 1_500 : 0);
    const visit = origins.movie.open(MUSIC);
    const cards = showCards(s, visit);
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('ar/music');
    expect(questions).toEqual([]);
    await passing(t, 4_000);
    expect(openIn(visit)).toBe('ar/all');
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    expect(cardsNow(t, cards()).length).toBeGreaterThan(0);
  });

  it('when the indexes are known and the lists are not: it waits for the lists', async () => {
    const { t, origins, open } = await setupOrigins({ 1: { ...ONE, ...CONCERTS } });
    (await open()).close();
    const visit = origins.movie.open(MUSIC);
    expect(openIn(visit)).toBe('ar/music');
    await passing(t, 1_000);
    expect(openIn(visit)).toBe('ar/music');
  });

  it('fails when the lists can’t be known, says so, and is asked again at will', async () => {
    const s = await setupOrigins({ 1: ONE, 2: CONCERTS });
    const { t, origins, questions } = s;
    t.transport.failing.add('2:get_vod_categories');
    const visit = origins.movie.open(MUSIC);
    const cards = showCards(s, visit);
    await passing(t, 12_000);
    expect(openIn(visit)).toBe('ar/music');
    expect(
      numbersOf(
        t,
        railIn(visit).notes.map(({ accountId }) => accountId),
      ),
    ).toEqual([2]);
    expect(cards().state.get()).toMatchObject({
      s: 'failed',
      accountId: t.id(2),
      error: { code: 'PROVIDER_DOWN' },
    });
    expect(questions).toEqual([]);
    t.transport.failing.clear();
    visit.retry();
    await passing(t, 2_000);
    expect(openIn(visit)).toBe('ar/music');
    expect(cardsNow(t, cards())).toEqual(['2:61']);
  });

  it('with a filter on there is no such row: All years at once', async () => {
    const { t, open, origins } = await setupOrigins({ 1: { ...ONE, ...CONCERTS } });
    const visit = await open(MUSIC);
    visit.filter({ ...NO_FILTERS, ratingMin: 7 });
    visit.close();
    const again = origins.movie.open(MUSIC);
    const seen = watch(again);
    await passing(t, 1_000);
    expect(openIn(again)).toMatch(/^ar\/all/);
    expect(seen.join()).not.toContain('music');
  });
});

describe('nobody answers', () => {
  const ONE: Panel = {
    'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' }), filmOf(2, 2024, 'egypt')],
  };

  it('behind a rail that is known: Try again asks, and says so until somebody answers', async () => {
    const { t, open, origins, answer, askedShelves } = await setupOrigins({ 1: ONE });
    (await open()).close();
    answer.ms = () => 60_000;
    const visit = origins.movie.open();
    await passing(t, 3_500);
    expect(railIn(visit).isAway).toBe(true);
    askedShelves();
    visit.retry();
    await passing(t, 100);
    expect(askedShelves()).toEqual([1]);
    expect(railIn(visit).isAway).toBe(true);
    await passing(t, 3_500);
    expect(railIn(visit).isAway).toBe(true);
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 500);
    expect(railIn(visit).isAway).toBe(false);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
  });

  it('a change of filters that every index refuses leaves the rail as it was, and says so', async () => {
    const { t, open, answer } = await setupOrigins({ 1: ONE });
    const visit = await open();
    answer.status = () => 500;
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    expect(railIn(visit)).toMatchObject({ isAway: true, isAsking: false });
    answer.status = () => undefined;
    visit.retry();
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026']);
    expect(railIn(visit).isAway).toBe(false);
  });

  it('once the filter that was refused is off again, the home server is asked, and is there', async () => {
    const { t, open, answer } = await setupOrigins({ 1: ONE });
    const visit = await open();
    answer.status = () => 500;
    visit.filter({ ...NO_FILTERS, genres: ['comedy'] });
    await passing(t, 1_000);
    expect(railIn(visit).isAway).toBe(true);
    answer.status = () => undefined;
    visit.filter(NO_FILTERS);
    await passing(t, 1_000);
    expect(rowsIn(visit)).toEqual(['all', '2026', '2024']);
    expect(railIn(visit)).toMatchObject({ isAway: false, isAsking: false });
  });

  it('today’s rail stays when an account joins: which rail it is, the next opening says', async () => {
    const { t, open, origins, answer } = await setupOrigins({
      1: ONE,
      2: { 'AR | CINEMA': [filmOf(61, 2023, 'egypt')] },
    });
    await t.view.chooseAccount(t.id(1));
    answer.ms = () => 60_000;
    const visit = await open(undefined, 4_000);
    expect(visit.state.get().s).toBe('today');
    const seen = watch(visit);
    await t.view.chooseAll();
    await passing(t, 4_000);
    expect(new Set(seen)).toEqual(new Set(['today']));
    visit.close();
    answer.ms = () => 20;
    const next = origins.movie.open();
    await passing(t, 1_000);
    expect(rowsIn(next)).toEqual(['all', '2026', '2024', '2023']);
  });
});

it.each(Array.from({ length: 12 }, (_, seed) => seed + 1))(
  'whatever happens, in whatever order: the open row is there, and nothing that is switched off (%i)',
  async (seed) => {
    const random = randomOf(seed);
    const among = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)] as T;
    const s = await setupOrigins(
      {
        1: {
          'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' }), filmOf(2, 1994, 'tunisia')],
          'AR | CONCERTS': [filmOf(3, 2025, 'ar')],
        },
        2: { 'FR | FILMS': [filmOf(4, 2024, 'fr'), filmOf(5, 2024, 'fr', { adult: true })] },
        3: { 'XXX | FILMS': films(50, 2), 'FR | 4K UHD': [filmOf(6, 2023, 'fr', { score: 700 })] },
        4: { 'EN | FILMS 2019': films(60, 2) },
      },
      { indexed: [1, 2, 3], had: true },
    );
    const { t, origins, answer } = s;
    const everyone = t.views.get();
    let visit = origins.movie.open();
    let adults = new Set<number>();
    const wrong: string[] = [];
    const check = (): void => {
      const now = visit.state.get();
      if (now.s !== 'ready') return;
      const { top, entries, open } = now.rail;
      const ids = entries.map(({ id }) => id);
      if (new Set(ids).size !== ids.length) wrong.push(`twice: ${ids.join()}`);
      if (!entries.includes(open) && open !== top) wrong.push(`open, and not there: ${open.id}`);
      for (const { row, opens } of entries) {
        if (row.by === 'theme' && opens.from !== undefined) wrong.push(`whole: ${row.theme}`);
      }
    };
    const shows = (): boolean =>
      visit.state.get().s === 'ready' && JSON.stringify(visit.state.get()).includes('all/adult');
    visit.state.subscribe(check);
    for (let step = 0; step < 30; step += 1) {
      const now = visit.state.get();
      const rail = now.s === 'ready' ? now.rail : undefined;
      const act = among(['hold', 'enter', 'filter', 'who', 'adult', 'again', 'retry', 'server']);
      if (act === 'hold' && rail !== undefined) visit.hold(among(rail.entries).id);
      if (act === 'enter' && rail !== undefined) visit.enter(among(rail.places));
      if (act === 'filter') {
        visit.filter(among([NO_FILTERS, { ...NO_FILTERS, genres: ['comedy' as const] }]));
      }
      if (act === 'who') t.views.set(everyone.filter((one) => one.isActive || random() < 0.6));
      if (act === 'adult') {
        const n = among([2, 3]);
        const isOn = !adults.has(n);
        adults = new Set([...adults].filter((one) => one !== n).concat(isOn ? [n] : []));
        await t.choices.of(t.key(n)).setShowAdult(isOn);
        if (adults.size === 0 && shows()) wrong.push('adult, and switched off');
      }
      if (act === 'again') {
        visit.close();
        visit = origins.movie.open(
          among([rail?.open.id, 'movie/from/all/adult', 'movie/from/ar/music']),
        );
        visit.state.subscribe(check);
      }
      if (act === 'retry') visit.retry();
      if (act === 'server') {
        const ms = among([20, 20, 500, 60_000]);
        answer.ms = () => ms;
      }
      await passing(t, among([0, 50, 300, 2_000]));
      check();
      if (adults.size === 0 && shows()) wrong.push('adult, and switched off');
    }
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 10_000);
    const end = visit.state.get();
    if (end.s === 'ready' && end.rail.isAsking) wrong.push('asks for ever');
    if (end.s === 'asking') wrong.push('never decided');
    expect(wrong).toEqual([]);
  },
);
