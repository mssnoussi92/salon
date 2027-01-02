// Matching across saved accounts (ADR-0020 §2; OD-14 item 4, OD-11 item 2): category keys for
// grouped Live TV, item facts and match levels for other sources. L3's own shapes, not contracts.
// The design PR (ADR-0020-SOURCES) wrote the shapes and the rules as data; `CORE-19b` wrote the
// functions (category-key.ts, item-facts.ts, compare.ts) and the episode and ranking shapes below.
//
// Pure, like the rest of core/domain: built on the text normaliser's `foldWords` (ADR-0019 §7
// steps 1–7) and the content-language rules (ADR-0019 §1). Exact keys only: a match is never
// guessed, partial names never merge, and every candidate says how sure it is.
import type { Category, ItemKind, ItemSummary, LangTag } from '../catalogue.ts';
import type { ContentLanguageRules, NameRules } from '../language/types.ts';

/**
 * How sure a candidate is (ADR-0020 §2.3), best first:
 * - `exact`: same title key, the years equal or both unknown, the language facts not in conflict;
 * - `likely`: same title key, one year unknown or one side's language facts empty;
 * - `differs`: same title key, language facts in conflict (`VOSTFR` against a copy in a category
 *   tagged `fr`, `FR:` against `DE:`; `VF` is a version word and gives no fact).
 * No level at all (null) means "not this item": another key, two known years that differ, or an
 * episode with another season or number. Automatic switching takes `exact` only (ADR-0020 §3.3).
 */
export const MATCH_LEVELS = ['exact', 'likely', 'differs'] as const;
export type MatchLevel = (typeof MATCH_LEVELS)[number];

/**
 * The words and limits of matching (ADR-0020 §2): DATA, tuned by the PO in a data PR with fixture
 * tests, bumping `dataVersion`. Words are written already folded (lower case, no accents), each
 * once. Quality and version words only, never a real provider's channel or category names
 * (ADR-0001).
 */
export interface MatchRules {
  /** Shown in Diagnostics with the content-language rules' version. */
  readonly dataVersion: number;
  /**
   * How a copy is encoded or packaged, never what it is (`hd`, `fhd`, `4k`, `hevc`, `1080p`,
   * `backup`): dropped from item keys, so `Channel A HD` and `Channel A FHD` share one.
   */
  readonly qualityWords: readonly string[];
  /**
   * Version tags that name no single language (`multi`, `vf`, `truefrench`): dropped from item
   * keys, and no language fact. Tags that do name one (`VOSTFR`, `[مترجم]`) are the classifier's
   * markers, and become language facts.
   */
  readonly versionWords: readonly string[];
  /**
   * Two words that say a quality together (`full hd`). One that isn't a quality word by itself goes only
   * when another title word is left: `Ultra HD` may be a film called `Ultra`.
   */
  readonly qualityPairs: readonly string[];
  /** More of them for a channel (CHORE-NAMES-21): in a film's title they may be the title itself. */
  readonly live: {
    readonly qualityWords: readonly string[];
    readonly qualityPairs: readonly string[];
    /** Beside another quality word alone, when another title word is left. */
    readonly besideWords: readonly string[];
    /** The same, and at the end of the name. */
    readonly lastWords: readonly string[];
  };
  /** A 4-digit word from `yearMin` to `yearMax` may be a film's or a series' year. */
  readonly yearMin: number;
  readonly yearMax: number;
}

/** What an item's name is matched by; each set defaults to the shipped one. */
export interface ItemMatchingRules {
  readonly language: NameRules;
  readonly match: MatchRules;
}

/** What a category's is (`categoryKeyOf`), an item's included: every rule of the languages. */
export interface MatchingRules extends ItemMatchingRules {
  readonly language: ContentLanguageRules;
}

/**
 * A category's key across accounts (ADR-0020 §2.1): equal keys group. It holds the kind, the adult
 * flag, the language tags and the sorted topic words, so `FR | Sports`, `fr - SPORTS` and
 * `French Sports` share one, and, on live only, `France Sports` too. Its text is the
 * implementation's; only equality counts.
 */
export type CategoryMatchKey = string;

/** What a category key reads of a category. */
export type CategoryKeyInput = Pick<Category, 'kind' | 'name' | 'adult' | 'langTags'>;

/**
 * `CORE-19b`'s `categoryKeyOf`: null when the name has no topic word and no tag (never grouped).
 * Topic words are the folded words no classifier rule consumed; when they hold both Latin and
 * Arabic script, only the Latin ones count (a bilingual name is a translation).
 */
export type CategoryKeyOf = (
  category: CategoryKeyInput,
  rules?: MatchingRules,
) => CategoryMatchKey | null;

/** What one item is, for matching (ADR-0020 §2.2). */
export interface ItemMatchFacts {
  readonly kind: ItemKind;
  /**
   * The title words in order, joined by one space: the folded raw name, its styled letters as plain ones
   * (`ᴴᴰ` is `HD`), without a leading prefix code, the classifier's markers, the quality and version words and (films, series) the year.
   * Digits stay words: `Channel 1` and `Channel 2` differ, so do `Channel A +1` and `Channel A`.
   * A heading among the channels starts with `# `, so it is no channel's copy (CHORE-NAMES-20).
   */
  readonly key: string;
  /**
   * Films and series: `item.year` (its last word in the name is dropped from the key), else the
   * last year word, taken only if another word remains. Live items take none.
   */
  readonly year?: number;
  /**
   * The item's own markers, plus its prefix code's tag or, without a prefix, its category's tags;
   * in `LANG_TAGS` order, no repeats. Empty: nothing is known.
   */
  readonly langFacts: readonly LangTag[];
}

/** What item facts read of an item. */
export type ItemFactsInput = Pick<ItemSummary, 'kind' | 'name' | 'year'>;

/**
 * `CORE-19b`'s `itemFactsOf`: null when no title word is left, and for an episode, which is found
 * through its series and its place, never by its title (`compareEpisodeCopies`). `categoryTags`
 * are the tags of the category the item was read from (`[]` for an untagged one, or none known).
 */
export type ItemFactsOf = (
  item: ItemFactsInput,
  categoryTags: readonly LangTag[],
  rules?: ItemMatchingRules,
) => ItemMatchFacts | null;

/** `CORE-19b`'s `compareItems`: the level of a candidate against an origin of the same kind. */
export type CompareItems = (origin: ItemMatchFacts, candidate: ItemMatchFacts) => MatchLevel | null;

/**
 * An episode, for matching (ADR-0020 §2.3, §2.4): its series' facts and its place. Its own title is
 * not part of it: episode titles are written many ways and never compared.
 */
export interface EpisodeMatchFacts {
  /** The series' facts (`itemFactsOf` of the series' summary, kind `series`). */
  readonly series: ItemMatchFacts;
  readonly season: number;
  readonly number: number;
}

/**
 * `CORE-19b`'s `compareEpisodeCopies`: the series' level when both episodes sit at the same season
 * and number; null for another place, whatever the titles say.
 */
export type CompareEpisodeCopies = (
  origin: EpisodeMatchFacts,
  candidate: EpisodeMatchFacts,
) => MatchLevel | null;

/** A candidate with its level. */
export interface RankedCandidate<T> {
  readonly candidate: T;
  readonly level: MatchLevel;
}

/**
 * `CORE-19b`'s `rankCandidates`: the candidates that match, best level first, then the order they
 * came in (the provider's). Ties stay: two `exact` copies of one account (`Channel A HD`,
 * `Channel A FHD`) are both kept; none is dropped or chosen. Candidates without facts or level go.
 */
export type RankCandidates = <T>(
  origin: ItemMatchFacts,
  candidates: readonly T[],
  factsOf: (candidate: T) => ItemMatchFacts | null,
) => RankedCandidate<T>[];
