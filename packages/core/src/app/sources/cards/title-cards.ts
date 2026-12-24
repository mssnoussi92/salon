// Movies' and Series' entries as cards (CORE-20; DESIGN.md §3, §4; ADR-0020 §13; PRD US-71): one
// entry at a time for the two rails, because what is held is the device's (`CardLimits.maxCopies`).
// The entry itself, its lists and its cards: ./entry.ts. Main thread.
import type { CategoryGroupMember, TitleKind } from '../types.ts';
import { createEntry, type Entry } from './entry.ts';
import type { TitleCards, TitleCardsDeps } from './types.ts';

export function createTitleCards(deps: TitleCardsDeps): TitleCards {
  let kept: { readonly id: string; readonly entry: Entry } | null = null;

  /**
   * What an entry's lists are. The server too: an account that is replaced may keep its library, and
   * the new server may have a category of that ID. And the adult switch: it decides what they give.
   */
  const idOf = (kind: TitleKind, key: string, members: readonly CategoryGroupMember[]): string =>
    JSON.stringify([
      kind,
      key,
      ...members.map(({ accountId, libraryKey, category }) => [
        accountId,
        deps.account(accountId)?.sourceKey,
        category.id,
        deps.languages.of(libraryKey).state.get().showAdult,
      ]),
    ]);

  function forget(): void {
    kept?.entry.drop();
    kept = null;
  }

  return {
    open(kind, group, order) {
      const members = group.members.filter((member) => member.visible);
      const id = idOf(kind, group.key, members);
      if (kept?.id !== id) {
        forget();
        kept = { id, entry: createEntry(deps, kind, members) };
      }
      return kept.entry.open(order);
    },
    forget,
  };
}
