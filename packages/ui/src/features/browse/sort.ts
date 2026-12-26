// Sorting within a category (US-26 AC3; 05 §4.7): Provider order (the list as it came), Recently
// added, A–Z and Rating. Pure and stable: equal values keep the provider's order, and a title with
// no date or no rating goes after those with one. The list arrives parsed from the data worker
// (03 §4.3); a sort here is one pass of `Array.prototype.sort` over 5,000 films, about 10 ms on a
// laptop (UNVERIFIED on the TVs: AC4's 200 ms per task), and its result is kept per list and order.
import { SORT_ORDERS, type ItemSummary, type SortOrder } from '@salon/core/domain';

export { SORT_ORDERS };

/** Whether `value` is one of the four orders (a stored choice is checked before it is used). */
export const isSortOrder = (value: unknown): value is SortOrder =>
  (SORT_ORDERS as readonly unknown[]).includes(value);

/** A–Z in the interface language: accents and case ignored, numbers by value ("Part 2" < "Part 10"). */
export function titleCollator(locale: string): (a: string, b: string) => number {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return (a, b) => collator.compare(a, b);
}

/** Larger first; a missing value after every present one. 0 when both are equal or both missing. */
function descending(a: number | undefined, b: number | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return b - a;
}

/** A rating of 0 is the provider's "none" (US-27 AC3: never shown): it sorts as missing. */
const rated = (item: ItemSummary): number | undefined =>
  item.rating === undefined || item.rating <= 0 ? undefined : item.rating;

/**
 * The items in `order`: the same array for `provider`, a new one otherwise. Stable (ES2019
 * `Array.prototype.sort` is), so ties keep the provider's order.
 */
export function sortItems(
  items: readonly ItemSummary[],
  order: SortOrder,
  compareTitles: (a: string, b: string) => number,
): readonly ItemSummary[] {
  const compare = compareBy(order, compareTitles);
  return compare === null ? items : [...items].sort(compare);
}

/** `order` between two items; null: Provider order. */
function compareBy(
  order: SortOrder,
  compareTitles: (a: string, b: string) => number,
): ((a: ItemSummary, b: ItemSummary) => number) | null {
  switch (order) {
    case 'provider':
      return null;
    case 'added':
      return (a, b) => descending(a.addedAt, b.addedAt);
    case 'rating':
      return (a, b) => descending(rated(a), rated(b));
    case 'a-z':
      return (a, b) => compareTitles(a.title, b.title);
  }
}

const orders = new Map<string, ReturnType<typeof compareBy>>();

/** `compareBy`, the same function for the same order and language: the entry of several accounts asks (US-71). */
export function orderIn(order: SortOrder, locale: string): ReturnType<typeof compareBy> {
  const key = `${order} ${locale}`;
  let compare = orders.get(key);
  if (compare === undefined) {
    compare = compareBy(order, titleCollator(locale));
    orders.set(key, compare);
  }
  return compare;
}

/**
 * `sortItems` with its last result kept: a list sorted once is not sorted again when the view asks
 * for it again (a re-render, Back to the same order), only when the list, the order or the
 * collator changes.
 */
export function createSorter(): (
  items: readonly ItemSummary[],
  order: SortOrder,
  compareTitles: (a: string, b: string) => number,
) => readonly ItemSummary[] {
  let last:
    | {
        readonly items: readonly ItemSummary[];
        readonly order: SortOrder;
        readonly compare: (a: string, b: string) => number;
        readonly sorted: readonly ItemSummary[];
      }
    | undefined;
  return (items, order, compare) => {
    if (last?.items === items && last.order === order && last.compare === compare) {
      return last.sorted;
    }
    const sorted = sortItems(items, order, compare);
    last = { items, order, compare, sorted };
    return sorted;
  };
}
