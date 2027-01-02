// The accounts' answers as one list of cards (US-64; DESIGN.md §5, §6), pure. Each account gives its
// titles newest first, a page at a time, and only as far as the grid needs: this puts the pages
// together in one order that later pages never change, and keeps the cards on screen where they are
// when an account comes late.
import type { AccountId, ItemSummary } from '../../domain/index.ts';
import { createCardJoin, keyCopies, type KeyedCopy } from '../sources/cards/join.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type { AccountItem } from '../sources/types.ts';

/** What an account has given so far. */
export interface AccountPages {
  readonly accountId: AccountId;
  /**
   * Newest added first, one without a date last, as its index gives them; with `orderBy`, the largest
   * first.
   */
  readonly copies: readonly KeyedCopy[];
  /**
   * Its index has others after these; true too while it hasn't answered at all. False once a page of
   * its own failed: what it gave stays, and nobody waits for the rest.
   */
  readonly hasMore: boolean;
}

export interface MergeOptions {
  /**
   * `joinsCopies`: the copies of a film are one card. False with one account chosen, and under All
   * accounts while one alone takes part: each of its titles is a card then, HD and 4K two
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
  /**
   * What puts the titles in order, the largest first: read "newer" below as "larger". Absent: when each
   * was added.
   */
  readonly orderBy?: ((copy: KeyedCopy['copy']) => number) | undefined;
  /**
   * What isn't among the held cards goes after them all, newest first, and nothing waits (US-75: an
   * actor's page). Absent: below them, or above.
   */
  readonly lateLast?: boolean | undefined;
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

/** A place where the join may stop for a moment, so that the page draws and takes keys. */
type Steps<T> = Generator<undefined, T, undefined>;

/** Titles put in order, and copies put on cards, from one such place to the next. */
const ORDER_AT_ONCE = 500;
const JOIN_AT_ONCE = 50;

/** When it was added; one without a date stands last. */
export const addedAt = ({ addedAt: at = 0 }: ItemSummary): number => at;
const byDay = ({ item }: AccountItem): number => addedAt(item);

/**
 * The next titles of all the accounts, the newest first, one added at the same time from the account
 * that comes first. It stops where an account has more that isn't here yet: what comes next could be
 * its own.
 */
function* inOrder(
  accounts: readonly AccountPages[],
  orderBy: (copy: AccountItem) => number,
): Steps<{
  readonly copies: readonly KeyedCopy[];
  readonly awaited: readonly AccountId[];
}> {
  const copies: KeyedCopy[] = [];
  const silent = accounts.filter((one) => one.hasMore && one.copies.length === 0);
  if (silent.length > 0) return { copies, awaited: silent.map(({ accountId }) => accountId) };
  // One step for each title of each account: nothing is made in it but the place in the list.
  const heads = accounts.flatMap((account) => {
    const [next] = account.copies;
    return next === undefined ? [] : [{ account, at: 0, next, added: orderBy(next.copy) }];
  });
  for (;;) {
    let newest = heads[0];
    if (newest === undefined) return { copies, awaited: [] };
    for (const head of heads) if (head.added > newest.added) newest = head;
    copies.push(newest.next);
    if (copies.length % ORDER_AT_ONCE === 0) yield;
    newest.at += 1;
    const { account, at } = newest;
    const next = account.copies[at];
    if (next !== undefined) {
      newest.next = next;
      newest.added = orderBy(next.copy);
    } else if (account.hasMore) return { copies, awaited: [account.accountId] };
    else heads.splice(heads.indexOf(newest), 1);
  }
}

/** The copies of the held cards with their keys: read again only for one that no page has any more. */
function* copiesOf(
  held: readonly TitleCard[],
  accounts: readonly AccountPages[],
): Steps<readonly KeyedCopy[]> {
  if (held.length === 0) return [];
  const wanted = new Set(held.flatMap(({ sources }) => sources));
  const known = new Map<AccountItem, KeyedCopy>();
  for (const { copies } of accounts) {
    for (const one of copies) if (wanted.has(one.copy)) known.set(one.copy, one);
    yield;
  }
  const found: KeyedCopy[] = [];
  for (const { sources } of held) {
    for (const copy of sources) {
      const one = known.get(copy);
      if (one === undefined) yield;
      found.push(...(one === undefined ? keyCopies([copy]) : [one]));
    }
  }
  return found;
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
 *
 * In steps: 22 accounts' pages take a TV longer than a key may wait (DESIGN.md §5).
 */
export function* mergeSteps(
  accounts: readonly AccountPages[],
  { together, wanted, maxCards, held = [], serverOf, orderBy = byDay, lateLast }: MergeOptions,
): Steps<MergedCards> {
  const last = lateLast === true ? undefined : held[held.length - 1]?.sources[0];
  const isAbove = (copy: AccountItem): boolean =>
    last !== undefined && orderBy(copy) > orderBy(last);
  const isLate = ({ copies, hasMore }: AccountPages): boolean => {
    const end = copies[copies.length - 1];
    return hasMore && last !== undefined && (end === undefined || isAbove(end.copy));
  };
  const { copies, awaited } = yield* inOrder(
    accounts.map((account) => (isLate(account) ? { ...account, hasMore: false } : account)),
    orderBy,
  );

  const join = createCardJoin();
  const all = [...(yield* copiesOf(held, accounts))];
  const newer: KeyedCopy[] = [];
  for (const one of copies) (isAbove(one.copy) ? newer : all).push(one);
  for (const one of newer) all.push(one);
  // Without a key a copy joins nothing: a title that two pages have is still there once.
  const keyed = together ? all : all.map(({ copy }) => ({ copy, match: null }));
  for (let at = 0; at < keyed.length; at += JOIN_AT_ONCE) {
    yield;
    const some = keyed.slice(at, at + JOIN_AT_ONCE);
    if (serverOf === undefined) join.add(some);
    else for (const one of some) join.add([one], serverOf(one.copy));
  }
  const cards = join.cards();
  const others = cards.slice(held.length);
  const after = others.filter(({ sources: [first] }) => !isAbove(first));
  const above = others.filter(({ sources: [first] }) => isAbove(first));

  const late = accounts.filter((one) => isLate(one) && one.copies.length < maxCards);
  const isEnough = held.length + after.length >= wanted;
  return {
    cards: [...cards.slice(0, held.length), ...after.slice(0, Math.max(0, wanted - held.length))],
    waiting: Math.min(above.length, maxCards),
    above: above.slice(0, maxCards),
    awaited: [...late.map(({ accountId }) => accountId), ...(isEnough ? [] : awaited)],
  };
}

/** All the steps at once: for a few pages. */
export function mergePages(accounts: readonly AccountPages[], options: MergeOptions): MergedCards {
  const steps = mergeSteps(accounts, options);
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}
