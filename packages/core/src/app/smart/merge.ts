// The accounts' answers as one list of cards (US-64; DESIGN.md §5), pure. Each account gives its
// titles newest first, a page at a time, and only as far as the grid needs: this puts the pages
// together in one order that later pages never change.
import type { AccountId } from '../../domain/index.ts';
import { createCardJoin, type KeyedCopy } from '../sources/cards/join.ts';
import type { ItemOrder, TitleCard } from '../sources/cards/types.ts';

/** What an account has given so far. */
export interface AccountPages {
  readonly accountId: AccountId;
  /** Newest added first, one without a date last, as its index gives them. */
  readonly copies: readonly KeyedCopy[];
  /**
   * Its index has others after these; true too while it hasn't answered at all. False once a page of
   * its own failed: what it gave stays, and nobody waits for the rest.
   */
  readonly hasMore: boolean;
}

export interface MergedCards {
  /** At most as many as were wanted. More pages add cards after these and copies on them. */
  readonly cards: readonly TitleCard[];
  /** Whose next page is needed for more cards; empty: there are enough, or there are no others. */
  readonly awaited: readonly AccountId[];
}

const addedAt = ({ copy }: KeyedCopy): number => copy.item.addedAt ?? 0;

/** The order of a smart category, for `placeCards`: an account that comes late moves no card held. */
export const NEWEST_FIRST: ItemOrder = (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0);

/**
 * The next titles of all the accounts, the newest first, one added at the same time from the account
 * that comes first. It stops where an account has more that isn't here yet: what comes next could be
 * its own.
 */
function inOrder(accounts: readonly AccountPages[]): {
  readonly copies: readonly KeyedCopy[];
  readonly awaited: readonly AccountId[];
} {
  const copies: KeyedCopy[] = [];
  const taken = accounts.map(() => 0);
  for (;;) {
    let newest = -1;
    let head: KeyedCopy | undefined;
    const awaited: AccountId[] = [];
    accounts.forEach((account, at) => {
      const copy = account.copies[taken[at] as number];
      if (copy === undefined) {
        if (account.hasMore) awaited.push(account.accountId);
      } else if (head === undefined || addedAt(copy) > addedAt(head)) {
        head = copy;
        newest = at;
      }
    });
    if (awaited.length > 0 || head === undefined) return { copies, awaited };
    copies.push(head);
    (taken[newest] as number) += 1;
  }
}

/**
 * The cards of a smart category, from what the accounts gave so far, in the accounts' order. One rule
 * makes them, the lists' and the search's (`createCardJoin`, ADR-0020 §13): one stream is on one
 * card, and copies with one title and one year are one card.
 *
 * Copies without a year stay apart, two accounts' too: they join only when an account has a single
 * one by that title, and nobody has seen the whole of its list (`endAccount` is never said).
 *
 * An account that is left out, because it didn't answer, isn't in `accounts`. One that comes late is
 * added once its pages reach the last card shown: before that, the cards below its last title would
 * be missing here, and `placeCards` would take them off the screen.
 */
export function mergePages(accounts: readonly AccountPages[], wanted: number): MergedCards {
  const { copies, awaited } = inOrder(accounts);
  const join = createCardJoin();
  join.add(copies);
  const cards = join.cards();
  return cards.length >= wanted
    ? { cards: cards.slice(0, wanted), awaited: [] }
    : { cards, awaited };
}
