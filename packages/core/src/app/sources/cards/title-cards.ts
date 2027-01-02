// Movies' and Series' entries as cards (CORE-20; DESIGN.md §3, §4; ADR-0020 §13; PRD US-71): one
// entry at a time for the two rails, because what is held is the device's (`CardLimits.maxCopies`).
// The entry itself, its lists and its cards: ./entry.ts. Main thread.
import { joinsCopies } from '../taking-part.ts';
import type { CategoryGroupMember, TitleKind } from '../types.ts';
import { createEntry, type Entry } from './entry.ts';
import type { TitleCards, TitleCardsDeps } from './types.ts';

const listOf = ({ accountId, category }: CategoryGroupMember): string =>
  `${accountId} ${category.id}`;

/** The entry that is held, and what it was opened with. */
interface Kept {
  readonly kind: TitleKind;
  readonly key: string;
  readonly entry: Entry;
  /** Each of its lists, by its account and category, with what the list depends on. */
  readonly lists: Map<string, string>;
  /** Every account had answered when it was opened: the order of `lists` is the entry's own. */
  whole: boolean;
}

export function createTitleCards(deps: TitleCardsDeps): TitleCards {
  let kept: Kept | null = null;
  const joins = deps.view === undefined ? null : joinsCopies(deps.view);

  /**
   * What each list is. The server too: an account that is replaced may keep its library, and the new
   * server may have a category of that ID. And what decides the cards it gives: the adult switch, and
   * whether copies are joined.
   */
  const listsOf = (members: readonly CategoryGroupMember[]): Map<string, string> =>
    new Map(
      members.map((member) => [
        listOf(member),
        `${String(deps.account(member.accountId)?.sourceKey)} ${String(
          deps.languages.of(member.libraryKey).state.get().showAdult,
        )} ${String(joins?.get())}`,
      ]),
    );

  /**
   * Whether the entry held goes on with these lists: none of its own changed or left. While accounts
   * are still to answer (`more`), one that is missing may be one of those.
   */
  function goesOn(held: Kept, lists: Map<string, string>, more: boolean): boolean {
    for (const [list, is] of held.lists) {
      const now = lists.get(list);
      if (now === undefined ? !more : now !== is) return false;
    }
    if (more || !held.whole) return true;
    // Another account in use: its films come first, with their pictures.
    const own = [...lists.keys()].filter((list) => held.lists.has(list));
    return [...held.lists.keys()].every((list, at) => list === own[at]);
  }

  function forget(): void {
    kept?.entry.drop();
    kept = null;
  }

  return {
    open(kind, group, order, more = false) {
      const members = group.members.filter((member) => member.visible);
      const lists = listsOf(members);
      if (kept?.kind !== kind || kept.key !== group.key || !goesOn(kept, lists, more)) {
        forget();
        kept = {
          kind,
          key: group.key,
          entry: createEntry(deps, kind, members, joins?.get()),
          lists,
          whole: !more,
        };
        return kept.entry.open(order);
      }
      const held = kept.lists;
      const added = members.filter((member) => !held.has(listOf(member)));
      if (added.length > 0) kept.entry.add(added);
      // In the order of the rail, once that is whole.
      if (!more) held.clear();
      for (const [list, is] of lists) held.set(list, is);
      kept.whole = !more || (kept.whole && added.length === 0);
      return kept.entry.open(order);
    },
    held: () => kept?.entry.cards() ?? [],
    forget,
  };
}
