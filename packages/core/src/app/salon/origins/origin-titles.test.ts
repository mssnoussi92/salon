// The cards of the rail by language and by year (US-74; ADR-0024 §1.3, §6.1), over invented accounts and
// indexes: each title once, the best by their scores, and what an entry that isn't whole says.
import { afterEach, describe, expect, it } from 'vitest';
import {
  asked,
  cardsNow,
  closeTitles,
  films,
  moved,
  passing,
  readyIn,
  watch,
  type Title,
} from '../titles.test-support.ts';
import { cardsOf } from './cards-of.ts';
import { closeOrigins, filmOf, railIn, setupOrigins } from './origins.test-support.ts';
import { NO_FILTERS } from './places.ts';

afterEach(() => {
  closeOrigins();
  closeTitles();
});

const YEAR = 'movie/from/ar/2026';
/** `count` Egyptian films of 2026 from the number `from`, the first one added last, and the best. */
const egyptian = (from: number, count: number, added = 1_000, score = 900): Title[] =>
  Array.from({ length: count }, (_, at) =>
    filmOf(from + at, 2026, 'egypt', { added: added - at, score: score - at }),
  );

describe('the cards', () => {
  it('are each title once over the accounts, the newest first, and no list is read', async () => {
    const { t, openEntry, askedIndexes } = await setupOrigins({
      1: { 'AR | FILMS': [filmOf(1, 2026, 'egypt', { added: 9 }), filmOf(2, 2025, 'egypt')] },
      2: {
        'AR | CINEMA': [
          filmOf(3, 2026, 'tunisia', { added: 7 }),
          { id: '77', name: 'Example 1 (2026)', added: 8, origin: { groups: ['ar'], places: [] } },
        ],
      },
    });
    const { visit, number } = await openEntry(YEAR);
    expect(cardsNow(t, visit)).toEqual(['1:1 2:77', '2:3']);
    expect(number()).toEqual({ count: 2, isWhole: true });
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    expect(asked(t)).toEqual([]);
  });

  it('are asked for by the rail’s own question: no list beside it, and what the rail leaves out', async () => {
    const { t, openEntry, questions, rails } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 2), 'XXX | FILMS': egyptian(50, 1) },
    });
    const { visit } = await openEntry('movie/from/ar/egypt/2026');
    expect(rails.movie.categories(t.id(1))).toHaveLength(2);
    expect(questions.map(({ request }) => request)).toEqual([
      {
        ...{
          kind: 'movie',
          where: { origins: ['ar'], regions: ['egypt'], yearFrom: 2026, yearTo: 2026 },
        },
        ...{ excludeCategoryIds: ['2'], includeAdultItems: false, offset: 0, limit: 100 },
      },
    ]);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2']);
  });

  it('come a page at a time, as the person goes down, and none moves', async () => {
    const { t, openEntry, askedIndexes } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 150) },
      2: { 'AR | CINEMA': egyptian(1_001, 150, 1_000.5) },
    });
    const { visit, number } = await openEntry(YEAR);
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    expect(number()).toEqual({ count: 40, isWhole: false });
    const seen = watch(visit);
    for (let count = 40; count <= 300; count += 20) {
      visit.hold(count);
      await passing(t, 200);
    }
    expect(moved(seen)).toBeUndefined();
    expect(askedIndexes().sort()).toEqual(['1 100', '2 100']);
    expect(number()).toEqual({ count: 300, isWhole: true });
  });

  it('of the next row are its own: each row is a question, going back to one too', async () => {
    const { t, openEntry, cards, questions } = await setupOrigins({
      1: { 'AR | FILMS': [filmOf(1, 2026, 'egypt'), filmOf(2, 2025, 'egypt')] },
    });
    const { rail, visit } = await openEntry('movie/from/ar/all');
    expect(cardsNow(t, visit).sort()).toEqual(['1:1', '1:2']);
    let last = visit;
    for (const [row, of] of [
      ['movie/from/ar/2025', ['1:2']],
      ['movie/from/ar/2026', ['1:1']],
      ['movie/from/ar/2025', ['1:2']],
    ] as const) {
      last.close();
      rail.hold(row);
      last = cards.open(railIn(rail).open.opens);
      expect(last.state.get().s).toBe('loading');
      await passing(t, 500);
      expect(cardsNow(t, last)).toEqual(of);
    }
    expect(questions.map(({ request }) => request.where?.yearFrom)).toEqual([
      ...[undefined, 2025, 2026, 2025],
    ]);
  });

  it('a filter makes another entry, and the one before is let go', async () => {
    const { t, openEntry, cards } = await setupOrigins({
      1: {
        'AR | FILMS': [filmOf(1, 2026, 'egypt', { genre: 'comedy' }), filmOf(2, 2026, 'egypt')],
      },
    });
    const { rail, visit } = await openEntry(YEAR);
    expect(cardsNow(t, visit)).toHaveLength(2);
    visit.close();
    rail.filter({ ...NO_FILTERS, genres: ['comedy'] });
    const filtered = cards.open(railIn(rail).open.opens);
    expect(filtered.state.get().s).toBe('loading');
    await passing(t, 500);
    expect(cardsNow(t, filtered)).toEqual(['1:1']);
  });
});

describe('the Top 500 and Best rated', () => {
  it('are in one order by the scores of all the indexes (B11)', async () => {
    const { t, openEntry, questions } = await setupOrigins({
      1: {
        'AR | FILMS': [
          filmOf(1, 2026, 'egypt', { score: 700, added: 9 }),
          filmOf(2, 1994, 'egypt', { score: 900, added: 1 }),
          filmOf(3, 2025, 'egypt'),
        ],
      },
      2: {
        'EN | CINEMA': [
          filmOf(4, 1999, 'en', { score: 800, added: 5 }),
          { ...(filmOf(2, 1994, 'egypt', { score: 900 }) as object), id: '22' } as Title,
        ],
      },
    });
    const { visit, number } = await openEntry('movie/from/all/best');
    expect(questions.map(({ request: { order, where } }) => [order, where])).toEqual([
      ['top', {}],
      ['top', {}],
    ]);
    expect(cardsNow(t, visit)).toEqual(['1:2 2:22', '2:4', '1:1']);
    expect(number()).toEqual({ count: 3, isWhole: true });
    expect(JSON.stringify(visit.state.get())).not.toMatch(/score|[789]00/);
  });

  it('end at the 500th card, which makes them whole', async () => {
    const { t, openEntry, askedIndexes } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 400, 1_000, 3_000) },
      2: { 'AR | CINEMA': egyptian(1_001, 400, 1_000, 3_000) },
    });
    const { visit, number } = await openEntry('movie/from/all/best');
    for (let count = 40; count <= 560; count += 40) {
      visit.hold(count);
      await passing(t, 300);
    }
    expect(number()).toEqual({ count: 500, isWhole: true });
    expect(readyIn(visit).reading.rest).toBe('none');
    // 250 titles of each are enough.
    expect(askedIndexes().filter((one) => one.startsWith('1 '))).toEqual(['1 0', '1 100', '1 200']);
  });
});

describe('another writing of an index between two pages', () => {
  it('is read again as far as it had come: nothing twice, nothing missed, the new ones last', async () => {
    const { t, openEntry, askedIndexes, panels, filled } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 250) },
    });
    const { visit, number } = await openEntry(YEAR);
    askedIndexes();
    const seen = watch(visit);
    // The film database goes over it: two new ones before the second page, and one of the first has left.
    panels[1] = {
      'AR | FILMS': [...egyptian(900, 2, 2_000), ...egyptian(1, 250).filter((_, at) => at !== 10)],
    };
    filled.set(1, 3);
    for (let count = 40; count <= 300; count += 20) {
      visit.hold(count);
      await passing(t, 300);
    }
    expect(askedIndexes()).toEqual(['1 100', '1 0', '1 200']);
    expect(moved(seen)).toBeUndefined();
    const ids = cardsNow(t, visit).map((one) => Number(one.slice(2)));
    expect(ids).toEqual([...Array.from({ length: 250 }, (_, at) => at + 1), 900, 901]);
    expect(number()).toEqual({ count: 252, isWhole: true });
  });
});

describe('the accounts', () => {
  it('of the same lists are asked once, and each copy is on its card', async () => {
    const { t, open, openEntry, askedIndexes } = await setupOrigins(
      { 1: { 'AR | FILMS': egyptian(1, 2) }, 2: { 'AR | FILMS': egyptian(1, 2) } },
      { servers: { 2: 1 } },
    );
    (await open()).close();
    const { visit, number } = await openEntry(YEAR);
    expect(askedIndexes()).toEqual(['1 0']);
    expect(cardsNow(t, visit)).toEqual(['1:1 2:1', '1:2 2:2']);
    expect(number()).toEqual({ count: 2, isWhole: true });
  });

  it('one whose lists are known later joins the entry that is open, and moves nothing', async () => {
    const { t, open, cards } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 2) },
      2: { 'AR | CINEMA': egyptian(50, 2, 500) },
    });
    t.transport.pace = (n) => (n === 2 ? 2_000 : 0);
    const rail = await open(YEAR, 500);
    const visit = cards.open(railIn(rail).open.opens);
    await passing(t, 500);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2']);
    expect(cardsOf(visit.state.get(), railIn(rail)).isWhole).toBe(false);
    const seen = watch(visit);
    let { opens } = railIn(rail).open;
    rail.state.subscribe(() => {
      const next = railIn(rail).open.opens;
      if (next !== opens) visit.update(next);
      opens = next;
    });
    await passing(t, 3_000);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2', '2:50', '2:51']);
    expect(moved(seen)).toBeUndefined();
    expect(cardsOf(visit.state.get(), railIn(rail))).toEqual({ count: 4, isWhole: true });
  });
});

describe('who doesn’t answer', () => {
  it('one silent index is a note, and the entry isn’t whole; it is asked again at will', async () => {
    const { t, open, cards, answer } = await setupOrigins({
      1: { 'AR | FILMS': egyptian(1, 2) },
      2: { 'AR | CINEMA': egyptian(50, 2, 500) },
    });
    const rail = await open(YEAR);
    answer.ms = (n) => (n === 2 ? 60_000 : 20);
    const visit = cards.open(railIn(rail).open.opens);
    await passing(t, 3_500);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2']);
    expect(readyIn(visit).notes.map(({ accountId, error }) => [accountId, error.code])).toEqual([
      [t.id(2), 'COMPANION_UNAVAILABLE'],
    ]);
    expect(cardsOf(visit.state.get(), railIn(rail)).isWhole).toBe(false);
    expect(asked(t)).toEqual([]);
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 500);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2', '2:50', '2:51']);
    expect(cardsOf(visit.state.get(), railIn(rail))).toEqual({ count: 4, isWhole: true });
  });

  it('nobody: it has failed, and no list is read in its place', async () => {
    const { t, open, cards, answer } = await setupOrigins({ 1: { 'AR | FILMS': egyptian(1, 2) } });
    const rail = await open(YEAR);
    answer.ms = () => 60_000;
    const visit = cards.open(railIn(rail).open.opens);
    await passing(t, 2_500);
    expect(visit.state.get().s).toBe('loading');
    await passing(t, 1_000);
    expect(visit.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'COMPANION_UNAVAILABLE' },
    });
    expect(asked(t)).toEqual([]);
    answer.ms = () => 20;
    visit.retry();
    await passing(t, 500);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2']);
  });
});

describe('an account by the names of its lists', () => {
  it('gives the lists that say the entry, after the others’ titles', async () => {
    const { t, openEntry } = await setupOrigins(
      {
        1: { 'AR | FILMS': egyptian(1, 2) },
        2: { 'AR | EGYPT 2026': films(500, 2), 'AR | EGYPT 2019': films(600, 2) },
      },
      { indexed: [1] },
    );
    const { visit, number } = await openEntry(YEAR);
    expect(cardsNow(t, visit)).toEqual(['1:1', '1:2', '2:500', '2:501']);
    expect(asked(t)).toEqual(['2:1']);
    // No name says where the films of its other lists belong: never whole, and nothing more is coming.
    expect(number()).toEqual({ count: 4, isWhole: false });
    expect(readyIn(visit).reading.rest).toBe('none');
  });

  it('has nothing among the best, and All years of all languages is all its lists', async () => {
    const s = await setupOrigins(
      { 1: { 'AR | FILMS': egyptian(1, 2) }, 2: { 'AR | EGYPT 2019': films(600, 2) } },
      { indexed: [1] },
    );
    const best = await s.openEntry('movie/from/all/best');
    expect(cardsNow(s.t, best.visit)).toEqual(['1:1', '1:2']);
    expect(asked(s.t)).toEqual([]);
    best.visit.close();
    best.rail.close();
    const all = await s.openEntry('movie/from/all/all');
    expect(cardsNow(s.t, all.visit)).toEqual(['1:1', '1:2', '2:600', '2:601']);
    expect(all.number()).toEqual({ count: 4, isWhole: true });
  });
});
