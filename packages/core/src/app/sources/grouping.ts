// The groups, the rows and the zap order of several accounts' lists (CORE-19d; ADR-0020 §4.2, §4.6
// to §4.8; OD-15), pure: grouped Live TV reads them (./grouped-live.ts), and the grouped film and
// series rails group their categories the same way (§11.1, CORE-19f). Then what a screen finds
// again by a member or an item: the entry of a route, the row the player left (§4.10, §12.2); and
// the one member a film or series entry shows, with what its source switch offers (§11.2).
//
// The order given is the order kept: the accounts come with the account in use first, then in saved
// order; within an account, the provider's order stands.
import {
  compareItems,
  itemFactsOf,
  itemKeyOf,
  ITEM_MATCHING_RULES,
  type AccountId,
  type Category,
  type CategoryMatchKey,
  type ItemKey,
  type ItemMatchFacts,
  type ItemSummary,
  type LibraryKey,
  type ItemMatchingRules,
} from '../../domain/index.ts';
import type { ZapEntry } from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type {
  CategoryGroup,
  CategoryGroupMember,
  CategorySource,
  ChannelSource,
  GroupedChannel,
} from './types.ts';

/** One account's category list of a kind, each with its key and its library's answer. */
export interface AccountCategories {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly categories: readonly {
    readonly category: Category;
    /** ADR-0020 §2.1; null: never grouped. */
    readonly key: CategoryMatchKey | null;
    readonly visible: boolean;
  }[];
}

/** One member's items, as its account's list gives them. */
export interface MemberItems {
  readonly member: CategoryGroupMember;
  readonly items: readonly ItemSummary[];
}

/**
 * The key of what never groups: its own account and ID. No category or item key starts with `|`
 * (the first starts with its kind, the second with a folded word or a heading's `#`), so it meets
 * no other.
 */
const ownKey = (accountId: AccountId, id: string): string => `|${accountId}|${id}`;

/**
 * The rail's entries (§4.2): one per category key, each where its first member stands, so the
 * entries the account in use has come first, in its order, then the others, account by account. An
 * entry whose members are all hidden is left out; a hidden member keeps its entry's place, so
 * hiding it in one library moves nothing, but never names the entry.
 */
export function groupCategories(accounts: readonly AccountCategories[]): CategoryGroup[] {
  const byKey = new Map<string, CategoryGroupMember[]>();
  for (const { accountId, libraryKey, categories } of accounts) {
    for (const { category, key, visible } of categories) {
      const at = key ?? ownKey(accountId, category.id);
      const member: CategoryGroupMember = { accountId, libraryKey, category, visible };
      const members = byKey.get(at);
      if (members === undefined) byKey.set(at, [member]);
      else members.push(member);
    }
  }
  const groups: CategoryGroup[] = [];
  for (const [key, members] of byKey) {
    const first = members.find((member) => member.visible);
    if (first !== undefined) groups.push({ key, name: first.category.name, members });
  }
  return groups;
}

/** A row as it is built: its sources, and what each of them is. */
interface Row {
  readonly key: string;
  readonly sources: [ChannelSource, ...ChannelSource[]];
  readonly facts: ItemMatchFacts[];
  /** As it was last given; undefined: it has a source more since. */
  given: GroupedChannel | undefined;
}

/** Rows that lists are added to, one after the other: none is joined twice (US-72, ADR-0024 §5). */
export interface RowJoin {
  /**
   * A channel joins the first row it is an `exact` match of (§2.3), else it starts one at the end. The
   * same stream given twice for one account is one source.
   */
  add(source: ChannelSource): void;
  /**
   * The same stream under another login, beside `of`, whatever its name. False: `of` was never added.
   */
  addTwin(source: ChannelSource, of: ChannelRef): boolean;
  /** So far, in order. A row without a new source is the same object as the last time. */
  rows(): GroupedChannel[];
}

/** One account's channel, by its ID there. */
type ChannelRef = Pick<ChannelSource, 'accountId'> & { readonly item: Pick<ItemSummary, 'id'> };

/**
 * Sources merged into rows (§4.6, §4.7), in the order given. Exact against every source of the row, not
 * only its first, so a row never holds two language versions, and a row that fails can go to any other
 * source by itself (§3.3, §4.9): a `likely` pair (one side's language unknown) stays two rows. A name
 * with no title word is a row of its own.
 */
export function createRowJoin(rules: ItemMatchingRules = ITEM_MATCHING_RULES): RowJoin {
  const rows: Row[] = [];
  const byKey = new Map<string, Row[]>();
  const holding = new Map<string, Row>();
  const keyOf = ({ accountId, item }: ChannelRef): string => ownKey(accountId, item.id);

  function start(key: string, source: ChannelSource, facts: ItemMatchFacts[]): Row {
    const row: Row = { key, sources: [source], facts, given: undefined };
    rows.push(row);
    return row;
  }

  function put(row: Row, source: ChannelSource): void {
    row.sources.push(source);
    row.given = undefined;
  }

  function rowOf(source: ChannelSource, own: string): Row {
    const facts = itemFactsOf(source.item, source.langHint, rules);
    if (facts === null) return start(own, source, []);
    const alike = byKey.get(facts.key) ?? [];
    const row = alike.find((one) =>
      one.facts.every((other) => compareItems(other, facts) === 'exact'),
    );
    if (row !== undefined) {
      put(row, source);
      row.facts.push(facts);
      return row;
    }
    const year = facts.year === undefined ? '' : String(facts.year);
    const started = start([facts.key, year, facts.langFacts.join(',')].join('|'), source, [facts]);
    byKey.set(facts.key, [...alike, started]);
    return started;
  }

  return {
    add(source) {
      const own = keyOf(source);
      if (!holding.has(own)) holding.set(own, rowOf(source, own));
    },
    addTwin(source, of) {
      const row = holding.get(keyOf(of));
      if (row === undefined) return false;
      const own = keyOf(source);
      if (holding.has(own)) return true;
      holding.set(own, row);
      put(row, source);
      return true;
    },
    rows: () => rows.map((row) => (row.given ??= { key: row.key, sources: [...row.sources] })),
  };
}

/** Every source at once, as {@link createRowJoin} joins them. */
export function mergeSources(
  sources: readonly ChannelSource[],
  rules?: ItemMatchingRules,
): GroupedChannel[] {
  const join = createRowJoin(rules);
  for (const source of sources) join.add(source);
  return join.rows();
}

/** An entry's rows (§4.6): its members' channels, member by member, each with its category's tags. */
export const rowsOf = (
  lists: readonly MemberItems[],
  rules?: ItemMatchingRules,
): GroupedChannel[] =>
  mergeSources(
    lists.flatMap(({ member: { accountId, libraryKey, category }, items }) =>
      items.map((item) => ({
        accountId,
        libraryKey,
        item,
        itemKey: itemKeyOf(libraryKey, item.kind, item.id),
        langHint: category.langTags,
      })),
    ),
    rules,
  );

/**
 * A row's source as a zap entry (§4.8, §6). It always names its account, the account in use's too:
 * an entry without one plays from the account of the channel before it.
 */
export function zapEntryOf({ accountId, item, itemKey, langHint }: ChannelSource): ZapEntry {
  const entry: ZapEntry = { accountId, item, itemKey };
  return langHint.length === 0 ? entry : { ...entry, langHint };
}

/** An entry's zap order (§4.8): one channel per row, its first source, across the accounts. */
export const zapEntriesOfRows = (rows: readonly GroupedChannel[]): readonly ZapEntry[] =>
  rows.map((row) => zapEntryOf(row.sources[0]));

/** A member of an entry, by its account and its category's ID. */
export interface MemberRef {
  readonly accountId: AccountId;
  readonly categoryId: string;
}

/** The entry's visible member that is this account's category; undefined when it has none. */
export const memberOf = (
  { members }: CategoryGroup,
  { accountId, categoryId }: MemberRef,
): CategoryGroupMember | undefined =>
  members.find(
    (member) =>
      member.visible && member.accountId === accountId && member.category.id === categoryId,
  );

/**
 * The entry that holds an account's category (§12.2): the one a route names (`?acc=`), or the one
 * the player's list came from. By a visible member only: undefined for a category that is gone,
 * hidden or left out, and the screen takes the rail's first entry.
 */
export const entryHolding = (
  groups: readonly CategoryGroup[],
  accountId: AccountId,
  categoryId: string,
): CategoryGroup | undefined =>
  groups.find((group) => memberOf(group, { accountId, categoryId }) !== undefined);

/**
 * The row that has this channel as one of its sources: where the focus lands after a zap, or when a
 * remembered row's key changed with its first source (05 §5.5).
 */
export const rowHolding = (
  rows: readonly GroupedChannel[],
  itemKey: ItemKey,
): GroupedChannel | undefined =>
  rows.find(({ sources }) => sources.some((source) => source.itemKey === itemKey));

/**
 * The member a film or series entry shows (§11.2): the chosen one while it is a visible member, else
 * the first visible one, which is the account in use's when it has one (the order given).
 */
export function shownMember(group: CategoryGroup, chosen?: MemberRef): CategoryGroupMember {
  const member =
    (chosen === undefined ? undefined : memberOf(group, chosen)) ??
    group.members.find((one) => one.visible);
  // `groupCategories` leaves such an entry out.
  if (member === undefined) throw new Error('an entry with no visible member');
  return member;
}

/**
 * What the source switch offers (§11.2; 05 §4.7): the entry's visible members, in its order, each
 * with its account's nickname, and with its category's name when the account has two or more here.
 * An account that is no longer saved offers nothing.
 */
export function sourcesOf(
  group: CategoryGroup,
  accounts: readonly Pick<AccountView, 'id' | 'nickname'>[],
  shown: CategoryGroupMember,
): CategorySource[] {
  const visible = group.members.filter((member) => member.visible);
  return visible.flatMap((member): CategorySource[] => {
    const nickname = accounts.find((account) => account.id === member.accountId)?.nickname;
    if (nickname === undefined) return [];
    const own = visible.filter((other) => other.accountId === member.accountId).length;
    return [
      {
        member,
        nickname,
        ...(own > 1 ? { category: member.category.name } : {}),
        shown: member === shown,
      },
    ];
  });
}
