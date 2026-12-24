// A grid that keeps still while the other accounts join (CORE-20; DESIGN.md §4), pure. The search
// promises the same for a list whose order nobody sees (core/app/search `placed`). A grid sorted by
// title or by date can't put a late card just anywhere: one that belongs above the held cards waits.
import type { ItemOrder, TitleCard } from './types.ts';

export interface PlacedCards {
  readonly cards: readonly TitleCard[];
  /** Cards that belong above the held ones: placed by the next call that holds nothing. */
  readonly waiting: number;
}

/**
 * The cards to show when more have come. The first `held` cards shown stay where they are, with the
 * copies found since; after them everything is in `order` at once; what belongs before the last of
 * them waits, and is counted. With nothing held, everything takes its place. Films that are equal in
 * `order` stay as they were shown: to change the order, `shown` is empty.
 *
 * A card that is no longer among `found` (its category was read again) goes, as in one account's grid.
 */
export function placeCards(
  shown: readonly TitleCard[],
  found: readonly TitleCard[],
  held: number,
  order: ItemOrder,
): PlacedCards {
  const compare = (a: TitleCard, b: TitleCard): number =>
    order === null ? 0 : order(a.sources[0].item, b.sources[0].item);
  const now = new Map(found.map((card) => [card.key, card]));
  const currentOf = (cards: readonly TitleCard[]): TitleCard[] =>
    cards.flatMap((card) => {
      const current = now.get(card.key);
      now.delete(card.key);
      return current === undefined ? [] : [current];
    });
  const still = currentOf(shown.slice(0, Math.max(0, held)));
  const last = still[still.length - 1];
  if (last === undefined && order === null) return { cards: found, waiting: 0 };
  // Already in order: sorting them with a few more is quick, sorting everything isn't.
  const rest = currentOf(shown.slice(Math.max(0, held)));
  // Not shown yet, in the order the accounts gave them.
  const fresh = [...now.values()];
  if (order === null) return { cards: [...still, ...rest, ...fresh], waiting: 0 };
  const after = last === undefined ? fresh : fresh.filter((card) => compare(card, last) >= 0);
  return {
    cards: [...still, ...[...rest, ...after].sort(compare)],
    waiting: fresh.length - after.length,
  };
}
