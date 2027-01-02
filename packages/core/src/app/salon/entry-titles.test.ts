// The films and series of Salon's entries with the accounts' indexes (US-72 PR 6; PRD US-72 AC9, AC11;
// ADR-0024 §6), over ./indexes.test-support.ts. By the lists alone: ./title-reading.test.ts. Invented
// names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import type { GenreId } from '../../domain/index.ts';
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

  it('X1 a smaller package under the same names is asked by itself: no film is missing', async () => {
    const { t, open, askedIndexes } = await setupIndexed(
      {
        1: { 'FR | ACTION': dated(100, 2, 9), 'FR | COMEDY': films(200, 1) },
        2: { 'FR | ACTION': dated(100, 3, 9), 'FR | COMEDY': films(200, 2) },
      },
      { servers: { 2: 1 } },
    );
    await open(ACTION);
    await passing(t, 1_000);
    askedIndexes();
    const { visit } = await open('movie/fr/comedy');
    await passing(t, 1_000);
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    expect(cardsNow(t, visit)).toEqual(['1:200 2:200', '2:201']);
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
      countGenres: true,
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

  /** The themes under the entry, as the screen has them. */
  const under = (state: SalonTitlesState): readonly string[] =>
    state.s === 'ready'
      ? (state.narrowBy ?? []).map(({ by }) => (by.by === 'theme' ? by.id : by.by))
      : [];

  it('X4 the genres of a year are those that every index asked has counted', async () => {
    const film = (id: string, genre: GenreId, year = 2025): Title => ({
      ...{ id, name: `Example ${id} (${String(year)})`, genre },
    });
    const { t, open, cards, answer, questions } = await setupIndexed({
      1: {
        'FR | FILMS 2025': [film('1', 'comedy'), film('2', 'western'), film('3', 'horror', 2019)],
      },
      2: { 'EN | FILMS': [film('4', 'drama'), film('5', 'comedy')] },
      3: { 'EN | FILMS': [film('6', 'crime')] },
    });
    answer.ms = (n) => (n === 1 ? 20 : 1_500);
    answer.status = (n) => (n === 3 ? 503 : undefined);
    const { entry, visit } = await open('movie/all/2025');
    const seen = watch(visit);
    await passing(t, 1_000);
    expect(cardsNow(t, visit).sort()).toEqual(['1:1', '1:2']);
    expect(under(visit.state.get())).toEqual([]);
    await passing(t, 1_000);
    // In the rail's order, all at once; none for the genre of another year, nor of an index that failed.
    expect(under(visit.state.get())).toEqual(['action', 'comedy', 'drama']);
    expect(new Set(seen.map((state) => under(state).join()))).toEqual(
      new Set(['', 'action,comedy,drama']),
    );

    questions.length = 0;
    const state = readyIn(visit);
    const comedy = state.narrowBy?.[1];
    if (comedy === undefined) throw new Error('no row');
    const row = cards.open(entry, comedy);
    await passing(t, 3_000);
    expect(cardsNow(t, row).sort()).toEqual(['1:1', '2:5']);
    expect(questions[0]?.request).toMatchObject({
      where: { yearFrom: 2025, yearTo: 2025, genres: ['comedy'] },
    });
    expect(questions.every(({ request }) => request.countGenres === undefined)).toBe(true);
    expect(under(row.state.get())).toEqual([]);
  });

  describe('X4b the lists are first: the genres come later in the same visit, once', () => {
    const film = (id: string, genre: GenreId): Title => ({
      ...{ id, name: `Example ${id} (2025)`, genre },
    });
    const TWO = {
      1: { 'FR | FILMS 2025': [film('1', 'comedy'), film('2', 'western')] },
      2: { 'EN | FILMS 2025': [film('4', 'drama')] },
    };
    /** The genres that were under the year, one after another. */
    const each = (seen: readonly SalonTitlesState[]): readonly string[] =>
      seen.map((state) => under(state).join()).filter((one, at, all) => one !== all[at - 1]);

    it('from indexes that are slow', async () => {
      const { t, open, answer } = await setupIndexed(TWO);
      answer.ms = (n) => (n === 1 ? 1_800 : 2_600);
      const { visit } = await open('movie/all/2025');
      const seen = watch(visit);
      await passing(t, 2_300);
      const before = cardsNow(t, visit);
      expect([...before].sort()).toEqual(['1:1', '1:2', '2:4']);
      expect(under(visit.state.get())).toEqual([]);
      await passing(t, 1_000);
      expect(each(seen)).toEqual(['', 'action,comedy,drama']);
      expect(cardsNow(t, visit)).toEqual(before);
    });

    it('from a companion that says only then what it can do', async () => {
      const { t, open, said, questions } = await setupIndexed(TWO);
      const can = said.get();
      said.set(null);
      const { visit } = await open('movie/all/2025');
      const seen = watch(visit);
      await passing(t, 1_000);
      const before = cardsNow(t, visit);
      expect(before).toHaveLength(3);
      expect(questions).toEqual([]);
      said.set(can);
      await passing(t, 1_000);
      expect(each(seen)).toEqual(['', 'action,comedy,drama']);
      expect(cardsNow(t, visit)).toEqual(before);
      // One question for each account, and none for a second time.
      expect(questions.map(({ n }) => n)).toEqual([1, 2]);
    });

    it('when an account has its index only then, and the rail says the entry again', async () => {
      const { t, open, have, answer } = await setupIndexed(TWO, { indexed: [1] });
      answer.ms = () => 1_500;
      const { entry, visit } = await open('movie/all/2025');
      const seen = watch(visit);
      await passing(t, 1_200);
      expect(cardsNow(t, visit)).toHaveLength(3);
      have.add(2);
      visit.update(entry);
      await passing(t, 3_000);
      expect(each(seen)).toEqual(['', 'action,comedy,drama']);
    });

    it('also for who comes back among the cards of the lists', async () => {
      const { t, open, said } = await setupIndexed(TWO);
      const can = said.get();
      said.set(null);
      const first = await open('movie/all/2025');
      await passing(t, 1_000);
      const before = cardsNow(t, first.visit);
      first.visit.hold(2);
      first.visit.close();
      said.set(can);
      const { visit } = await open('movie/all/2025');
      expect(cardsNow(t, visit)).toEqual(before);
      await passing(t, 1_000);
      expect(under(visit.state.get())).toEqual(['action', 'comedy', 'drama']);
      expect(cardsNow(t, visit)).toEqual(before);
    });

    it('without those of an index that is silent for 3 s, and none when all are', async () => {
      const { t, open, answer } = await setupIndexed(TWO);
      answer.ms = (n) => (n === 1 ? 1_500 : 60_000);
      const one = await open('movie/all/2025');
      const seen = watch(one.visit);
      await passing(t, 10_000);
      expect(each(seen)).toEqual(['', 'action,comedy']);

      const other = await setupIndexed(TWO);
      other.answer.ms = () => 3_500;
      const { visit } = await other.open('movie/all/2025');
      const all = watch(visit);
      await passing(other.t, 10_000);
      expect(cardsNow(other.t, visit)).toHaveLength(3);
      expect(each(all)).toEqual(['']);
    });

    it('when the companion went before it had answered, and is back', async () => {
      const { t, open, said, answer } = await setupIndexed(TWO);
      const can = said.get();
      answer.ms = () => 500;
      const { entry, visit } = await open('movie/all/2025');
      said.set(null);
      visit.update(entry);
      await passing(t, 1_000);
      const before = cardsNow(t, visit);
      expect(before).toHaveLength(3);
      said.set(can);
      await passing(t, 1_000);
      expect(under(visit.state.get())).toEqual(['action', 'comedy', 'drama']);
      expect(cardsNow(t, visit)).toEqual(before);
    });

    it('nothing is asked once the year is left', async () => {
      const { t, open, said, questions } = await setupIndexed(TWO);
      const can = said.get();
      said.set(null);
      const { visit } = await open('movie/all/2025');
      await passing(t, 1_000);
      visit.close();
      said.set(can);
      await passing(t, 1_000);
      expect(questions).toEqual([]);
    });
  });

  it('X4 without an index a year has no genres under it', async () => {
    const { t, open } = await setupIndexed(
      { 1: { 'FR | FILMS 2025': [{ id: '1', name: 'Larkhollow (2025)', genre: 'comedy' }] } },
      { capabilities: null },
    );
    const { visit } = await open('movie/all/2025');
    await passing(t, 1_000);
    expect(readyIn(visit).rows).toHaveLength(1);
    expect(readyIn(visit).narrowBy).toBeUndefined();
  });

  it('X4a a year in French: the language and the year together, with its own genres', async () => {
    const { t, open, cards, questions } = await setupIndexed({
      1: {
        'FR | FILMS 2025': [
          { id: '1', name: 'Larkhollow (2025)', genre: 'comedy' },
          { id: '2', name: 'Brindlemere (2025)', genre: 'drama' },
        ],
        'EN | FILMS 2025': [{ id: '3', name: 'Mossgate (2025)', genre: 'horror' }],
        'FR | COMEDY': [{ id: '4', name: 'Fernhollow (2025)' }],
      },
    });
    const { entry, visit } = await open('movie/fr/2025');
    await passing(t, 1_000);
    expect(questions[0]?.request.where).toEqual({
      ...{ languages: ['fr'], yearFrom: 2025, yearTo: 2025 },
    });
    expect(cardsNow(t, visit).sort()).toEqual(['1:1', '1:2', '1:4']);
    expect(under(visit.state.get())).toEqual(['comedy', 'drama']);
    // "French comedies of 2025".
    const row = cards.open(entry, readyIn(visit).narrowBy?.[0]);
    await passing(t, 1_000);
    expect(cardsNow(t, row).sort()).toEqual(['1:1', '1:4']);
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

  it.each([true, false])(
    'a film marked adult by one account alone: out once a list says it, there while no index does (shown: %s)',
    async (showAdult) => {
      const panels: Readonly<Record<number, Panel>> = {
        1: {
          'FR | ACTION': [
            { id: '1', name: 'Larkhollow (2021)', added: 3 },
            { id: '2', name: 'Brindlemere (2021)', added: 2 },
          ],
        },
        2: {
          'FR | ACTION': [
            { id: '3', name: 'Brindlemere (2021)', adult: true, added: 2 },
            { id: '4', name: 'Mossgate (2021)', added: 1 },
            { id: '5', name: 'Fernhollow (2021)', adult: true, added: 1 },
          ],
        },
      };
      const cardsBy = async (indexed: readonly number[]): Promise<string[]> => {
        const { t, open, questions } = await setupIndexed(panels, { indexed });
        for (const n of [1, 2]) await choicesOf(t, n).setShowAdult(showAdult);
        const { visit } = await open(ACTION);
        await passing(t, 4_000);
        // No request is made to find out.
        expect(questions.every(({ request }) => !request.includeAdultItems)).toBe(true);
        const now = cardsNow(t, visit);
        closeTitles();
        return now;
      };
      expect(await cardsBy([1, 2])).toEqual(['1:1', '1:2', '2:4']);
      expect(await cardsBy([1])).toEqual(['1:1', '2:4']);
      expect(await cardsBy([2])).toEqual(['2:4', '1:1', '1:2']);
      expect(await cardsBy([])).toEqual(['1:1', '2:4']);
    },
  );

  it('once known, it doesn’t come back while the lists are read again', async () => {
    const { t, open, rails } = await setupIndexed(
      {
        1: { 'FR | ACTION': dated(100, 60, 90), 'FR | ACTION 2': dated(500, 1, 1) },
        2: {
          'FR | ACTION': [
            { id: '9', name: 'Example 105 (2021)', adult: true },
            { id: '10', name: 'Mossgate (2021)' },
          ],
        },
      },
      { indexed: [1] },
    );
    const { entry, visit } = await open(ACTION);
    await passing(t, 500);
    visit.hold(61);
    await passing(t, 3_000);
    expect(cardsNow(t, visit)).toHaveLength(61);
    expect(cardsNow(t, visit)).not.toContain('1:105');
    const seen = watch(visit);

    // Its index is asked again, then the other account's list; and the entry is opened again.
    const [, second] = rails.movie.categories(t.id(1));
    if (second === undefined) throw new Error('no list');
    await choicesOf(t, 1).setOverride('movie', second, 'hide');
    visit.update(entry);
    await passing(t, 3_000);
    visit.close();
    const again = await open(ACTION);
    seen.push(...watch(again.visit));
    await passing(t, 3_000);
    const drawn = seen.flatMap((state) => (state.s === 'ready' ? [state.rows] : []));
    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.flatMap(namesOf)).not.toContain('Example 105 (2021)');
    expect(namesOf(readyIn(again.visit).rows)).toContain('Mossgate (2021)');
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
        'أفلام غير مترجمة': [{ id: '5', name: 'Fernhollow (2021)', genre: 'action' }],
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

  it('a home server that has been asked too often: the lists are there, and it is asked again', async () => {
    const { t, open, answer, askedIndexes } = await setupIndexed({
      1: { 'FR | ACTION': films(100, 3), 'FR | COMEDY': films(300, 2) },
      2: { 'FR | ACTION': films(200, 3), 'FR | COMEDY': films(400, 2) },
    });
    answer.perMinute = 0;
    const { visit } = await open(ACTION);
    await passing(t, 3_000);
    expect(readyIn(visit).rows).toHaveLength(6);
    expect(askedIndexes()).toEqual(['1 0', '2 0']);
    visit.close();

    // One has answered: the other's titles are on their way, and its lists wait for them.
    answer.perMinute = 1;
    await passing(t, 60_000);
    const next = await open('movie/fr/comedy');
    await passing(t, 3_000);
    expect(readyIn(next.visit).reading.rest).toBe('coming');
    expect(cardsNow(t, next.visit)).toEqual(['1:300', '1:301']);
    answer.perMinute = Infinity;
    await passing(t, 60_000);
    expect(askedIndexes()).toEqual(['1 0', '2 0', '2 0']);
    expect(cardsNow(t, next.visit)).toEqual(['1:300', '1:301', '2:400', '2:401']);
    expect(readyIn(next.visit).reading.rest).toBe('none');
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

  it.each([20, 2_000, 2_500])(
    'an entry opened again after one account got a film and a new index, which answers after %i ms',
    async (ms) => {
      const { t, panels, built, open, answer } = await setupIndexed({
        1: { 'FR | ACTION': dated(1_000, 30, 900) },
        2: { 'FR | ACTION': dated(5_000, 10, 880) },
      });
      const first = await open(ACTION);
      await passing(t, 2_000);
      const before = cardsNow(t, first.visit);
      expect(before).toHaveLength(40);
      first.visit.close();

      panels[1] = { 'FR | ACTION': [...dated(1_900, 1, 950), ...dated(1_000, 30, 900)] };
      built.set(1, 2);
      answer.ms = (n) => (n === 1 ? ms : 20);
      const { visit } = await open(ACTION);
      const seen = watch(visit);
      await passing(t, 5_000);
      // Nobody has touched anything: the new film is there, behind the others.
      expect(moved(seen)).toBeUndefined();
      expect(cardsNow(t, visit)).toEqual([...before, '1:1900']);
    },
  );

  it('a `settle` that needs a page which isn’t there yet isn’t done by itself once that page comes', async () => {
    const { t, open, answer } = await setupIndexed({
      1: { 'FR | ACTION': dated(1_000, 300, 900) },
      2: { 'FR | ACTION': dated(5_000, 250, 1_300) },
    });
    answer.ms = (n) => (n === 2 ? 2_500 : 20);
    const { visit } = await open(ACTION);
    await passing(t, 2_000);
    visit.hold(200);
    await passing(t, 1_000);
    const seen = watch(visit);
    // The second account has given a part of its films: fewer than the cards that are there.
    visit.settle();
    expect(cardsNow(t, visit)[0]).toBe('1:1000');
    await passing(t, 10_000);
    expect(readyIn(visit).rows.length).toBeGreaterThanOrEqual(200);
    expect(readyIn(visit).waiting).toBeGreaterThan(100);
    expect(moved(seen)).toBeUndefined();
  });

  it('a list that the household hides leaves at once, and the others stay in their places', async () => {
    const { t, entry, open } = await setupIndexed({
      1: { 'FR | ACTION': dated(100, 2, 9), 'FR | ACTION HD': dated(200, 2, 8.5) },
      2: { 'FR | ACTION': films(500, 2) },
    });
    const { visit } = await open(ACTION);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toHaveLength(6);
    const choices = choicesOf(t, 1);
    const hidden = (await entry(ACTION)).lists?.members.find(
      ({ category }) => category.name === 'FR | ACTION HD',
    );
    if (hidden === undefined) throw new Error('no list');
    const seen = watch(visit);
    await choices.setOverride('movie', hidden.category, 'hide');
    visit.update(await entry(ACTION));
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101', '2:500', '2:501']);
    for (const state of seen.slice(1)) {
      if (state.s !== 'ready') continue;
      const ids = state.rows.map(({ sources: [{ item }] }) => item.id);
      expect(ids).not.toContain('200');
    }
  });

  it('the lists of an account that the rail brings later come after what is there', async () => {
    const { t, entry, cards } = await setupIndexed(
      { 1: { 'FR | ACTION': dated(100, 2, 9) }, 2: { 'FR | ACTION': films(500, 2) } },
      { indexed: [1] },
    );
    const whole = await entry(ACTION);
    const [first] = whole.lists?.members ?? [];
    if (whole.lists === null || first === undefined) throw new Error('no list');
    const visit = cards.open({ ...whole, lists: { ...whole.lists, members: [first] } });
    const seen = watch(visit);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101']);
    expect(readyIn(visit).reading).toEqual({ read: 0, lists: 0, rest: 'none' });
    visit.update(whole);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101', '2:500', '2:501']);
    expect(moved(seen)).toBeUndefined();
  });

  it('left and opened again, it is there at once with nothing asked; another entry lets it go', async () => {
    const { t, open, cards, askedIndexes } = await setupIndexed(
      {
        1: { 'FR | ACTION': dated(100, 2, 9), 'FR | COMEDY': films(300, 1) },
        2: { 'FR | ACTION': films(500, 2) },
      },
      { indexed: [1] },
    );
    const { entry, visit } = await open(ACTION);
    await passing(t, 1_000);
    const before = readyIn(visit).rows;
    askedIndexes();
    visit.close();
    t.clear();
    const again = cards.open(entry);
    expect(readyIn(again).rows).toEqual(before);
    await passing(t, 1_000);
    expect(askedIndexes()).toEqual([]);
    expect(asked(t)).toEqual([]);
    await open('movie/fr/comedy');
    await passing(t, 1_000);
    again.hold(2);
    const next = cards.open(entry);
    expect(next.state.get()).toEqual({ s: 'loading' });
    cards.forget();
  });

  it('a row under an entry asks for its lists alone', async () => {
    const { t, entry, cards, questions } = await setupIndexed({
      1: {
        'AR | ACTION EGYPT': films(100, 2),
        'AR | ACTION SYRIA': films(200, 2),
        'AR | ACTION': films(300, 2),
      },
    });
    const whole = await entry('movie/ar/action');
    const row = whole.narrowBy.find(({ by }) => by.by === 'country' && by.id === 'eg');
    if (row === undefined) throw new Error('no row');
    const visit = cards.open(whole, row);
    await passing(t, 1_000);
    expect(questions[0]?.request).toMatchObject({ where: null, alsoIn: ['1'] });
    expect(cardsNow(t, visit)).toEqual(['1:100', '1:101']);
  });

  it('an account read to its bound says that there is more, however few cards its copies make', async () => {
    const copies = (from: number, name: string): Title[] =>
      Array.from({ length: 130 }, (_, at) => ({
        id: String(from + at),
        name: `Example ${String(at)}${name} (2021)`,
        added: 2_000 - at,
      }));
    const panels: Readonly<Record<number, Panel>> = {
      1: { 'FR | ACTION': copies(10_000, ''), 'FR | ACTION 4K': copies(20_000, ' 4K') },
      2: { 'FR | ACTION': [{ id: '1', name: 'Larkhollow (2021)', added: 1 }] },
    };
    // Beside another index, and with the lists of an account behind it.
    for (const indexed of [[1, 2], [1]]) {
      const { t, open } = await setupIndexed(panels, {
        indexed,
        pages: { titles: 50, maxTitles: 200 },
      });
      const { visit } = await open(ACTION);
      for (let held = 0; held <= 130; held += 30) {
        visit.hold(held);
        await passing(t, 300);
      }
      await passing(t, 5_000);
      const { rows, reading } = readyIn(visit);
      expect(rows).toHaveLength(101);
      expect(namesOf(rows)).toContain('Larkhollow (2021)');
      expect(reading.rest).toBe('over');
      closeTitles();
    }
  });

  it('for any accounts, times and refusals: no card moves, none is lost, and it ends', async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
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

  it('whatever the household does meanwhile: nothing hidden shows, and it always ends', async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = randomOf(seed);
      const upTo = (count: number): number => Math.floor(random() * count);
      const isAdultEntry = seed % 3 === 0;
      const list = (n: number, at: number, adult: boolean): Title[] =>
        Array.from({ length: 1 + upTo(50) }, (_, film) => ({
          id: String(n * 10_000 + at * 1_000 + film),
          name: `Example ${String(film * at)} (2021)`,
          added: upTo(60),
          adult: adult || random() < 0.2,
        }));
      const panels = Object.fromEntries(
        [1, 2].map((n) => [
          n,
          {
            'FR | ACTION': list(n, 1, false),
            'FR | ACTION HD': list(n, 2, false),
            'FR | ADULT 18+': list(n, 3, true),
          },
        ]),
      );
      const s = await setupIndexed(panels, { indexed: [1, 2].filter(() => random() < 0.7) });
      const { t } = s;
      for (const n of [1, 2]) await choicesOf(t, n).setShowAdult(true);
      const id = isAdultEntry ? 'movie/all/adult' : ACTION;
      const events: string[] = [];
      const hidden = new Set<string>();
      let isSettled = true;
      const look = (state: SalonTitlesState): void => {
        if (state.s !== 'ready') return;
        for (const { accountId, item } of state.rows.flatMap(({ sources }) => sources)) {
          const n = t.number(accountId);
          const { showAdult } = choicesOf(t, n).state.get();
          const isMarked = item.adult === true;
          // A list that is read leaves once the others are joined again (./reading.ts).
          const isOut = isSettled && hidden.has(`${String(n)} ${item.categoryIds.join()}`);
          if ((isMarked && !showAdult) || isOut) {
            wrong.push(`seed ${String(seed)}: ${item.id} after ${events.join(', ')}`);
            return;
          }
        }
      };
      let entry = await s.entry(id);
      s.answer.ms = () => upTo(4) * 600;
      s.answer.status = () => (random() < 0.2 ? 503 : undefined);
      let visit = s.cards.open(entry);
      let stop = visit.state.subscribe(look);
      for (let step = 0; step < 10; step += 1) {
        const n = 1 + upTo(2);
        const event = ['hold', 'adult', 'hide', 'reopen', 'settle', 'play', 'wait'][upTo(7)] ?? '';
        events.push(`${event} ${String(n)}`);
        if (event === 'hold') visit.hold(upTo(80));
        if (event === 'settle') visit.settle();
        if (event === 'play') s.playback.set({ s: random() < 0.5 ? 'playing' : 'idle' });
        if (event === 'adult') {
          const { showAdult } = choicesOf(t, n).state.get();
          await choicesOf(t, n).setShowAdult(!showAdult);
        }
        if (event === 'hide') {
          const [category] = s.rails.movie.categories(t.id(n));
          const key = `${String(n)} 1`;
          if (category === undefined) throw new Error('no list');
          if (!hidden.delete(key)) hidden.add(key);
          isSettled = false;
          await choicesOf(t, n).setOverride('movie', category, hidden.has(key) ? 'hide' : null);
        }
        if (event === 'adult' || event === 'hide') {
          // As the rail does: the entry anew, or none.
          const next = await s.entry(id).catch(() => null);
          if (next === null) break;
          entry = next;
          visit.update(entry);
        }
        if (event === 'reopen') {
          stop();
          visit.close();
          await passing(t, 300);
          visit = s.cards.open(entry);
          stop = visit.state.subscribe(look);
        }
        await passing(t, event === 'hide' ? 500 : 0);
        isSettled = true;
        look(visit.state.get());
        await passing(t, upTo(3) * 500);
      }
      // Nothing plays, and everybody has had the time to answer: it is there, or it says why not.
      s.playback.set({ s: 'idle' });
      visit.hold(1_000);
      await passing(t, 12_000);
      const last = visit.state.get();
      const isShown = isAdultEntry
        ? [1, 2].some((n) => choicesOf(t, n).state.get().showAdult)
        : true;
      if (isShown && (last.s === 'loading' || (last.s === 'ready' && last.reading.rest !== 'none')))
        wrong.push(
          `seed ${String(seed)}: ends ${JSON.stringify({ ...last, rows: 0 })} after ${events.join(', ')}`,
        );
      s.cards.forget();
      closeTitles();
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});
