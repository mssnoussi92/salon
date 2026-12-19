// The four orders (US-26 AC3): stable, missing values last, A–Z by the interface language.
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { createSorter, isSortOrder, sortItems, SORT_ORDERS, titleCollator } from './sort.ts';

const item = (id: string, extra: Partial<ItemSummary> = {}): ItemSummary => ({
  kind: 'movie',
  id,
  name: id,
  title: id,
  categoryIds: ['1'],
  ...extra,
});

const ids = (list: readonly ItemSummary[]): string[] => list.map((entry) => entry.id);
const en = titleCollator('en-GB');

describe('sortItems', () => {
  const list = [
    item('a', { title: 'Été', addedAt: 100, rating: 7 }),
    item('b', { title: 'Part 10', rating: 0 }),
    item('c', { title: 'part 2', addedAt: 300, rating: 7 }),
    item('d', { title: 'Alpha', addedAt: 200, rating: 8.5 }),
    item('e', { title: 'zulu' }),
  ];

  it('Provider order is the list as it came, the same array', () => {
    expect(sortItems(list, 'provider', en)).toBe(list);
  });

  it('Recently added: newest first, the ones with no date last in the provider’s order', () => {
    expect(ids(sortItems(list, 'added', en))).toEqual(['c', 'd', 'a', 'b', 'e']);
  });

  it('Rating: highest first, ties in the provider’s order, 0 and none last', () => {
    expect(ids(sortItems(list, 'rating', en))).toEqual(['d', 'a', 'c', 'b', 'e']);
  });

  it('A–Z: accents and case ignored, numbers by value', () => {
    expect(ids(sortItems(list, 'a-z', en))).toEqual(['d', 'a', 'c', 'b', 'e']);
  });

  it('never changes the list it is given', () => {
    const copy = [...list];
    sortItems(list, 'a-z', en);
    expect(list).toEqual(copy);
  });
});

describe('createSorter', () => {
  it('sorts a list once per order and collator', () => {
    const sorter = createSorter();
    const list = [item('b'), item('a')];
    const first = sorter(list, 'a-z', en);
    expect(ids(first)).toEqual(['a', 'b']);
    expect(sorter(list, 'a-z', en)).toBe(first);
    expect(sorter(list, 'provider', en)).toBe(list);
    expect(sorter([...list], 'a-z', en)).not.toBe(first);
    expect(sorter(list, 'a-z', titleCollator('fr-FR'))).not.toBe(first);
  });
});

describe('isSortOrder', () => {
  it('knows the four orders and nothing else', () => {
    for (const order of SORT_ORDERS) expect(isSortOrder(order)).toBe(true);
    expect(isSortOrder('newest')).toBe(false);
    expect(isSortOrder(undefined)).toBe(false);
  });
});
