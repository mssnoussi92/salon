// The results as the page shows them (US-37; 05 §4.10): which groups, in which order, and what stays
// still under a finger. Pure: the model builds them, the view draws them. The service holds the cards
// of a kind in their places (`SearchVisit.hold`); what could still move them is the page's own: a group
// that comes over the others, a list of rows that grows, the status line that goes. So while a person
// is among the results the groups there keep their places and their number of rows, and one that comes
// late goes under them.
import type { SearchCard, SearchView } from '@salon/core/app';
import { CATALOGUE_KINDS } from '@salon/core/domain';
import type { AccountId } from '@salon/core/domain';
import type { ResultGroup } from './types.ts';

/** What All shows of a kind on touch (05 §4.10): "Show all 50" has the rest. */
export const FIRST_FEW = 6;

/** The groups with something in them: channels, films, series; `held`: those that keep their places. */
export function groupsOf(
  cards: SearchView['cards'],
  held: readonly ResultGroup[] = [],
): readonly ResultGroup[] {
  const kinds = [
    ...held.map(({ kind }) => kind),
    ...CATALOGUE_KINDS.filter((kind) => !held.some((group) => group.kind === kind)),
  ];
  return kinds.flatMap((kind): ResultGroup[] => {
    const found = cards[kind];
    if (found.length === 0) return [];
    const before = held.find((group) => group.kind === kind)?.rows ?? FIRST_FEW;
    return [{ kind, cards: found, rows: Math.min(before, found.length) }];
  });
}

const titleOf = (card: SearchCard): string => card.sources[0].item.title.trim().toLocaleLowerCase();

/**
 * The cards whose title another account's card of the group has too: they name their accounts under
 * the title, as Home's do (05 §4.5). Two cards of one account don't: its name would tell nothing.
 */
export function twinsOf(cards: readonly SearchCard[]): ReadonlySet<string> {
  /** Each title's first account, null once a second one has it. */
  const accounts = new Map<string, AccountId | null>();
  for (const card of cards) {
    const title = titleOf(card);
    const { accountId } = card.sources[0];
    const first = accounts.get(title);
    if (first === undefined) accounts.set(title, accountId);
    else if (first !== accountId) accounts.set(title, null);
  }
  return new Set(
    cards.filter((card) => accounts.get(titleOf(card)) === null).map(({ key }) => key),
  );
}
