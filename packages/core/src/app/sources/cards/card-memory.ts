// The cards met in this session (CORE-20; DESIGN.md §7, §8): which copies are the film that plays, for
// the library when it is left and for the player when a copy doesn't start. In memory only: a card's
// key is made of a title, so it is never logged, stored or put in a route.
import type { ItemKey } from '../../../domain/index.ts';
import type {
  PlaybackState,
  PlayOrigin,
  ReadableStore,
  Unsubscribe,
} from '../../../ports/index.ts';
import { cardKeyOf } from './card-copies.ts';
import type { CardLibrary, CardMemory, TitleCard } from './types.ts';

/** How many of the cards noted are kept: more films than an evening opens. */
export const CARDS_KEPT = 100;

export interface CardMemoryDeps {
  /** Stars and minutes go by title now (DESIGN.md §11); nothing is kept while they don't. */
  readonly byTitle: () => boolean;
  /** The cards of the entry that is open, or was last (`TitleCards`). Absent: the noted ones alone. */
  readonly entry?: () => readonly TitleCard[];
}

export function createCardMemory({ byTitle, entry }: CardMemoryDeps): CardMemory {
  /** The last one noted first. */
  let noted: readonly TitleCard[] = [];
  const cardIn = (cards: readonly TitleCard[], itemKey: ItemKey): TitleCard | undefined =>
    cards.find(({ sources }) => sources.some((copy) => copy.itemKey === itemKey));
  return {
    note(card) {
      const others = noted.filter(({ sources }) =>
        sources.every(({ itemKey }) => cardIn([card], itemKey) === undefined),
      );
      noted = byTitle() ? [card, ...others].slice(0, CARDS_KEPT) : [];
    },
    of(itemKey) {
      if (byTitle()) return cardIn(noted, itemKey) ?? cardIn(entry?.() ?? [], itemKey);
      noted = [];
      return undefined;
    },
  };
}

export interface LeftDeps {
  /** `PlaybackController.state`. */
  readonly playback: ReadableStore<PlaybackState>;
  readonly memory: Pick<CardMemory, 'of'>;
  readonly library: Pick<CardLibrary, 'left'>;
}

/**
 * Tells the library when the person has left a film or an episode: nothing plays any more (Back, its
 * end, the page hidden), or another title does. Not when another copy of its card plays instead: the
 * one that played last is told, and one that showed no picture never played.
 */
export function followLeft({ playback, memory, library }: LeftDeps): Unsubscribe {
  /** What its position is saved for (`createResumeSaver`): the copy chosen. Null while none played. */
  let last: PlayOrigin | null = null;
  const leave = (next: PlayOrigin | null): void => {
    const is = ({ itemKey }: Pick<PlayOrigin, 'itemKey'>): boolean => itemKey === next?.itemKey;
    if (last !== null && !is(last) && memory.of(last.itemKey)?.sources.some(is) !== true) {
      void library.left(last.itemKey, cardKeyOf(last) ?? undefined);
    }
    last = next;
  };
  const seen = (state: PlaybackState): void => {
    if (state.s === 'idle') leave(null);
    else if (state.s === 'playing') {
      const chosen = state.ctx.origin ?? state.ctx;
      leave(chosen.item.kind === 'live' ? null : chosen);
    }
  };
  seen(playback.get());
  return playback.subscribe(seen);
}
