// GroupedTitles (CORE-19f; ADR-0020 §11.1 to §11.3; OD-15 item 1; PRD US-69 AC3, AC7): Movies' and
// Series' rail over every taking-part account, and the one account whose category the grid shows.
// Main thread. The rail, hide, the favourites of each library and what changed behind the screen
// are grouped Live TV's, from the same code (./grouped-lists.ts): what differs is here.
//
// - One member at a time: the grid reads the category of the member an entry shows and no other
//   (AGENTS.md rule 5). Live TV reads every member's, because its rows merge them.
// - The member an entry shows: the one chosen in it, else the account in use's, else the first
//   (./grouping.ts). Choices are kept in memory by the entry's key, for the session: never stored,
//   and forgotten when the view leaves "All accounts" (§9.8), with the focus memory.
// - Favourites are ordered by the date they were added across the libraries, and never merged
//   (§10.2, §11.1): one card per title is the companion's step.
import { createGroupedLists } from './grouped-lists.ts';
import { memberOf, shownMember, sourcesOf, type MemberRef } from './grouping.ts';
import type { GroupedTitles, GroupedTitlesDeps, TitleKind } from './types.ts';

export function createGroupedTitles(kind: TitleKind, deps: GroupedTitlesDeps): GroupedTitles {
  const lists = createGroupedLists(kind, deps);
  /** The member chosen in an entry, by the entry's key. */
  const chosen = new Map<string, MemberRef>();
  const stop = deps.view.together.subscribe((together) => {
    if (!together) chosen.clear();
  });
  const shown: GroupedTitles['shown'] = (group) => shownMember(group, chosen.get(group.key));

  return {
    kind,
    rail: (o) => lists.rail(o),
    shown,

    choose(group, accountId, categoryId) {
      const asked: MemberRef = { accountId, categoryId };
      if (memberOf(group, asked) !== undefined) chosen.set(group.key, asked);
      return shown(group);
    },

    categories: (accountId) => lists.categories(accountId),
    sources: (group) => sourcesOf(group, deps.accounts.get(), shown(group)),

    items(member, o = {}) {
      const part = { accountId: member.accountId, load: () => lists.items(member, o) };
      return lists.gather('load-category', [part], o, ([items]) => items ?? []);
    },

    async favourites() {
      const found = await lists.favouriteItems();
      // At the same moment, the library of the account in use first (a stable sort).
      return [...found].sort((a, b) => a.addedAt - b.addedAt).map(({ at }) => at);
    },

    hide: (group) => lists.hide(group),
    onChanged: (listener) => lists.onChanged(listener),

    dispose() {
      stop();
      chosen.clear();
      lists.dispose();
    },
  };
}
