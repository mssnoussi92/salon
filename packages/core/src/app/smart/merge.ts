// The accounts' answers as one list of cards (US-64; DESIGN.md §5, §6), pure. Each account gives its
// titles newest first, a page at a time, and only as far as the grid needs: this puts the pages
// together in one order that later pages never change, and keeps the cards on screen where they are
// when an account comes late.
import type { AccountId, ItemSummary } from '../../domain/index.ts';
import { createCardJoin, keyCopies, type KeyedCopy } from '../sources/cards/join.ts';
import type { TitleCard } from '../sources/cards/types.ts';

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

export interface MergeOptions {
  /**
   * `AccountsView.together`: the copies of a film are one card. False with one account chosen, and
   * under All accounts while one alone takes part: each of its titles is a card then, HD and 4K two
   * (US-71 AC12), because its pages have no list of a card's copies.
   */
  readonly together: boolean;
  /** Cards at most, the held ones among them: what the grid may soon show, `maxCards` at the end. */
  readonly wanted: number;
  /** `SmartPages.maxCards`: also the titles that are read of an account that comes late. */
  readonly maxCards: number;
  /** The first cards shown, up to the last one on screen: they stay as they are. None: nobody looks. */
  readonly held?: readonly TitleCard[];
  /**
   * The provider's server of a copy, when two accounts may share one and not a library: the same stream
   * is then on one card (`CardJoin.add`). Absent: a library is one server's.
   */
  readonly serverOf?: ((copy: KeyedCopy['copy']) => string | undefined) | undefined;
}

export interface MergedCards {
  /**
   * The held ones, then the others, newest first. Without a late account, more pages only add cards
   * after these and copies on them.
   */
  readonly cards: readonly TitleCard[];
  /**
   * Films whose copies are all newer than the last held card, and not shown: they take their place
   * once nothing is held. It is no number for a screen ("3 new films"): one is counted too when
   * another account has a copy that it hasn't given yet, and that will stand below the screen.
   *
   * A film with a copy at or below that card is shown there, and never waits for its newer one. It
   * may go up then too, held or not, and it isn't counted: put them in order at 0 as well.
   */
  readonly waiting: number;
  /** Those films, newest first: for a list that puts them at its end instead (US-72). */
  readonly above: readonly TitleCard[];
  /** Whose next page is needed; empty: there are enough cards, or there are no others. */
  readonly awaited: readonly AccountId[];
}

const addedAt = ({ addedAt: at = 0 }: ItemSummary): number => at;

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
      const next = account.copies[taken[at] as number];
      if (next === undefined) {
        if (account.hasMore) awaited.push(account.accountId);
      } else if (head === undefined || addedAt(next.copy.item) > addedAt(head.copy.item)) {
        head = next;
        newest = at;
      }
    });
    if (awaited.length > 0 || head === undefined) return { copies, awaited };
    copies.push(head);
    (taken[newest] as number) += 1;
  }
}

/** The copies of the held cards with their keys: read again only for one that no page has any more. */
function copiesOf(
  held: readonly TitleCard[],
  accounts: readonly AccountPages[],
): readonly KeyedCopy[] {
  if (held.length === 0) return [];
  const known = new Map(
    accounts.flatMap(({ copies }) => copies.map((one) => [one.copy, one] as const)),
  );
  return held.flatMap(({ sources }) =>
    sources.flatMap((copy) => known.get(copy) ?? keyCopies([copy])),
  );
}

/**
 * The cards of a smart category, from what the accounts gave so far, in the accounts' order. One rule
 * makes them, the lists' and the search's (`createCardJoin`, ADR-0020 §13): one stream is on one
 * card, and copies with one title and one year are one card.
 *
 * Copies without a year stay apart, two accounts' too: they join only when an account has a single
 * one by that title, and nobody has seen the whole of its list (`endAccount` is never said).
 *
 * **While cards are held**, the copies go into the join in three parts, and the first copy of a film
 * says where its card is and what it shows:
 * 1. the held cards' own: a held card keeps its place, its key and the copy it shows, gets the others
 *    behind it, and stays when no page has it any more (the search's `placed`);
 * 2. those at or below the last held card, newest first: a film that has one stands there, so the
 *    cards just under the screen don't go when another account has a newer copy of them;
 * 3. those above it: behind the cards of 1 and 2, or on cards of their own, which wait.
 *
 * `placeCards` isn't for this list: there an account that comes later never changes a card's first
 * copy, and here the newest copy leads.
 *
 * **An account that comes late** is one whose pages all stand above the last held card. Until they
 * reach it, or `maxCards` titles are read, its next page is asked for, whatever the others gave; and
 * the others' cards don't wait for it. After that it is an account like the others, or, when all it
 * gave is newer, it adds no card: copies behind those that are there, and the rest waits.
 *
 * An account that is left out, because it didn't answer, isn't in `accounts`.
 */
export function mergePages(
  accounts: readonly AccountPages[],
  { together, wanted, maxCards, held = [], serverOf }: MergeOptions,
): MergedCards {
  const last = held[held.length - 1]?.sources[0].item;
  const isAbove = (item: ItemSummary): boolean =>
    last !== undefined && addedAt(item) > addedAt(last);
  const isLate = ({ copies, hasMore }: AccountPages): boolean => {
    const end = copies[copies.length - 1];
    return hasMore && last !== undefined && (end === undefined || isAbove(end.copy.item));
  };
  const { copies, awaited } = inOrder(
    accounts.map((account) => (isLate(account) ? { ...account, hasMore: false } : account)),
  );

  const join = createCardJoin();
  const all = [
    ...copiesOf(held, accounts),
    ...copies.filter(({ copy }) => !isAbove(copy.item)),
    ...copies.filter(({ copy }) => isAbove(copy.item)),
  ];
  // Without a key a copy joins nothing: a title that two pages have is still there once.
  const keyed = together ? all : all.map(({ copy }) => ({ copy, match: null }));
  if (serverOf === undefined) join.add(keyed);
  else for (const one of keyed) join.add([one], serverOf(one.copy));
  const cards = join.cards();
  const others = cards.slice(held.length);
  const after = others.filter(({ sources: [first] }) => !isAbove(first.item));
  const above = others.filter(({ sources: [first] }) => isAbove(first.item));

  const late = accounts.filter((one) => isLate(one) && one.copies.length < maxCards);
  const isEnough = held.length + after.length >= wanted;
  return {
    cards: [...cards.slice(0, held.length), ...after.slice(0, Math.max(0, wanted - held.length))],
    waiting: Math.min(above.length, maxCards),
    above: above.slice(0, maxCards),
    awaited: [...late.map(({ accountId }) => accountId), ...(isEnough ? [] : awaited)],
  };
}
