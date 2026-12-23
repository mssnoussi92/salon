// The answers of several accounts as one list (CORE-16; DESIGN.md §5, §6; US-37 AC1; US-38 AC4;
// ADR-0020 §2.3, §4.6), pure: the order, the same title in several accounts shown once, and a list
// that keeps still under the focus of a remote control.
import type { CatalogueKind, MatchingRules } from '../../domain/index.ts';
import { mergeSources } from '../sources/grouping.ts';
import type { AccountItem } from '../sources/types.ts';
import type { FoundItem } from './found.ts';
import type { SearchCard } from './types.ts';

export interface CardsOptions {
  /** More than one account is searched: the same title in several of them is one card. */
  readonly together: boolean;
  /** Cards at most, counted after grouping. */
  readonly limit: number;
  readonly rules?: MatchingRules;
}

/** Where a hit stands among those of all the accounts. */
interface Place {
  readonly rank: number;
  readonly addedAt: number;
  /** Its place in its account's answer, and that account's among the accounts. */
  readonly at: number;
  readonly account: number;
}

/** US-38 AC4 across the accounts: the rank, then the most recently added, then the accounts' order. */
const byPlace = (a: Place, b: Place): number =>
  a.rank - b.rank || b.addedAt - a.addedAt || a.account - b.account || a.at - b.at;

/** Within a card: the better match first ("4k" was typed), then the account in use's. */
const bySource = (a: Place, b: Place): number =>
  a.rank - b.rank || a.account - b.account || a.at - b.at;

const idOf = ({ accountId, item }: AccountItem): string => `${accountId}|${item.id}`;

/**
 * A row cut so that no account is twice in a card: its first copy goes with the others' first ones,
 * its second with the second ones. Two copies of a film in one account are two posters in its lists
 * (FR and VOSTFR, 4K and HD), and the person who typed "4k" looks for one of them.
 */
function oneOfEachAccount(sources: readonly AccountItem[]): AccountItem[][] {
  const cards: AccountItem[][] = [];
  const copies = new Map<string, number>();
  for (const source of sources) {
    const copy = copies.get(source.accountId) ?? 0;
    copies.set(source.accountId, copy + 1);
    const card = cards[copy];
    if (card === undefined) cards.push([source]);
    else card.push(source);
  }
  return cards;
}

/**
 * The cards of one kind, best first, from the accounts' answers in the accounts' order. Channels are
 * grouped as Live TV groups them, copies of one account included; films and series only across
 * accounts. A card stands where the best of its sources does.
 */
export function cardsOf(
  kind: CatalogueKind,
  answers: readonly (readonly FoundItem[])[],
  { together, limit, rules }: CardsOptions,
): SearchCard[] {
  const places = new Map<AccountItem, Place>();
  answers.forEach((found, account) => {
    found.forEach(({ source, rank }, at) => {
      places.set(source, { rank, addedAt: source.item.addedAt ?? 0, at, account });
    });
  });
  const placeOf = (source: AccountItem): Place => places.get(source) as Place;

  let lists: readonly (readonly AccountItem[])[] = [...places.keys()].map((source) => [source]);
  if (together) {
    lists = mergeSources([...places.keys()], rules).map((row) => row.sources);
    if (kind !== 'live') lists = lists.flatMap(oneOfEachAccount);
  }
  return lists
    .flatMap((sources) => {
      const [first, ...others] = [...sources].sort((a, b) => bySource(placeOf(a), placeOf(b)));
      const [best] = sources.map(placeOf).sort(byPlace);
      if (first === undefined || best === undefined) return [];
      const card: SearchCard = { key: idOf(first), sources: [first, ...others] };
      return [{ card, best }];
    })
    .sort((a, b) => byPlace(a.best, b.best))
    .slice(0, limit)
    .map(({ card }) => card);
}

/**
 * The list to show when more has come: the first `held` cards of the one shown stay where they are,
 * and the others follow, best first. A card that stays keeps its poster and opens the same thing; it
 * only gains the accounts found since. It stays too when the new list no longer has it.
 */
export function placed(
  shown: readonly SearchCard[],
  best: readonly SearchCard[],
  held: number,
  limit: number,
): readonly SearchCard[] {
  const staying = shown.slice(0, held);
  if (staying.length === 0) return best;
  const taken = new Set(staying.map(({ sources: [first] }) => idOf(first)));
  const kept = staying.map((card): SearchCard => {
    const [first] = card.sources;
    const now = best.find(({ sources }) => sources.some((one) => idOf(one) === idOf(first)));
    const others = (now ?? card).sources.filter((one) => !taken.has(idOf(one)));
    for (const one of others) taken.add(idOf(one));
    return { key: card.key, sources: [first, ...others] };
  });
  const rest = best.filter(({ sources }) => !sources.some((one) => taken.has(idOf(one))));
  return [...kept, ...rest].slice(0, limit);
}
