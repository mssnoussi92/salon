// What an actor's page and the row of actors can ask the home server (US-75; ADR-0024 §9.2), as the
// contract's own answers give it (./indexes.test-support.ts): what it must settle before a screen or a
// route is built on it. The device's part is UI-23's PR 5. Every title and every person is invented.
import { afterEach, describe, expect, it } from 'vitest';
import { parsePersonId, toAppError, type PersonId } from '../../domain/index.ts';
import type { TitlesRequest } from '../../ports/index.ts';
import { personOf, setupIndexed } from './indexes.test-support.ts';
import { closeTitles, passing, type Panel } from './titles.test-support.ts';

afterEach(closeTitles);

const [MARCHELIN, NAMESAKE, SAMIR, STRANGER, GONE] = [1, 2, 3, 4, 5];
const PEOPLE = {
  [MARCHELIN]: { name: 'Théo Marchelin', hasPhoto: true },
  [NAMESAKE]: { name: 'Théo Marchelin', hasPhoto: false },
  [SAMIR]: { name: 'سمير الورداني', hasPhoto: true },
  [STRANGER]: { name: 'Nobody Here', hasPhoto: false },
};

const ONE: Panel = {
  'FR | Films': [
    { id: '1', name: 'Lantern (2019)', cast: [[MARCHELIN, 'Le capitaine Brenn'], [SAMIR]] },
    { id: '2', name: 'Harbour (2026)', cast: [[MARCHELIN]] },
    { id: '3', name: 'Quince', cast: [[MARCHELIN, 'Self']] },
    { id: '4', name: 'Umbrella (2024)', cast: [[NAMESAKE]] },
    { id: '5', name: 'Kettle (2025)' },
    { id: '6', name: 'Thimble (2025)', adult: true, cast: [[MARCHELIN]] },
  ],
  'FR | Hidden': [{ id: '7', name: 'Cloud (2023)', cast: [[MARCHELIN]] }],
};
const TWO: Panel = {
  'AR | Films': [
    { id: '1', name: 'Jasmine (2021)', cast: [[SAMIR], [MARCHELIN]] },
    { id: '2', name: 'Lantern (2019)', cast: [[MARCHELIN]] },
  ],
};

const filmsWith = (who: number, more: Partial<TitlesRequest> = {}): TitlesRequest => ({
  kind: 'movie',
  where: { person: personOf(who) },
  order: 'year',
  excludeCategoryIds: [],
  includeAdultItems: false,
  offset: 0,
  limit: 100,
  ...more,
});

async function setup(sorted: readonly number[] = [1, 2]) {
  const s = await setupIndexed({ 1: ONE, 2: TWO }, { sorted, people: PEOPLE, indexed: [1, 2] });
  const done = async <T>(asked: Promise<T>): Promise<T> => {
    asked.catch(() => undefined);
    await passing(s.t, 1_000);
    return asked;
  };
  const statusOf = async (asked: Promise<unknown>): Promise<number | undefined> => {
    try {
      await done(asked);
      return 200;
    } catch (caught) {
      return toAppError(caught, 'search').httpStatus;
    }
  };
  return {
    ...s,
    done,
    statusOf,
    cast: (n: number, itemId: string) => s.people.cast(s.indexId(n), { kind: 'movie', itemId }),
    titles: (n: number, request: TitlesRequest) => s.index.titles(s.indexId(n), request),
  };
}

describe('who plays in a title', () => {
  it('has each person with an ID, a name as it is written, and the role when there is one', async () => {
    const { done, cast } = await setup();
    expect(await done(cast(1, '1'))).toEqual({
      people: [
        {
          ...{ person: personOf(MARCHELIN), name: 'Théo Marchelin', hasPhoto: true },
          role: 'Le capitaine Brenn',
        },
        { person: personOf(SAMIR), name: 'سمير الورداني', hasPhoto: true },
      ],
    });
  });

  it('tells "nobody" from "nobody can tell yet"', async () => {
    const { done, cast } = await setup([1]);
    expect(await done(cast(1, '5'))).toEqual({ people: [] });
    expect(await done(cast(2, '1'))).toEqual({ people: [], isSorted: false });
  });
});

describe('the titles with somebody', () => {
  it('are the newest first, one without a year last, without what the household hides', async () => {
    const { done, titles } = await setup();
    const hidden = filmsWith(MARCHELIN, { excludeCategoryIds: ['2'] });
    const page = await done(titles(1, hidden));
    expect(page.items.map(({ title }) => title)).toEqual(['Harbour', 'Lantern', 'Quince']);
    expect(page).toMatchObject({ total: 3, scores: [2026, 2019, 0] });
    expect(page.isSorted).toBeUndefined();
  });

  it('are another person’s when the name is the same', async () => {
    const { done, titles } = await setup();
    const page = await done(titles(1, filmsWith(NAMESAKE)));
    expect(page.items.map(({ title }) => title)).toEqual(['Umbrella']);
  });

  it('of two accounts go into one order by their years', async () => {
    const { done, titles } = await setup();
    const pages = await done(
      Promise.all([1, 2].map((n) => titles(n, filmsWith(MARCHELIN, { limit: 2 })))),
    );
    const all = pages.flatMap(({ items, scores = [] }) =>
      items.map(({ title }, at) => [title, scores[at] ?? 0] as const),
    );
    expect(all.sort(([, a], [, b]) => b - a)).toEqual([
      ...[['Harbour', 2026] as const, ['Cloud', 2023] as const],
      ...[['Jasmine', 2021] as const, ['Lantern', 2019] as const],
    ]);
  });

  it('tells "none here" from "nobody can tell yet"', async () => {
    const { done, titles } = await setup([1]);
    const none = await done(titles(1, filmsWith(STRANGER)));
    expect([none.total, none.isSorted]).toEqual([0, undefined]);
    const unsaid = await done(titles(2, filmsWith(MARCHELIN)));
    expect([unsaid.items, unsaid.total, unsaid.isSorted]).toEqual([[], 0, false]);
  });
});

describe('what an error is about', () => {
  it('the film database is silent: 503 wherever somebody is asked about, and never an empty answer', async () => {
    const s = await setup();
    s.answer.isDatabaseSilent = true;
    const person = personOf(MARCHELIN);
    expect(await s.statusOf(s.cast(1, '1'))).toBe(503);
    expect(await s.statusOf(s.people.person(person))).toBe(503);
    expect(await s.statusOf(s.people.photo(person, 'row'))).toBe(503);
    expect(await s.statusOf(s.titles(1, filmsWith(MARCHELIN)))).toBe(503);
    // The other questions don't need it.
    expect(await s.statusOf(s.titles(1, filmsWith(MARCHELIN, { where: {} })))).toBe(200);
  });

  it('an ID that the home server never gave: 404, but 400 in a question of titles, where a 404 is "no such index"', async () => {
    const s = await setup();
    const nobody = parsePersonId('f'.repeat(32)) as PersonId;
    expect(await s.statusOf(s.people.person(nobody))).toBe(404);
    expect(await s.statusOf(s.people.photo(nobody, 'window'))).toBe(404);
    const where = { person: nobody };
    expect(await s.statusOf(s.titles(1, filmsWith(MARCHELIN, { where })))).toBe(400);
  });

  it('somebody whom the film database has no more: 404, and no title has them', async () => {
    const s = await setup();
    expect(await s.statusOf(s.people.person(personOf(GONE)))).toBe(404);
    const page = await s.done(s.titles(1, filmsWith(GONE)));
    expect(page).toMatchObject({ items: [], total: 0, scores: [] });
    // Which isn't "nobody can tell yet".
    expect(page.isSorted).toBeUndefined();
  });

  it('somebody without a photo: 404, as their name says already', async () => {
    const s = await setup();
    const [known, without] = [personOf(SAMIR), personOf(NAMESAKE)];
    expect(await s.done(s.people.person(without))).toMatchObject({ hasPhoto: false });
    expect(await s.statusOf(s.people.photo(without, 'row'))).toBe(404);
    expect(await s.done(s.people.photo(known, 'row'))).toMatchObject({ type: 'image/jpeg' });
  });
});
