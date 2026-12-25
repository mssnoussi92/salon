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
// Two things a category of the same name vouches for, and a whole account doesn't (ADR-0020 §2.3): that
// two copies which name no language are in the same one, and that two of no year are the same film.
//
// Never logged: the words, the titles, whose index it is (rule 12).
import {
  isCategoryVisible,
  itemFactsOf,
  rankCandidates,
  shareLanguage,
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
import type { SearchHit } from '../../ports/index.ts';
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

/**
 * The items that are the origin's, by their raw names, then as a card reads the others. `isAlike`: one
 * of the item's categories is named as one of the origin's. Without that, two are `exact` only when both
 * give the year and name the same language, else `likely` (ADR-0020 §2.3).
 */
export function ranked(
  { facts, title }: OriginFacts,
  items: readonly ItemSummary[],
  tagsOf: (item: ItemSummary) => readonly LangTag[],
  rules: MatchingRules,
  isAlike: (item: ItemSummary) => boolean,
): readonly Match[] {
  if (facts === null) return [];
  const rawFacts = (item: ItemSummary): ItemMatchFacts | null =>
    itemFactsOf(item, tagsOf(item), rules);
  const shownFacts = (item: ItemSummary): ItemMatchFacts | null =>
    titleFactsOf(item, tagsOf(item), rules);
  const matches = (
    origin: ItemMatchFacts,
    list: readonly RankedCandidate<ItemSummary>[],
    factsOf: typeof rawFacts,
  ): Match[] =>
    list.map(({ candidate, level }) => {
      const isStated = (): boolean => {
        const theirs = factsOf(candidate);
        return origin.year !== undefined && theirs !== null && shareLanguage(origin, theirs);
      };
      const isSure = level !== 'exact' || isAlike(candidate) || isStated();
      return { item: candidate, level: isSure ? level : 'likely', langHint: tagsOf(candidate) };
    });
  // The second reading costs as much again: for the names that hold the title's first word.
  const word = title?.key.split(' ')[0];
  const others: ItemSummary[] = [];
  const byName = rankCandidates(facts, items, (item) => {
    const raw = rawFacts(item);
    if (raw !== null && raw.key !== facts.key && word !== undefined && raw.key.includes(word)) {
      others.push(item);
    }
    return raw;
  });
  if (title === null || others.length === 0) return matches(facts, byName, rawFacts);
  const byTitle = rankCandidates(title, others, shownFacts);
  // In the order they came again, as the finder sorts them by their level alone.
  return [...matches(facts, byName, rawFacts), ...matches(title, byTitle, shownFacts)].sort(
    (a, b) => items.indexOf(a.item) - items.indexOf(b.item),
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
  /** One of the item's categories is named as one of the origin's. */
  readonly isAlike: (item: ItemSummary) => boolean;
  readonly signal: AbortSignal;
}

interface TitleAnswer {
  /** In the order the index gives. */
  readonly matches: readonly Match[];
  /**
   * The index has no other copy: its answer wasn't cut, and it left out none whose category isn't on the
   * account's list yet (nobody can say whether the library hides it). Never when that list is empty, as
   * a panel that is ill gives it.
   */
  readonly isAll: boolean;
}

/**
 * The home server stops at 50 titles, or at 50 KB (ADR-0011 §2), and doesn't say so. 50 KB are at least
 * 24,000 letters, Arabic ones taking two bytes; 50 titles of usual length have some 14,000.
 */
const CUT_AT_LETTERS = 24_000;
const isCut = (hits: readonly SearchHit[]): boolean =>
  hits.length >= SEARCH_LIMITS.perKind || JSON.stringify(hits).length >= CUT_AT_LETTERS;

/**
 * The account's titles that match; null: its index gave no answer, so its categories have to. What it
 * says once `signal` has aborted means nothing.
 */
export async function matchesByTitle(question: TitleQuestion): Promise<TitleAnswer | null> {
  const { index, account, kind, wanted, categories, choices, rules, isAlike, signal } = question;
  const words = (wanted.title ?? wanted.facts)?.key;
  if (words === undefined) return { matches: [], isAll: true };
  const showAdult = choices.showAdult && wanted.adult;
  const isShown = categoriesShown({ ...choices, showAdult }, kind, categories);
  const shown = new Set<string>();
  const hidden: string[] = [];
  for (const category of categories) {
    if (isShown(category)) shown.add(category.id);
    else hidden.push(category.id);
  }
  const isListEmpty = categories.length === 0;
  if (shown.size === 0 && !isListEmpty) return { matches: [], isAll: true };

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
  const isListed = (id: string): boolean => categories.some((category) => category.id === id);
  const hits = answer.groups[kind] ?? [];
  const tags = new Map<ItemSummary, readonly LangTag[]>();
  const [mayPlay, unlisted]: [ItemSummary[], ItemSummary[]] = [[], []];
  for (const hit of hits) {
    const { categoryIds, langTags } = hit;
    // One of no category at all shows by its own languages, as in Search (`isItemVisible`).
    const isIn =
      categoryIds.length === 0
        ? isCategoryVisible({ adult: false, langTags }, choices.selection, undefined, showAdult)
        : categoryIds.some((id) => shown.has(id));
    if (!isIn && categoryIds.every(isListed)) continue;
    const { item, langHint } = foundItemOf(from, hit).source;
    tags.set(item, langHint);
    (isIn ? mayPlay : unlisted).push(item);
  }
  const matching = (items: readonly ItemSummary[]): readonly Match[] =>
    ranked(wanted, items, (item) => tags.get(item) ?? [], rules, isAlike);
  const isAll = !isListEmpty && !isCut(hits) && matching(unlisted).length === 0;
  return { matches: matching(mayPlay), isAll };
}
