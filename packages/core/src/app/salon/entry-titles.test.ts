// The films and series of Salon's entries with the accounts' indexes (US-72 PR 6; PRD US-72 AC9, AC11;
// ADR-0024 §6), over ./indexes.test-support.ts. By the lists alone: ./title-reading.test.ts. Invented
// names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import { TITLES } from '../smart/smart-titles.test-support.ts';
import type { TestGrouped } from '../sources/grouped-live.test-support.ts';
import { setupIndexed } from './indexes.test-support.ts';
import { SALON_READING } from './limits.ts';
import {
  ACTION,
  asked,
  cardsNow,
  closeTitles,
  films,
  moved,
  namesOf,
  passing,
  randomOf,
  readyIn,
  watch,
  type Panel,
  type Title,
} from './titles.test-support.ts';
import type { SalonTitlesState } from './types.ts';

afterEach(closeTitles);

/** Films from the number `from`, newest first from day `day`. */
const dated = (from: number, count: number, day: number): Title[] =>
  films(from, count).map((one, at) => ({ ...(one as Exclude<Title, string>), added: day - at }));
const choicesOf = (t: TestGrouped, n: number) => t.choices.of(t.key(n));

describe('who answers', () => {
  it('the indexes: one list of all the accounts, newest first, and no list is read', async () => {
    const { t, open, askedIndexes } = await setupIndexed({
      1: { 'FR | ACTION': dated(100, 3, 9) },
      2: { 'FR | ACTION': [{ id: '7', name: 'Larkhollow (2021)', added: 8.5 }] },
    });
    const { visit } = await open(ACTION);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '2:7', '1:101', '1:102']);
    expect(readyIn(visit).reading).toEqual({ read: 0, lists: 0, rest: 'none' });
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    expect(asked(t)).toEqual([]);
  });

  it('X1 one index is asked for accounts that have the same lists (R1), else one for each', async () => {
    const panel: Panel = {
      'FR | ACTION': dated(100, 3, 9),
      'FR | COMEDY': dated(200, 3, 9),
      'AR | DRAMA': dated(300, 3, 9),
    };
    const { t, open, askedIndexes } = await setupIndexed(
      { 1: panel, 2: panel, 3: panel },
      { sharing: { 2: 3 }, servers: { 2: 1 } },
    );
    // Nothing says yet that they are the same: the answers do.
    const first = await open(ACTION);
    await passing(t, 1_000);
    expect(askedIndexes()).toEqual(['1 0', '2 0', '3 0']);
    // One stream is on one card, under each login; the third account's server is another one.
    expect(cardsNow(t, first.visit)[0]).toBe('1:100 2:100 3:100');

    const { visit } = await open('movie/fr/comedy');
    await passing(t, 1_000);
    expect(askedIndexes()).toEqual(['1 0', '3 0']);
    expect(cardsNow(t, visit)[0]).toBe('1:200 2:200 3:200');
    expect(readyIn(visit).rows[0]?.sources[1]).toMatchObject({
      accountId: t.id(2),
      libraryKey: t.key(2),
      itemKey: `${t.key(2)}|movie|200`,
    });

    // One hides a list that the other shows: what is asked isn't the same.
    await choicesOf(t, 2).setSelection({ fr: true, ar: false, en: true, sub: true });
    await passing(t, 1_000);
    askedIndexes();
    await open(ACTION);
    await passing(t, 1_000);
    expect(askedIndexes()).toEqual(['1 0', '2 0', '3 0']);
  });

  it('X1 the one that answers for the others fails: the next one is asked in its place', async () => {
    const panel: Panel = {
      'FR | ACTION': dated(100, 3, 9),
      'FR | COMEDY': dated(200, 3, 9),
    };
    const { t, open, askedIndexes, answer } = await setupIndexed(
      { 1: panel, 2: panel },
      { sharing: { 2: 1 }, servers: { 2: 1 } },
    );
    await open(ACTION);
    await passing(t, 1_000);
    askedIndexes();
    answer.status = (n) => (n === 1 ? 503 : undefined);
    const { visit } = await open('movie/fr/comedy');
    await passing(t, 900);
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    expect(cardsNow(t, visit)).toEqual(['1:200 2:200', '1:201 2:201', '1:202 2:202']);
    expect(asked(t)).toEqual([]);
  });

  it('X2 an account without an index gives its lists after the others’ titles', async () => {
    const { t, open } = await setupIndexed(
      {
        1: { 'FR | ACTION': dated(100, 3, 9) },
        2: { 'FR | ACTION': [...films(500, 2), 'Example 101 (2021)'] },
      },
      { indexed: [1] },
    );
    const { visit } = await open(ACTION);
    const seen = watch(visit);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['2:1']);
    // Its copy of a film that is there goes on that card.
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101 2:1003', '1:102', '2:500', '2:501']);
    expect(moved(seen)).toBeUndefined();
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 1, rest: 'none' });
  });

  it('X2 its lists are read near the end only, once the indexes have no more', async () => {
    const { t, open, askedIndexes } = await setupIndexed(
      { 1: { 'FR | ACTION': dated(1_000, 250, 900) }, 2: { 'FR | ACTION': films(5_000, 30) } },
      { indexed: [1] },
    );
    const { visit } = await open(ACTION);
    const seen = watch(visit);
    await passing(t, 5_000);
    expect(askedIndexes()).toEqual(['1 0']);
    expect(readyIn(visit).reading.rest).toBe('below');
    for (const count of [60, 120, 200]) {
      visit.hold(count);
      await passing(t, 500);
    }
    expect(askedIndexes()).toEqual(['1 100', '1 200']);
    expect(readyIn(visit).rows).toHaveLength(240);
    expect(asked(t)).toEqual([]);
    visit.hold(230);
    await passing(t, 500);
    expect(asked(t)).toEqual(['2:1']);
    expect(readyIn(visit).rows).toHaveLength(280);
    expect(moved(seen)).toBeUndefined();
  });
});

describe('what is asked', () => {
  it('X3 a year asks for that year only, whatever a list’s name says of it', async () => {
    const { t, open, questions } = await setupIndexed({
      1: {
        'FR | FILMS 2025': [
          { id: '1', name: 'Larkhollow (2025)' },
          { id: '2', name: 'Brindlemere (2019)' },
          { id: '3', name: 'Wickerdale' },
        ],
        'FR | COMEDY': [{ id: '4', name: 'Mossgate (2025)' }],
      },
    });
    const { visit } = await open('movie/all/2025');
    await passing(t, 1_000);
    expect(questions[0]?.request).toEqual({
      kind: 'movie',
      where: { yearFrom: 2025, yearTo: 2025 },
      excludeCategoryIds: [],
      includeAdultItems: false,
      offset: 0,
      limit: 100,
    });
    // The list's year counts for a title without one.
    expect(namesOf(readyIn(visit).rows).sort()).toEqual([
      'Larkhollow (2025)',
      'Mossgate (2025)',
      'Wickerdale',
    ]);
  });

  it('X6a no request but the adult entry’s own asks for adult items', async () => {
    const { t, open, rails, questions } = await setupIndexed({
      1: {
        'FR | ACTION': films(100, 1),
        'UNKNOWN WORDS': [{ id: '9', name: 'Larkhollow (2026)' }],
        'FR | ADULT 18+': [{ id: '5', name: 'Mossgate (2026)', genre: 'action' }],
        'FR | FILMS 2026': films(300, 1),
        'FR | 4K': films(400, 1),
      },
    });
    await choicesOf(t, 1).setShowAdult(true);
    const visit = rails.movie.open();
    await passing(t, 1_000);
    const state = visit.state.get();
    if (state.s !== 'ready') throw new Error(state.s);
    const { blocks, yearsByLanguage, adult } = state.rail;
    const ids = [...blocks.flatMap(({ entries }) => entries), ...yearsByLanguage].map(
      ({ category }) => category.id,
    );
    expect(ids.length).toBeGreaterThan(5);
    for (const id of ids) {
      await open(id);
      await passing(t, 200);
    }
    expect(questions).toHaveLength(ids.length);
    for (const { request } of questions) {
      expect(request).toMatchObject({ includeAdultItems: false, excludeCategoryIds: ['3'] });
      expect(request.alsoMarkedAdult).toBeUndefined();
    }
    questions.length = 0;
    expect(adult?.category.id).toBe('movie/all/adult');
    await open('movie/all/adult');
    await passing(t, 200);
    expect(questions[0]?.request).toMatchObject({
      where: null,
      alsoIn: ['3'],
      alsoMarkedAdult: true,
      includeAdultItems: true,
    });
  });

  it('X6c a title marked adult in an ordinary list is in the adult entry, and in no other', async () => {
    const { t, open } = await setupIndexed({
      1: {
        'FR | ACTION': [
          { id: '1', name: 'Larkhollow (2021)' },
          { id: '2', name: 'Brindlemere (2021)', adult: true },
        ],
        'FR | ADULT 18+': [{ id: '5', name: 'Mossgate (2020)' }],
      },
    });
    await choicesOf(t, 1).setShowAdult(true);
    const action = await open(ACTION);
    await passing(t, 1_000);
    expect(cardsNow(t, action.visit)).toEqual(['1:1']);
    const { visit } = await open('movie/all/adult');
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:2', '1:5']);

    // Hidden again: none of them stays, not for one drawing.
    const seen = watch(visit);
    await choicesOf(t, 1).setShowAdult(false);
    await passing(t, 1_000);
    expect(seen.slice(1).every((state) => state.s !== 'ready' || state.rows.length === 0)).toBe(
      true,
    );
    expect(visit.state.get().s).not.toBe('ready');
  });

  it('X7 a title of a list with an unknown name is under its own genre, language not said', async () => {
    const { t, open } = await setupIndexed({
      1: {
        ACTION: [{ id: '1', name: 'Larkhollow (2021)' }],
        'EXAMPLE+': [
          { id: '2', name: 'Brindlemere (2021)', genre: 'western' },
          { id: '3', name: 'Wickerdale (2021)', genre: 'comedy' },
          { id: '4', name: 'Mossgate (2021)', genre: 'action', langTags: ['fr'] },
        ],
        // Arabic letters place it with the Arabic lists: not here as well.
        'أفلام أجنبية': [{ id: '5', name: 'Fernhollow (2021)', genre: 'action' }],
      },
    });
    const { visit } = await open('movie/unsaid/action');
    await passing(t, 1_000);
    expect(cardsNow(t, visit).sort()).toEqual(['1:1', '1:2']);
    const other = await open('movie/ar/general');
    await passing(t, 1_000);
    expect(cardsNow(t, other.visit)).toEqual(['1:5']);
  });

  it('X7a a title marked in a language that is off stays with its list, language not said', async () => {
    const panel: Panel = {
      'EXAMPLE+': [{ id: '1', name: 'Larkhollow (2021)', genre: 'action', langTags: ['fr'] }],
    };
    const { t, open, questions } = await setupIndexed({
      1: { 'FR | ACTION': [{ id: '7', name: 'Mossgate (2021)' }], ...panel },
      2: { 'FR | ACTION': [{ id: '8', name: 'Fernhollow (2021)' }], ...panel },
    });
    await choicesOf(t, 2).setSelection({ fr: false, ar: true, en: true, sub: true });
    const action = await open(ACTION);
    await passing(t, 1_000);
    expect(cardsNow(t, action.visit).sort()).toEqual(['1:1', '1:7']);
    expect(questions.map(({ n }) => n)).toEqual([1]);
    const { visit } = await open('movie/unsaid/other');
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1 2:1']);
  });
});

describe('the companion is absent, slow, or answers less', () => {
  const both: Readonly<Record<number, Panel>> = {
    1: { 'FR | ACTION': dated(100, 3, 9) },
    2: { 'FR | ACTION': dated(200, 3, 9) },
  };

  it.each([
    ['none', null],
    ['one without Salon’s questions', TITLES],
  ])('X6b %s: it is asked nothing, and the lists are read at once', async (_, capabilities) => {
    const { t, open, questions } = await setupIndexed(both, { capabilities });
    const { visit } = await open(ACTION);
    await passing(t, 500);
    expect(questions).toEqual([]);
    expect(asked(t)).toEqual(['1:1', '2:1']);
    expect(readyIn(visit).rows).toHaveLength(6);
  });

  it('X5 until an index answers, the lists read by name are there: never an empty grid', async () => {
    const { t, open, answer, askedIndexes } = await setupIndexed(both);
    answer.ms = () => 2_500;
    const { entry, visit } = await open(ACTION);
    await passing(t, 1_500);
    const before = cardsNow(t, visit);
    expect(before).toHaveLength(6);
    // The answer comes, and moves nothing.
    const seen = watch(visit);
    await passing(t, 3_000);
    expect(cardsNow(t, visit)).toEqual(before);
    expect(moved(seen)).toBeUndefined();
    visit.close();

    // Opened again, it is there; but a Back from a film finds the grid as it was.
    askedIndexes();
    const again = open(ACTION);
    const { visit: next } = await again;
    expect(cardsNow(t, next)).toEqual(['1:100', '2:200', '1:101', '2:201', '1:102', '2:202']);
    expect(askedIndexes()).toEqual([]);
    expect(entry.where).toEqual({ languages: ['fr'], genres: ['action', 'war', 'western'] });
  });

  it('X5 left while the person was among the cards of the lists, it is as it was', async () => {
    const { t, open, answer } = await setupIndexed(both);
    answer.ms = () => 2_500;
    const { visit } = await open(ACTION);
    await passing(t, 1_500);
    const before = cardsNow(t, visit);
    visit.hold(4);
    await passing(t, 3_000);
    visit.close();
    const { visit: next } = await open(ACTION);
    expect(cardsNow(t, next)).toEqual(before);
  });

  it('an index that never answers, or refuses: its account gives its lists, and nothing loads for ever', async () => {
    const { t, open, answer } = await setupIndexed(both);
    answer.ms = (n) => (n === 2 ? 1_000_000 : 20);
    const { visit } = await open(ACTION);
    const seen = watch(visit);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101', '1:102']);
    await passing(t, 4_000);
    expect(cardsNow(t, visit)).toHaveLength(6);
    expect(readyIn(visit).reading.rest).toBe('none');
    expect(moved(seen)).toBeUndefined();

    answer.ms = () => 20;
    answer.status = () => 503;
    const all = await setupAgain();
    await passing(all.t, 500);
    expect(readyIn(all.visit).rows).toHaveLength(6);

    async function setupAgain() {
      closeTitles();
      const s = await setupIndexed(both);
      s.answer.status = () => 503;
      return { t: s.t, visit: (await s.open(ACTION)).visit };
    }
  });

  it('a file of the first format answers 404: its lists, and it isn’t asked again', async () => {
    const { t, open, answer, askedIndexes } = await setupIndexed({
      1: { 'FR | ACTION': films(100, 2), 'FR | COMEDY': films(200, 2) },
    });
    answer.status = () => 404;
    const { visit } = await open(ACTION);
    await passing(t, 500);
    expect(readyIn(visit).rows).toHaveLength(2);
    const next = await open('movie/fr/comedy');
    await passing(t, 500);
    expect(readyIn(next.visit).rows).toHaveLength(2);
    expect(askedIndexes()).toEqual(['1 0']);
  });

  it('what only an index can say fails when none answers, and Try again asks', async () => {
    const { t, entry, cards, answer } = await setupIndexed({ 1: { 'FR | ACTION': films(1, 1) } });
    const { category } = await entry(ACTION);
    answer.status = () => 503;
    const visit = cards.open({
      ...{ category, lists: null, narrowBy: [], folded: [] },
      where: { genres: ['action'] },
    });
    await passing(t, 500);
    expect(visit.state.get().s).toBe('failed');
    answer.status = () => undefined;
    visit.retry();
    await passing(t, 500);
    expect(readyIn(visit).rows).toHaveLength(1);
  });
});

describe('nothing moves', () => {
  it('an account that comes late adds its older films, and its newer ones at the end or on `settle`', async () => {
    const { t, open, answer } = await setupIndexed({
      1: { 'FR | ACTION': dated(100, 3, 8) },
      2: { 'FR | ACTION': [...dated(200, 1, 9), ...dated(300, 1, 1)] },
    });
    answer.ms = (n) => (n === 2 ? 800 : 20);
    const { visit } = await open(ACTION);
    const seen = watch(visit);
    await passing(t, 2_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101', '1:102', '2:300', '2:200']);
    expect(moved(seen)).toBeUndefined();
  });

  it('`settle` puts in order what waits while the indexes have more', async () => {
    const { t, open, answer } = await setupIndexed({
      1: { 'FR | ACTION': dated(1_000, 300, 900) },
      2: { 'FR | ACTION': dated(5_000, 2, 950) },
    });
    answer.ms = (n) => (n === 2 ? 800 : 20);
    const { visit } = await open(ACTION);
    const seen = watch(visit);
    await passing(t, 2_000);
    expect(readyIn(visit).waiting).toBe(2);
    expect(moved(seen)).toBeUndefined();
    visit.settle();
    expect(cardsNow(t, visit).slice(0, 3)).toEqual(['2:5000', '2:5001', '1:1000']);
    expect(readyIn(visit).waiting).toBeUndefined();
  });

  it('for any accounts, times and refusals: no card moves, none is lost, and it ends', async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomOf(seed);
      const numbers = [1, 2, 3, 4];
      const panels = Object.fromEntries(
        numbers.map((n) => [
          n,
          {
            'FR | ACTION': Array.from({ length: Math.floor(random() * 90) }, () => {
              const film = Math.floor(random() * 200);
              return {
                id: String(n * 1_000 + film),
                name: `Example ${String(film)} (2021)`,
                added: Math.floor(random() * 50),
              };
            }).filter(({ id }, at, all) => all.findIndex((one) => one.id === id) === at),
          },
        ]),
      );
      const s = await setupIndexed(panels, { indexed: numbers.filter(() => random() < 0.7) });
      const ms = numbers.map(() => random() * random() * 5_000);
      const refuses = numbers.map(() => random() < 0.2);
      s.answer.ms = (n) => ms[n - 1] ?? 0;
      s.answer.status = (n) => (refuses[n - 1] === true ? 503 : undefined);
      const { visit } = await s.open(ACTION);
      let held = 0;
      let before: readonly string[] = [];
      let problem: string | undefined;
      const look = (state: SalonTitlesState): void => {
        if (state.s !== 'ready') return;
        const now = state.rows.map(({ key, sources: [one] }) => `${key} ${one.itemKey}`);
        // The first screen, and what the person has reached.
        const kept = before.slice(0, Math.max(held, SALON_READING.aheadCards));
        if (kept.some((one, at) => one !== now[at])) problem ??= `at ${String(held)}`;
        before = now;
      };
      look(visit.state.get());
      visit.state.subscribe(look);
      for (let step = 0; step < 12; step += 1) {
        held = Math.min(step * 30, before.length);
        visit.hold(held);
        await passing(s.t, 700);
      }
      await flush();
      const { rows, reading } = readyIn(visit);
      const got = rows.flatMap(({ sources }) => sources.map(({ item }) => item.id)).sort();
      const all = Object.values(panels)
        .flatMap((panel) => panel['FR | ACTION'].map(({ id }) => id))
        .sort();
      expect({ seed, problem, got, rest: reading.rest }).toEqual({
        ...{ seed, problem: undefined, got: all, rest: 'none' },
      });
      s.cards.forget();
      closeTitles();
    }
  }, 60_000);
});
