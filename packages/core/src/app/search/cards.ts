// The answers of several accounts as one list (CORE-16; DESIGN.md §5, §6; US-37 AC1; US-38 AC4;
// ADR-0020 §4.6, §13), pure: the order, the same title shown once by the rule of the grids, and a list
// that keeps still under the focus of a remote control.
import type { CatalogueKind, ItemMatchingRules } from '../../domain/index.ts';
import { createCardJoin, keyCopies } from '../sources/cards/join.ts';
import { mergeSources } from '../sources/grouping.ts';
import type { AccountItem } from '../sources/types.ts';
import type { FoundItem } from './found.ts';
import type { SearchCard } from './types.ts';

export interface CardsOptions {
  /** More than one account is searched: the copies of a title are one card. */
  readonly together: boolean;
  /** Cards at most, counted after grouping. */
  readonly limit: number;
  readonly rules?: ItemMatchingRules;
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

/** What one card holds, by the rule of the screen that browses this kind. */
function groupsOf(
  kind: CatalogueKind,
  answers: readonly (readonly FoundItem[])[],
  rules?: ItemMatchingRules,
): (readonly AccountItem[])[] {
  const accounts = answers.map((found) => found.map(({ source }) => source));
  if (kind === 'live') return mergeSources(accounts.flat(), rules).map(({ sources }) => sources);
  const join = createCardJoin();
  for (const copies of accounts) {
    join.add(keyCopies(copies, rules));
    join.endAccount();
  }
  return join.cards().map(({ sources }) => sources);
}

/**
 * The cards of one kind, best first, from the accounts' answers in the accounts' order. Channels are
 * grouped as in Live TV (ADR-0020 §4.6), films and series as in Movies and Series (§13.1): by the
 * title and the year, whatever the language and the quality, one account's copies too. A card stands
 * where the best of its sources does.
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

  const groups = together
    ? groupsOf(kind, answers, rules)
    : [...places.keys()].map((source) => [source]);
  return groups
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
 * and the others follow, best first. A card that stays keeps its key and its poster, and opens the same
 * thing; its other copies are those the new list puts with it. It stays too when that has it no more.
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

/**
 * The cards with only the copies that `isLeft` keeps. A card without any goes; one that loses its
 * first copy is the next one's from now on.
 */
export function onlyWith(
  cards: readonly SearchCard[],
  isLeft: (source: AccountItem) => boolean,
): readonly SearchCard[] {
  return cards.flatMap((card): SearchCard[] => {
    if (card.sources.every(isLeft)) return [card];
    const [first, ...others] = card.sources.filter(isLeft);
    return first === undefined ? [] : [{ key: idOf(first), sources: [first, ...others] }];
  });
}
