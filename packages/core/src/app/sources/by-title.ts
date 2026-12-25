// A film's or a series' copies in one account, asked of the account's index on the home server by
// title (CORE-21; ADR-0020 §2.4; ADR-0011 §2), and how a list's titles are ranked against the
// origin, whichever way they were found.
//
// Two providers rarely name a category alike (`FR • CINEMA`, `VOD | FR - ACTION`), so the way by
// category keys finds nothing between them. The index is asked for the title's words, without the
// year: the year of a copy may be unknown, and the ranking reads it (a remake stays out). What it
// answers is only a list of titles: the rules of core/domain/matching say what each one is, as for a
// category's items. The request leaves out what the library hides, as Search does (US-37 AC6), and an
// adult title is never a copy of one that isn't.
//
// Never logged: the words, the titles, whose index it is (rule 12).
import {
  itemFactsOf,
  rankCandidates,
  titleFactsOf,
  type Account,
  type CatalogueKind,
  type Category,
  type CategoryMatchKey,
  type ItemMatchFacts,
  type ItemSummary,
  type LangTag,
  type MatchingRules,
  type MatchLevel,
  type RankedCandidate,
} from '../../domain/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { foundItemOf } from '../search/found.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import { categoriesShown, isAdult } from './shown.ts';
import type { TitleIndex } from './types.ts';

/** What a run knows of the origin, read once. */
export interface OriginFacts {
  /** Its categories' keys: empty, no category can match. */
  readonly keys: ReadonlySet<CategoryMatchKey>;
  /** A channel's or a film's facts, an episode's series' facts; null: no title word. */
  readonly facts: ItemMatchFacts | null;
  /** The same of a film or a series as a card reads it; null for a channel. */
  readonly title: ItemMatchFacts | null;
  /** It is marked adult, or one of its categories is. */
  readonly adult: boolean;
}

/** A matched item of one account, before it becomes a candidate. */
export interface Match {
  readonly item: ItemSummary;
  readonly level: MatchLevel;
  /** The tags of the category it was read from, or of its categories in the index. */
  readonly langHint: readonly LangTag[];
}

/** The items that are the origin's, by their raw names, then as a card reads the others. */
export function ranked(
  { facts, title }: OriginFacts,
  items: readonly ItemSummary[],
  tagsOf: (item: ItemSummary) => readonly LangTag[],
  rules: MatchingRules,
): readonly Match[] {
  if (facts === null) return [];
  const matches = (list: readonly RankedCandidate<ItemSummary>[]): Match[] =>
    list.map(({ candidate, level }) => ({ item: candidate, level, langHint: tagsOf(candidate) }));
  // The second reading costs as much again: for the names that hold the title's first word.
  const word = title?.key.split(' ')[0];
  const others: ItemSummary[] = [];
  const byName = rankCandidates(facts, items, (item) => {
    const raw = itemFactsOf(item, tagsOf(item), rules);
    if (raw !== null && raw.key !== facts.key && word !== undefined && raw.key.includes(word)) {
      others.push(item);
    }
    return raw;
  });
  if (title === null || others.length === 0) return matches(byName);
  const byTitle = rankCandidates(title, others, (item) => titleFactsOf(item, tagsOf(item), rules));
  // In the order they came again, as the finder sorts them by their level alone.
  return matches(
    [...byName, ...byTitle].sort((a, b) => items.indexOf(a.candidate) - items.indexOf(b.candidate)),
  );
}

interface TitleQuestion {
  readonly index: TitleIndex;
  readonly account: Account;
  readonly kind: CatalogueKind;
  readonly wanted: OriginFacts;
  /** The account's own list of the kind, and what its library shows of it. */
  readonly categories: readonly Category[];
  readonly choices: ContentLanguageState;
  readonly rules: MatchingRules;
  readonly signal: AbortSignal;
}

/**
 * The account's titles that match, best first within what the index gives; null: it gave no answer,
 * so its categories have to. What it says once `signal` has aborted means nothing.
 */
export async function matchesByTitle(question: TitleQuestion): Promise<readonly Match[] | null> {
  const { index, account, kind, wanted, categories, choices, rules, signal } = question;
  const words = (wanted.title ?? wanted.facts)?.key;
  if (words === undefined) return [];
  const showAdult = choices.showAdult && wanted.adult;
  const isShown = categoriesShown({ ...choices, showAdult }, kind, categories);
  const shown = new Set<string>();
  const hidden: string[] = [];
  for (const category of categories) {
    if (isShown(category)) shown.add(category.id);
    else hidden.push(category.id);
  }
  if (shown.size === 0) return [];

  const answer = await index.search(
    account.id,
    {
      q: words.slice(0, SEARCH_LIMITS.maxQueryLength),
      kinds: [kind],
      excludeCategoryIds: hidden.length === 0 ? {} : { [kind]: hidden },
      includeAdultItems: showAdult,
      limitPerKind: SEARCH_LIMITS.perKind,
    },
    signal,
  );
  if (typeof answer === 'string') return null;

  const adultCategoryIds = new Set(showAdult ? categories.filter(isAdult).map(({ id }) => id) : []);
  const from = {
    ...{ accountId: account.id, libraryKey: account.libraryKey, sourceKey: account.sourceKey },
    adultCategoryIds,
  };
  const tags = new Map<ItemSummary, readonly LangTag[]>();
  for (const hit of answer.groups[kind] ?? []) {
    // The index is older than the list: a title of no category that is shown now stays out.
    if (!hit.categoryIds.some((id) => shown.has(id))) continue;
    const { item, langHint } = foundItemOf(from, hit).source;
    tags.set(item, langHint);
  }
  return ranked(wanted, [...tags.keys()], (item) => tags.get(item) ?? [], rules);
}
