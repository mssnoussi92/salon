// A film's, a series' or a channel's copies in one account, asked of the account's index on the home
// server by title (CORE-21, CORE-21c; ADR-0020 §2.4; ADR-0011 §2), and how a list's titles are ranked
// against the origin, whichever way they were found.
//
// Two providers rarely name a category alike (`FR • CINEMA`, `VOD | FR - ACTION`), so the way by
// category keys finds nothing between them. The index is asked for the title's words, without the
// year: the year of a copy may be unknown, and the ranking reads it (a remake stays out). What it
// answers is only a list of titles: the rules of core/domain/matching say what each one is, as for a
// category's items. It is asked before the account's provider (CORE-21b), so before its categories are
// known: what the library hides is left out of the answer once they are (US-37 AC6). An adult title is
// never a copy of one that isn't, and isn't asked for.
//
// Two things a category of the same name vouches for, and a whole account doesn't (ADR-0020 §2.3): that
// two copies which name no language are in the same one, and that two of no year are the same film. A
// channel has no year: there it is the country, `Channel 1` being one in Morocco and another in Tunisia.
//
// Never logged: the words, the titles, whose index it is (rule 12).
import {
  channelFactsOf,
  compareChannels,
  isCategoryVisible,
  itemFactsOf,
  MATCH_LEVELS,
  rankCandidates,
  sayTheSame,
  titleFactsOf,
  type Account,
  type CatalogueKind,
  type Category,
  type CategoryMatchKey,
  type ChannelFacts,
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
  /** What a channel's name and lists say beside its key; null for a film or a series. */
  readonly channel: ChannelFacts | null;
  /** The words of its name and its title as the index has them: `⁴ᴷ` stays as it is written. */
  readonly written: readonly string[];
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

/** What is known of an item's categories. */
interface Lists {
  /** One of them is named as one of the origin's. */
  readonly isAlike: (item: ItemSummary) => boolean;
  /** Their names, for what a channel's say. */
  readonly namesOf: (item: ItemSummary) => readonly string[];
}

/** Nothing: the account's categories aren't read yet. */
const NO_LISTS: Lists = { isAlike: () => false, namesOf: () => [] };

/**
 * The items that are the origin's, by their raw names, then as a card reads the others. In no category
 * named as one of the origin's, two are `exact` only when both name the same languages and give the
 * year, else `likely`. A channel is, when both say the same country, or neither one and the same
 * languages, and nothing else is in doubt; two names with two countries' codes are two channels
 * (ADR-0020 §2.3).
 */
export function ranked(
  { facts, title, channel }: OriginFacts,
  items: readonly ItemSummary[],
  tagsOf: (item: ItemSummary) => readonly LangTag[],
  rules: MatchingRules,
  { isAlike, namesOf }: Lists,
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
    list.flatMap(({ candidate, level }) => {
      const match = { item: candidate, level, langHint: tagsOf(candidate) };
      if (level === 'differs') return [match];
      const said =
        channel === null
          ? 'unsaid'
          : compareChannels(channel, channelFactsOf(candidate.name, namesOf(candidate), rules));
      if (said === 'another') return [];
      const isStated = (): boolean => {
        if (said !== 'unsaid') return said === 'same';
        const theirs = factsOf(candidate);
        const isDated = channel !== null || origin.year !== undefined;
        return isDated && theirs !== null && sayTheSame(origin, theirs);
      };
      const isSure = level !== 'exact' || (said !== 'unsure' && (isAlike(candidate) || isStated()));
      return [isSure ? match : { ...match, level: 'likely' }];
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
  readonly account: Account;
  readonly kind: CatalogueKind;
  readonly wanted: OriginFacts;
  /** What the account's library shows. */
  readonly choices: ContentLanguageState;
  readonly rules: MatchingRules;
}

/** What an index answered, before the account's categories are known. */
export interface TitleHits {
  readonly hits: readonly SearchHit[];
  /** It may hold more: the answer is full, or the question wasn't the name as its provider writes it. */
  readonly isCut: boolean;
  /** The best match by the names alone; null: none. */
  readonly level: MatchLevel | null;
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
const isCutAt = (hits: readonly SearchHit[]): boolean =>
  hits.length >= SEARCH_LIMITS.perKind || JSON.stringify(hits).length >= CUT_AT_LETTERS;

/** A plain letter or digit comes first: what stood before it isn't the word, only its start. */
const PLAIN_START = /^[a-z0-9\u0600-\u06ff]/;

/**
 * What the index is asked. It keeps the names as they are written, and a key is plain: `Larkhollow³` has
 * the key `larkhollow 3`, and no word `3` there. So only the words of the key that the name has as
 * written, whole or with a raised sign behind: what comes back is more, and the match rules choose. A
 * name with none of them, all in letters of another style, is asked plain, as others write it: `isWhole`
 * false, one written alike isn't found.
 */
function questionOf({
  facts,
  title,
  written,
}: OriginFacts): { q: string; isWhole: boolean } | null {
  const key = (title ?? facts)?.key;
  if (key === undefined) return null;
  // The `2` of `Larkhollow² (2002)` isn't the start of its year.
  const has = (word: string) => (one: string) =>
    one.startsWith(word) && !PLAIN_START.test(one.slice(word.length));
  const words = key.split(' ').filter((word) => written.some(has(word)));
  return { q: words.length > 0 ? words.join(' ') : key, isWhole: words.length > 0 };
}

const isAdultWanted = ({ choices, wanted }: TitleQuestion): boolean =>
  choices.showAdult && wanted.adult;

/** The titles as the lists have them, each with its languages. */
function itemsOf(
  { account }: TitleQuestion,
  hits: readonly SearchHit[],
  adultCategoryIds: ReadonlySet<string> = new Set(),
): ReadonlyMap<ItemSummary, readonly LangTag[]> {
  const from = {
    ...{ accountId: account.id, libraryKey: account.libraryKey, sourceKey: account.sourceKey },
    adultCategoryIds,
  };
  return new Map(
    hits.map((hit) => {
      const { item, langHint } = foundItemOf(from, hit).source;
      return [item, langHint];
    }),
  );
}

/**
 * The titles that the account's index has for the film's, or the channel's; null: it gave no answer.
 * What it says once `signal` has aborted means nothing.
 */
export async function askIndex(
  question: TitleQuestion,
  index: TitleIndex,
  signal: AbortSignal,
): Promise<TitleHits | null> {
  const { account, kind, wanted, rules } = question;
  const asked = questionOf(wanted);
  if (asked === null) return { hits: [], isCut: false, level: null };
  const answer = await index.search(
    account.id,
    {
      q: asked.q.slice(0, SEARCH_LIMITS.maxQueryLength),
      kinds: [kind],
      excludeCategoryIds: {},
      includeAdultItems: isAdultWanted(question),
      limitPerKind: SEARCH_LIMITS.perKind,
    },
    signal,
  );
  if (typeof answer === 'string') return null;
  const hits = answer.groups[kind] ?? [];
  const items = itemsOf(question, hits);
  const tagsOf = (item: ItemSummary): readonly LangTag[] => items.get(item) ?? [];
  const levels = ranked(wanted, [...items.keys()], tagsOf, rules, NO_LISTS).map((m) => m.level);
  const level = MATCH_LEVELS.find((one) => levels.includes(one)) ?? null;
  return { hits, isCut: !asked.isWhole || isCutAt(hits), level };
}

/**
 * Those that match and that the library shows. `categories`: the account's own list of the kind;
 * `isAlike`: one of the item's is named as one of the origin's.
 */
export function matchesIn(
  question: TitleQuestion,
  { hits, isCut }: TitleHits,
  categories: readonly Category[],
  isAlike: (item: ItemSummary) => boolean,
): TitleAnswer {
  const { kind, wanted, choices, rules } = question;
  const showAdult = isAdultWanted(question);
  const isShown = categoriesShown({ ...choices, showAdult }, kind, categories);
  const shown = new Set(categories.filter(isShown).map(({ id }) => id));
  const isListEmpty = categories.length === 0;
  if (shown.size === 0 && !isListEmpty) return { matches: [], isAll: true };

  const adultCategoryIds = new Set(showAdult ? categories.filter(isAdult).map(({ id }) => id) : []);
  const isListed = (id: string): boolean => categories.some((category) => category.id === id);
  const tags = itemsOf(question, hits, adultCategoryIds);
  const [mayPlay, unlisted]: [ItemSummary[], ItemSummary[]] = [[], []];
  for (const [item, langTags] of tags) {
    const { categoryIds } = item;
    // One of no category at all shows by its own languages, as in Search (`isItemVisible`).
    const isIn =
      categoryIds.length === 0
        ? isCategoryVisible({ adult: false, langTags }, choices.selection, undefined, showAdult)
        : categoryIds.some((id) => shown.has(id));
    if (isIn) mayPlay.push(item);
    else if (!categoryIds.every(isListed)) unlisted.push(item);
  }
  const namesOf = ({ categoryIds }: ItemSummary): readonly string[] =>
    categories.filter(({ id }) => categoryIds.includes(id)).map(({ name }) => name);
  const matching = (items: readonly ItemSummary[]): readonly Match[] =>
    ranked(wanted, items, (item) => tags.get(item) ?? [], rules, { isAlike, namesOf });
  const isAll = !isListEmpty && !isCut && matching(unlisted).length === 0;
  return { matches: matching(mayPlay), isAll };
}
