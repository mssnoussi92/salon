// The order of a pass (CMP-06; US-73 AC5; docs/briefs/CMP-06.md §5). Every title is invented.
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { yearByte } from '../search-index/facts.ts';
import type { LackingTitle } from '../search-index/fill-file.ts';
import { createPlan, plannedOf, type PlannedQuestion } from './plan.ts';

const YEAR = 2026;

function planned(
  name: string,
  { year = 0, genres = 0, addedAt = 0, askedDaysAgo = undefined as number | undefined } = {},
  kind: 'movie' | 'series' = 'movie',
): PlannedQuestion {
  const item: ItemSummary = { kind, id: name, name, title: name, categoryIds: [], addedAt };
  const own = { ratings: 0, years: year === 0 ? 0 : yearByte(year), genres };
  const title: LackingTitle = { item, categoryTags: [], isAdult: false, own };
  const question = { kind, words: name, by: { number: 7 } };
  return plannedOf(title, question, name, YEAR, askedDaysAgo);
}
const orderOf = (all: readonly PlannedQuestion[], most = 100) => {
  const plan = createPlan(most);
  for (const one of all) plan.add(one);
  const { questions, isCut } = plan.done();
  return { keys: questions.map(({ key }) => key), isCut };
};

describe('the order of a pass', () => {
  it('films of three years without a genre, series of them, then all others, newest added first', () => {
    const { keys, isCut } = orderOf([
      planned('asked long ago', { year: 2026, askedDaysAgo: 151 }),
      planned('old film', { year: 1999, addedAt: 9 }),
      planned('with a genre', { year: 2026, genres: 1, addedAt: 10 }),
      planned('series of 2025', { year: 2025, addedAt: 8 }, 'series'),
      planned('film of 2024', { year: 2024, addedAt: 1 }),
      planned('film of 2026', { year: 2026, addedAt: 2 }),
      planned('film of 2023', { year: 2023, addedAt: 11 }),
      planned('film without a year', { addedAt: 7 }),
      planned('film of a year to come', { year: 2027, addedAt: 6 }),
      planned('asked longer ago', { year: 2026, askedDaysAgo: 170 }),
    ]);
    expect(keys).toEqual([
      'film of 2026',
      'film of 2024',
      'series of 2025',
      'film of 2023',
      'with a genre',
      'old film',
      'film without a year',
      'film of a year to come',
      'asked longer ago',
      'asked long ago',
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
