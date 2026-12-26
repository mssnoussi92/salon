// The order of the row "Continue" on the TV (UI-14; J1; 05 §4.5 item 1). Pure. The model gives the films,
// the episodes and the next episodes by date; the TV puts the channel watched last among them, first or
// second and never further, and holds the order for the visit: a next episode known only after the row
// was drawn stands just after the card the remote is on, wherever its date would put it.
import type { ItemKey } from '@salon/core/domain';
import { cardKey, isNext, watchedAt } from './rows.ts';
import type { ContinueItem, HomeLastChannel } from './types.ts';

/** A card of the row on the TV. */
export type TvCard = ContinueItem | HomeLastChannel;

/** The row holds this many cards at most, the channel's included (US-40 AC4). */
const MOST = 20;

export const isChannel = (card: TvCard): card is HomeLastChannel => 'watchedAt' in card;

export const tvKey = (card: TvCard): ItemKey => (isChannel(card) ? card.itemKey : cardKey(card));

/** One visit's row. `on`: the key of the card the remote is on, when it is on one of the row's. */
export type TvRow = (
  continued: readonly ContinueItem[],
  last: HomeLastChannel | null,
  on: ItemKey | undefined,
) => readonly TvCard[];

export function createTvRow(): TvRow {
  /** The next episodes the row was first drawn with; null until it is. */
  let known: ReadonlySet<ItemKey> | null = null;
  /** A late next episode's place: after this card. */
  const after = new Map<ItemKey, ItemKey>();
  /** The channel's place, chosen once for the visit. */
  let channel: { readonly key: ItemKey; readonly first: boolean } | null = null;

  return (continued, last, on) => {
    known ??= new Set(continued.filter(isNext).map(cardKey));
    const isLate = (item: ContinueItem): boolean => isNext(item) && !known?.has(cardKey(item));
    const row: TvCard[] = continued.filter((item) => !isLate(item));
    if (last !== null) {
      if (channel?.key !== last.itemKey) {
        const [first] = continued;
        channel = {
          key: last.itemKey,
          first: first === undefined || last.watchedAt >= watchedAt(first),
        };
      }
      row.splice(channel.first ? 0 : 1, 0, last);
    }
    for (const item of continued.filter(isLate).reverse()) {
      const key = cardKey(item);
      let place = after.get(key);
      if (place === undefined && row.length > 0) {
        const at = Math.max(
          0,
          row.findIndex((card) => tvKey(card) === on),
        );
        // The channel is never further than second.
        const beside = row[at + 1];
        const card = at === 0 && beside !== undefined && isChannel(beside) ? beside : row[at];
        if (card !== undefined) after.set(key, (place = tvKey(card)));
      }
      const at = row.findIndex((card) => tvKey(card) === place);
      // The card before it has gone: it stays near the row's start, after the channel.
      const channelAt = row.findIndex(isChannel);
      row.splice(at === -1 ? Math.min(row.length, Math.max(1, channelAt + 1)) : at + 1, 0, item);
    }
    return row.slice(0, MOST);
  };
}
