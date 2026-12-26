// What a grid of one card for each title needs (US-71), whichever rail it is under: the accounts' together
// (./grouped-model.ts) or Salon's own (./salon-model.ts). The favourites as cards, the newest record of a
// title, and the list that the player's Next film walks. Framework-free.
import { zapEntryOf, type AccountItem, type TitleCard } from '@salon/core/app';
import type { Favourite, ItemKey, ItemSummary, Progress } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { TogetherLists } from '../../shell/types.ts';
import { summaryOf } from '../home/rows.ts';
import { zapListIdOf } from '../live/lists.ts';
import type { BrowseKind, FilmList } from './types.ts';

/**
 * How far from the film that is opened the player's Next and Previous film know the copy to play
 * (US-71 AC5): choosing one reads the names of a card's copies. Further, it is the one the card shows.
 */
const NEIGHBOURS = 50;

/** A title's stars as a card: the first one was added first. Null when its records are damaged. */
function favouriteCard(
  records: readonly (Favourite & Pick<AccountItem, 'accountId'>)[],
): TitleCard | null {
  const sources = records.flatMap((record): AccountItem[] => {
    const item = summaryOf(record);
    if (item === null) return [];
    const { accountId, libraryKey, itemKey, snapshot } = record;
    return [{ accountId, libraryKey, item, itemKey, langHint: snapshot.langTags ?? [] }];
  });
  const [first, ...others] = sources;
  return first === undefined ? null : { key: first.itemKey, sources: [first, ...others] as const };
}

/** The libraries' stars by title, each once. `own`: those of one account alone. */
export const favouriteCards = (
  byTitle: TogetherLists['cards'],
  kind: BrowseKind,
  own?: AccountItem['accountId'],
): readonly TitleCard[] =>
  byTitle.favourites[kind]
    .get()
    .flatMap(
      (records) =>
        favouriteCard(
          own === undefined ? records : records.filter(({ accountId }) => accountId === own),
        ) ?? [],
    );

export interface CardParts {
  /** The newest record of a title, of any of its copies (AC4). */
  readonly newestOf: (item: ItemSummary) => Progress | undefined;
  readonly badgeKey: (item: ItemSummary) => ItemKey | null;
  /** The cards of `list` as they stand, for Previous film and Next film (US-70 AC2), `copy` being opened. */
  filmsAt(item: ItemSummary, copy: AccountItem, list: string): FilmList;
}

export function createCardParts({
  library,
  copyOf,
  copiesOf,
  cardOf,
  items,
}: Pick<TogetherLists, 'library' | 'copyOf'> & {
  readonly copiesOf: (item: ItemSummary) => readonly AccountItem[];
  readonly cardOf: (item: ItemSummary) => TitleCard | undefined;
  readonly items: ReadableStore<readonly ItemSummary[]>;
}): CardParts {
  function newestOf(item: ItemSummary): Progress | undefined {
    let newest: Progress | undefined;
    for (const { itemKey } of copiesOf(item)) {
      const record = library.progressOf(itemKey);
      if (record !== undefined && record.updatedAt > (newest?.updatedAt ?? -1)) newest = record;
    }
    return newest;
  }
  return {
    newestOf,
    badgeKey: (item) => newestOf(item)?.itemKey ?? copiesOf(item)[0]?.itemKey ?? null,
    filmsAt(item, copy, list) {
      const shown = items.get();
      const index = shown.indexOf(item);
      const entries = shown.flatMap((one, at) => {
        const card = cardOf(one);
        if (card === undefined) return [];
        const chosen = card.sources.length > 1 && Math.abs(at - index) <= NEIGHBOURS;
        return [zapEntryOf(at === index ? copy : chosen ? copyOf(card) : card.sources[0])];
      });
      return { listId: zapListIdOf(list), entries, index };
    },
  };
}
