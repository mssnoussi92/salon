// The groups, the rows and the zap order of several accounts' lists (CORE-19d1; ADR-0020 §4.2,
// §4.6, §4.8; OD-15), pure: grouped Live TV reads them (./grouped-live.ts), and the grouped film
// and series rails group their categories the same way (§11.1, CORE-19f).
//
// The order given is the order kept: the accounts come with the account in use first, then in saved
// order; within an account, the provider's order stands.
import {
  compareItems,
  itemFactsOf,
  itemKeyOf,
  MATCHING_RULES,
  type AccountId,
  type Category,
  type CategoryMatchKey,
  type ItemMatchFacts,
  type ItemSummary,
  type LibraryKey,
  type MatchingRules,
} from '../../domain/index.ts';
import type { ZapEntry } from '../../ports/index.ts';
import type { ChannelSource, GroupedChannel, LiveGroup, LiveGroupMember } from './types.ts';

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
  readonly member: LiveGroupMember;
  readonly items: readonly ItemSummary[];
}

/**
 * The key of what never groups: its own account and ID. No category or item key starts with `|`
 * (the first starts with its kind, the second with a folded word), so it meets no other.
 */
const ownKey = (accountId: AccountId, id: string): string => `|${accountId}|${id}`;

/**
 * The rail's entries (§4.2): one per category key, each where its first member stands, so the
 * entries the account in use has come first, in its order, then the others, account by account. An
 * entry whose members are all hidden is left out; a hidden member keeps its entry's place, so
 * hiding it in one library moves nothing, but never names the entry.
 */
export function groupCategories(accounts: readonly AccountCategories[]): LiveGroup[] {
  const byKey = new Map<string, LiveGroupMember[]>();
  for (const { accountId, libraryKey, categories } of accounts) {
    for (const { category, key, visible } of categories) {
      const at = key ?? ownKey(accountId, category.id);
      const member: LiveGroupMember = { accountId, libraryKey, category, visible };
      const members = byKey.get(at);
      if (members === undefined) byKey.set(at, [member]);
      else members.push(member);
    }
  }
  const groups: LiveGroup[] = [];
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
}

/**
 * An entry's rows (§4.6), member by member: a channel joins the first row it is an `exact` match of
 * (§2.3), else it starts one. Exact against every source of the row, not only its first, so a row
 * never holds two language versions, and a row that fails can go to any other source by itself
 * (§3.3, §4.9): a `likely` pair (one side's language unknown) stays two rows. The same stream in two
 * categories of one account is one source; a name with no title word is a row of its own.
 */
export function rowsOf(
  lists: readonly MemberItems[],
  rules: MatchingRules = MATCHING_RULES,
): GroupedChannel[] {
  const rows: Row[] = [];
  const byKey = new Map<string, Row[]>();
  const seen = new Set<string>();
  for (const { member, items } of lists) {
    const { accountId, libraryKey, category } = member;
    for (const item of items) {
      const own = ownKey(accountId, item.id);
      if (seen.has(own)) continue;
      seen.add(own);
      const source: ChannelSource = {
        accountId,
        libraryKey,
        item,
        itemKey: itemKeyOf(libraryKey, item.kind, item.id),
        langHint: category.langTags,
      };
      const facts = itemFactsOf(item, category.langTags, rules);
      if (facts === null) {
        rows.push({ key: own, sources: [source], facts: [] });
        continue;
      }
      const alike = byKey.get(facts.key) ?? [];
      const row = alike.find((one) =>
        one.facts.every((other) => compareItems(other, facts) === 'exact'),
      );
      if (row !== undefined) {
        row.sources.push(source);
        row.facts.push(facts);
        continue;
      }
      const year = facts.year === undefined ? '' : String(facts.year);
      const key = [facts.key, year, facts.langFacts.join(',')].join('|');
      const started: Row = { key, sources: [source], facts: [facts] };
      rows.push(started);
      byKey.set(facts.key, [...alike, started]);
    }
  }
  return rows.map(({ key, sources }) => ({ key, sources }));
}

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
