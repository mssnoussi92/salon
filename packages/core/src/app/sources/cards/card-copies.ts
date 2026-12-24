// A card's copies as Sources lists them (CORE-20; DESIGN.md §7; ADR-0020 §13): one list, the same on
// the page and in the player. The accounts that have a copy on the card are there at once; the others
// are looked in when the list opens, as before the cards. Nothing here plays, asks or logs: the
// finder does.
import {
  compareItems,
  itemKeyOf,
  splitItemKey,
  titleFactsOf,
  type ItemKey,
} from '../../../domain/index.ts';
import { derived, type PlayOrigin, type ReadableStore } from '../../../ports/index.ts';
import type { AccountView } from '../../accounts/types.ts';
import { outOf } from '../taking-part.ts';
import type { AccountItem, AccountSearch, SourceCandidate, SourceFinder } from '../types.ts';
import { copiesInOrder } from './best.ts';
import type { CardCopies, CopyChoice, TitleCard } from './types.ts';

/**
 * What the cards know a copy by (`CardMemory.of`): its own key, an episode's series'. Null for an
 * episode that names no series.
 */
export function cardKeyOf({
  item,
  itemKey,
  seriesId = '',
}: Pick<PlayOrigin, 'item' | 'itemKey' | 'seriesId'>): ItemKey | null {
  if (item.kind !== 'episode') return itemKey;
  const library = splitItemKey(itemKey)?.libraryKey;
  return library === undefined || seriesId === '' ? null : itemKeyOf(library, 'series', seriesId);
}

export interface CardCopiesDeps {
  /** SessionService.accounts: their order, and who takes part. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly finder: Pick<SourceFinder, 'find'>;
}

/** The copies of `card` beside `open`, the one that the page shows or that the player was given. */
export function createCardCopies(
  { accounts, finder }: CardCopiesDeps,
  card: TitleCard,
  open: PlayOrigin,
  choice: CopyChoice,
): CardCopies {
  const isOpen = ({ accountId, itemKey }: AccountItem): boolean =>
    accountId === open.accountId && itemKey === open.itemKey;
  // A film opened from Home says no language: its list, on the card, does.
  const mine = titleFactsOf(open.item, card.sources.find(isOpen)?.langHint ?? open.langHint ?? []);
  const candidateOf = ({ accountId, item, itemKey, langHint }: AccountItem): SourceCandidate => {
    const theirs = titleFactsOf(item, langHint);
    // One stream may have two names, on two accounts of one server.
    const level = mine === null || theirs === null ? null : compareItems(mine, theirs);
    return { accountId, item, itemKey, langHint, level: level ?? 'exact' };
  };

  /** The account of the copy that is open, then the others in the household's order. */
  const inOrder = (): readonly AccountView[] =>
    [...accounts.get()]
      .sort((a, b) => a.order - b.order)
      .sort((a, b) => Number(b.id === open.accountId) - Number(a.id === open.accountId));

  /** A row for each account that has a copy on the card. One that is out is the finder's to say. */
  function onCard(): CardCopies['known'] {
    const copies = copiesInOrder(card, choice).filter((copy) => !isOpen(copy));
    return inOrder().flatMap((view) => {
      const candidates = copies.filter(({ accountId }) => accountId === view.id).map(candidateOf);
      if (candidates.length === 0 || outOf(view) !== null) return [];
      return [{ state: 'found' as const, accountId: view.id, candidates }];
    });
  }

  return {
    known: onCard(),
    list(signal) {
      const known = onCard();
      const { accountId, item } = open;
      const exclude = known.map((row) => row.accountId);
      const run = finder.find({ accountId, item }, { mode: 'all', signal, exclude });
      const ids = inOrder().map(({ id }) => id);
      const whole = (found: readonly AccountSearch[]): readonly AccountSearch[] =>
        ids.flatMap((id) => [...known, ...found].find((row) => row.accountId === id) ?? []);
      return {
        results: derived([run.results], ([found]) => whole(found)),
        done: run.done.then(whole),
      };
    },
  };
}
