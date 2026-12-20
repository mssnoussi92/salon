// Shapes of the content-language classifier (CORE-18a; ADR-0019 §1). L3's own types, not contracts:
// the frozen shapes the classifier shares with storage and the UI are `LangTag` and
// `Category.langTags` (domain/catalogue.ts) and the chips (domain/language-prefs.ts).
import type { LangTag } from '../catalogue.ts';

/** ADR-0019 §1's rule kinds, in the order they apply. */
export const LANGUAGE_RULE_KINDS = ['marker', 'prefix', 'word', 'country'] as const;
export type LanguageRuleKind = (typeof LANGUAGE_RULE_KINDS)[number];

/** The tags only a marker gives (ADR-0019 §1 rule 1). */
export type MarkerTag = Extract<LangTag, 'sub' | 'dub-ar'>;
/** The tags a prefix, a language word or a country name gives. */
export type LanguageNameTag = Exclude<LangTag, MarkerTag>;

/**
 * Phrases per tag, written the way a person reads them: any case, accents, brackets, either script
 * (`[مترجم]`, `Multi-Sub`, `Français`, `إنجليزي`). Each phrase is normalised with the text normaliser
 * before matching, so its spelling only has to fold to the same words as the names it should match.
 * Write Arabic adjectives in their base form, without the article ال and the feminine ة: the matcher
 * also accepts a name's word with the article, the feminine ending, or both (فرنسي matches
 * الفرنسية). A name that always carries the article is written with it (الجزائر).
 */
export type LanguagePhrases<T extends LangTag> = { readonly [K in T]?: readonly string[] };

/**
 * The keyword rules (ADR-0019 §1): DATA, tuned by the PO in a data PR with fixture tests, never a
 * real provider's category names (ADR-0001). Every change bumps `dataVersion`, and the next category
 * load classifies again.
 */
export interface ContentLanguageRules {
  /** Shown in Diagnostics and stored with the cached tags (`rulesVersion`, 03 §5). */
  readonly dataVersion: number;
  /** Rule 2 looks at the 2–3 letters before the first of these characters (leading ones skipped). */
  readonly prefixSeparators: readonly string[];
  /** These split a bilingual name into parts; a phrase never spans two parts. */
  readonly partSeparators: readonly string[];
  /** Rule 1: subtitle and dubbing markers, in brackets or as phrases. A marker consumes its words. */
  readonly markers: LanguagePhrases<MarkerTag>;
  /** Rule 2: language codes of 2–3 letters, matched only before the first prefix separator. */
  readonly prefixes: LanguagePhrases<LanguageNameTag>;
  /** Rule 3: language words in either script. */
  readonly words: LanguagePhrases<LanguageNameTag>;
  /** Rule 4: country names, for live categories only, when no prefix or language word matched. */
  readonly countries: LanguagePhrases<LanguageNameTag>;
}

/** One rule that fired. */
export interface LanguageRuleMatch {
  readonly rule: LanguageRuleKind;
  readonly tag: LangTag;
  /** The phrase as written in the rules, for Diagnostics and the PO's tuning (`English Sub`). */
  readonly phrase: string;
}

/**
 * What `classifyCategory` found. "Not sure" is a result of its own: no rule fired, so no tag, and
 * nothing is guessed from the script or anything else (ADR-0019 §1; G0-7 found it common). The
 * visibility rule shows such a category and the review list files it under "Not sure" (ADR-0019 §2).
 */
export interface CategoryClassification {
  /** In `LANG_TAGS` order, no repeats; what the worker stores as `Category.langTags`. */
  readonly tags: readonly LangTag[];
  /** Every rule that fired, in the order the rules applied (markers, prefix, words, countries). */
  readonly matched: readonly LanguageRuleMatch[];
  /** True exactly when no rule fired, so `tags` and `matched` are empty. */
  readonly notSure: boolean;
  /**
   * The folded words of the name that no rule consumed, in name order, repeats kept (`foldWords`,
   * ADR-0019 §7 steps 1–7): what the name says besides its languages. Matching across accounts
   * builds a category's topic words from them (ADR-0020 §2.1; CORE-19b).
   */
  readonly unclaimed: readonly string[];
}

/** One folded word of a name, and the rule that consumed it, if one did. */
export interface NameWordReading {
  /** The word after `foldWords` (ADR-0019 §7 steps 1–7). */
  readonly word: string;
  /** The rule that consumed it; a phrase of several words gives each of them the same match. */
  readonly match?: LanguageRuleMatch;
}
