// The order of a pass (CMP-08, K7; US-73 AC5; docs/briefs/CMP-08.md §2). Every title is invented.
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { yearByte } from '../search-index/facts.ts';
import type { FileTitle } from '../search-index/fill-file.ts';
import type { NextQuestion } from './answer.ts';
import { createPlan, plannedOf, type PlannedQuestion } from './plan.ts';
import type { TmdbQuestion } from './question.ts';

interface Options {
  readonly year?: number;
  readonly addedAt?: number;
  readonly why?: NextQuestion['why'];
  readonly askedDaysAgo?: number;
  readonly kind?: 'movie' | 'series';
}
function planned(
  name: string,
  { year, addedAt = 0, why = 'new', askedDaysAgo, kind = 'movie' }: Options = {},
): PlannedQuestion {
  const item: ItemSummary = { kind, id: name, name, title: name, categoryIds: [], addedAt };
  const own = { ratings: 0, years: yearByte(year), genres: 0 };
  const title: FileTitle = { item, categoryTags: [], isAdult: false, own };
  const question = { kind, words: name, by: { number: 7 } };
  const next = { question, why, ...(askedDaysAgo === undefined ? {} : { askedDaysAgo }) };
  return plannedOf(title, [question], next, name);
}
const orderOf = (all: readonly PlannedQuestion[], most = 100) => {
  const plan = createPlan(most);
  for (const one of all) plan.add(one);
  const { questions, isCut } = plan.done();
  return { keys: questions.map(({ key }) => key), isCut };
};

describe('the order of a pass', () => {
  it('2020 and later, then the numbers that aren’t confirmed, then all others, newest added first', () => {
    const { keys, isCut } = orderOf([
      planned('asked long ago', { year: 2026, why: 'again', askedDaysAgo: 151 }),
      planned('old film', { year: 1999, addedAt: 9 }),
      planned('of before, without its language', { year: 2019, addedAt: 8, why: 'incomplete' }),
      planned('old, its number is wrong', { year: 1999, addedAt: 1, why: 'unconfirmed' }),
      planned('its number is wrong', { addedAt: 3, why: 'unconfirmed' }),
      planned('series of 2025', { year: 2025, addedAt: 8, kind: 'series' }),
      planned('film of 2020', { year: 2020, addedAt: 1 }),
      planned('film of 2026', { year: 2026, addedAt: 12 }),
      planned('of 2024, its number is wrong', { year: 2024, addedAt: 5, why: 'unconfirmed' }),
      planned('film of 2019', { year: 2019, addedAt: 11 }),
      planned('film without a year', { addedAt: 7 }),
      planned('asked longer ago', { year: 2026, why: 'again', askedDaysAgo: 170 }),
    ]);
    expect(keys).toEqual([
      ...['film of 2026', 'series of 2025', 'of 2024, its number is wrong', 'film of 2020'],
      ...['its number is wrong', 'old, its number is wrong'],
      ...['film of 2019', 'old film', 'of before, without its language', 'film without a year'],
      ...['asked longer ago', 'asked long ago'],
    ]);
    expect(isCut).toBe(false);
  });

  it('asks a title of several accounts once, at its best place', () => {
    const { keys } = orderOf([
      planned('fog', { year: 1999, addedAt: 1 }),
      planned('other', { year: 2025, addedAt: 5 }),
      planned('fog', { year: 2026, addedAt: 9 }),
      planned('fog', { year: 2026, addedAt: 2 }),
    ]);
    expect(keys).toEqual(['fog', 'other']);
  });

  it('a question by the number has the one by the name for when it finds nothing (K5)', () => {
    const item: ItemSummary = {
      kind: 'movie',
      id: '1',
      name: 'Fog',
      title: 'Fog',
      categoryIds: [],
    };
    const title = {
      item,
      categoryTags: [],
      isAdult: false,
      own: { ratings: 0, years: 0, genres: 0 },
    };
    const byNumber: TmdbQuestion = { kind: 'movie', words: 'fog', by: { number: 7 } };
    const byName: TmdbQuestion = { ...byNumber, by: { text: 'Fog', languages: ['en-US'] } };
    const both = [byNumber, byName];
    const first = plannedOf(title, both, { question: byNumber, why: 'new' }, 'a');
    expect(first).toMatchObject({ question: byNumber, otherwise: byName });
    const second = plannedOf(title, both, { question: byName, why: 'unconfirmed' }, 'b');
    expect(second).toMatchObject({ question: byName });
    expect(second).not.toHaveProperty('otherwise');
  });

  it('keeps no more than a stretch can ask, the first ones, and says that there are more', () => {
    const all = Array.from({ length: 1_000 }, (_, at) =>
      planned(`film ${at}`, { year: 2026, addedAt: (at * 7) % 1_000 }),
    );
    const { keys, isCut } = orderOf(all, 10);
    expect(isCut).toBe(true);
    const newest = Array.from({ length: 10 }, (_, at) => 999 - at);
    expect(keys).toEqual(newest.map((added) => all.find(({ order }) => order === -added)?.key));
    expect(orderOf(all, 1_000).isCut).toBe(false);
  });
});
