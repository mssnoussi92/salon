// Shapes of the content-language classifier (CORE-18a; ADR-0019 §1). L3's own types, not contracts:
// the frozen shapes the classifier shares with storage and the UI are `LangTag` and
// `Category.langTags` (domain/catalogue.ts) and the chips (domain/language-prefs.ts).
import type { CatalogueKind, LangTag } from '../catalogue.ts';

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
 * How else a category's name starts than `FR | …` (version 2, CORE-18c). Only a category is read this
 * way, and only for its tag. An item's name isn't (`readItemSignals`), and neither is a title
 * (domain/text): there are 100,000 of them, and nobody reviews them.
 */
export interface CategoryNameRules {
  /**
   * These end a code wherever they stand (`FR • …`, `[FR] …`): characters and ranges, as between the
   * brackets of a regular expression. The text normaliser makes a space of every one of them.
   */
  readonly separators: string;
  /** These too, but ordinary names hold them (`Sci-Fi`): only beside a space or a separator. */
  readonly dashes: string;
  /**
   * First words that say no language, skipped when a separator follows, two at most: the next word is
   * then the code (`VOD | FR - …`).
   */
  readonly leads: {
    /** Say the kind of the list they are in: with a code after them they add nothing. */
    readonly kinds: { readonly [K in CatalogueKind]: readonly string[] };
    /** A region: the code after it says more. */
    readonly regions: readonly string[];
    /** Say something of their own, so they stay topic words: a packaging, or a place of several languages. */
    readonly others: readonly string[];
  };
  /** Codes that `prefixes` doesn't have. */
  readonly codes: LanguagePhrases<LanguageNameTag>;
  /** Codes of a language, not of one of its countries: they say all that their tag does. */
  readonly languageCodes: readonly string[];
  /** Codes that a space may follow (`FR EXAMPLE HD`): no word, and no other thing's initials. */
  readonly beforeSpace: readonly string[];
  /** The same, when the next word isn't in capitals: `EN Series`, not `EN DIRECT`. */
  readonly beforeLowerCase: readonly string[];
  /** Codes that also start an Arabic name in Latin letters (`Es-…`): not before a dash inside a word. */
  readonly articles: readonly string[];
  /** Country names that `countries` doesn't have, under the same rule. */
  readonly countries: LanguagePhrases<LanguageNameTag>;
}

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
  /** Version 2 of rules 2 and 4: what only a category's name is read for. */
  readonly categories: CategoryNameRules;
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
   *
   * A code or a country that only version 2 reads (`CategoryNameRules`) gives its tag and stays here,
   * unless it is the language's own code: `other` doesn't say which language, nor `ar` which country,
   * and `TR • Sports` and `DE • Sports` must not become one category.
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
