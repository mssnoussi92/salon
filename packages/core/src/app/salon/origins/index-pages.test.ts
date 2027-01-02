// One index's pages in order, whatever it was written again between them (US-74; `TitlesPage.filledAt`).
import { describe, expect, it } from 'vitest';
import type { TitlesPage } from '../../../ports/index.ts';
import { createIndexPages, type AsksPage } from './index-pages.ts';

interface Index {
  ids: readonly number[];
  filledAt: number;
}

/** Titles whose day and score are their place from the end. */
function indexOf(index: Index) {
  const asks: number[] = [];
  const ask: AsksPage = (offset, limit) => {
    asks.push(offset);
    const { ids, filledAt } = index;
    const at = ids.slice(offset, offset + limit);
    const rankOf = (id: number): number => ids.length - ids.indexOf(id);
    const items = at.map((id) => ({
      ...{
        kind: 'movie',
        id: String(id),
        name: `Example ${String(id)}`,
        title: `Example ${String(id)}`,
      },
      ...{ categoryIds: [], langTags: [], addedAt: rankOf(id) },
    }));
    const page: unknown = {
      items,
      total: ids.length,
      builtAt: 1,
      filledAt,
      scores: at.map(rankOf),
    };
    return Promise.resolve(page as TitlesPage);
  };
  return { ask, asks };
}

const upTo = (count: number): number[] => Array.from({ length: count }, (_, at) => at + 1);

describe('the pages of one index', () => {
  it('give each title once, and never a larger number after a smaller one', async () => {
    const index: Index = { ids: upTo(7), filledAt: 1 };
    const { ask, asks } = indexOf(index);
    for (const isBest of [false, true]) {
      const pages = createIndexPages(isBest);
      const first = await pages.next(0, 3, ask);
      // The other way round now: every title has another place.
      index.ids = [...upTo(9)].reverse();
      index.filledAt += 1;
      const rest = [await pages.next(3, 3, ask), await pages.next(6, 3, ask)];
      const all = [first, ...rest].flatMap(({ items }) => items);
      expect(all.map(({ item }) => Number(item.id)).sort((a, b) => a - b)).toEqual(upTo(9));
      const values = all.map(({ value }) => value);
      expect(values).toEqual([...values].sort((a, b) => b - a));
      // What is new among those that were passed is after everything else.
      expect(all.slice(-3).map(({ item, value }) => [item.id, value])).toEqual([
        ['9', -1],
        ['8', -1],
        ['7', -1],
      ]);
      index.ids = upTo(7);
    }
    expect(asks.slice(0, 4)).toEqual([0, 3, 0, 6]);
  });

  it('give up on an index that is written again and again, and go on the next time', async () => {
    const index: Index = { ids: upTo(9), filledAt: 1 };
    const { ask } = indexOf(index);
    const pages = createIndexPages(false);
    await pages.next(0, 3, ask);
    const restless: AsksPage = (offset, limit) => {
      index.filledAt += 1;
      return ask(offset, limit);
    };
    await expect(pages.next(3, 3, restless)).rejects.toMatchObject({
      error: { code: 'COMPANION_UNAVAILABLE' },
    });
    const { items } = await pages.next(3, 3, ask);
    expect(items.map(({ item }) => item.id)).toEqual(['4', '5', '6']);
  });

  it('start anew from the first one', async () => {
    const { ask } = indexOf({ ids: upTo(2), filledAt: 1 });
    const pages = createIndexPages(false);
    const first = await pages.next(0, 3, ask);
    expect(await pages.next(0, 3, ask)).toEqual(first);
  });
});
