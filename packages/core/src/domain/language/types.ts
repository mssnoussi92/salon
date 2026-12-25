// Shapes of the content-language classifier (CORE-18a; ADR-0019 §1). L3's own types, not contracts:
// the frozen shapes the classifier shares with storage and the UI are `LangTag` and
// `Category.langTags` (domain/catalogue.ts) and the chips (domain/language-prefs.ts).
import type { CatalogueKind, Category, LangTag } from '../catalogue.ts';

/** ADR-0019 §1's rule kinds, in the order they apply. */
export const LANGUAGE_RULE_KINDS = ['marker', 'prefix', 'word', 'country', 'script'] as const;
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

/** The lists that a category, an item's name (`readItemSignals`) and a title (domain/text) share. */
export interface LanguageWords {
  /** Rule 1: subtitle and dubbing markers, in brackets or as phrases. A marker consumes its words. */
  readonly markers: LanguagePhrases<MarkerTag>;
  /** Rule 2: language codes of 2–3 letters, matched only before the first prefix separator. */
  readonly prefixes: LanguagePhrases<LanguageNameTag>;
  /** Rule 3: language words in either script. */
  readonly words: LanguagePhrases<LanguageNameTag>;
}

/** What every name is read by, an item's or a category's (`readItemSignals`, `classifyCategory`). */
export interface NameRules extends LanguageWords {
  /** Rule 2 looks at the 2–3 letters before the first of these characters (leading ones skipped). */
  readonly prefixSeparators: readonly string[];
  /** These split a bilingual name into parts; a phrase never spans two parts. */
  readonly partSeparators: readonly string[];
}

/**
 * What only a category is read by (version 2, CORE-18c): its code however the provider writes it, and
 * the countries. An item's name isn't read so, and neither is a title: there are 100,000 of them, and
 * nobody reviews them.
 */
export interface CategoryNameRules {
  /** Rule 1, beside the shared ones: `DUB AR` in a title may be anything. */
  readonly markers: LanguagePhrases<MarkerTag>;
  /**
   * No marker of a category, though a shared one is in it: its contrary (`غير مترجم`, not subtitled), or
   * a word for several languages (`MULTI-SUBS`). No tag, and the words stay topic words.
   */
  readonly notMarkers: LanguagePhrases<MarkerTag>;
  /**
   * These end a code wherever they stand (`FR • …`, `[FR] …`): characters and ranges, as between the
   * brackets of a regular expression. The text normaliser makes a space of every one of them.
   */
  readonly separators: string;
  /** These too, but ordinary names hold them (`Sci-Fi`): only beside a space or a separator. */
  readonly dashes: string;
  /**
   * First words that say no language, skipped when a separator follows, two at most: the next word is
   * then the code (`VOD | FR - …`). They also stand beside a code in a pair (`|BE-FR| …`).
   */
  readonly leads: {
    /** Say the kind of the list they are in: with a code after them they add nothing. */
    readonly kinds: { readonly [K in CatalogueKind]: readonly string[] };
    /** A region: the code after it says more. */
    readonly regions: readonly string[];
    /** Say something of their own, so they stay topic words: a packaging, or a place of several languages. */
    readonly others: readonly string[];
    /** Regions of other languages, one place: `other` when nothing else in the name says more (`AS | …`). */
    readonly elsewhere: readonly string[];
  };
  /** Leads too (`4K | FR | …`), and what may follow a last code (`… FR HD`) or stand in an Arabic name. */
  readonly qualities: readonly string[];
  /**
   * One line per country, or per language that isn't one country's: `codes; names; words`, the codes
   * with spaces between and the rest with commas (`TR TUR; Turkey, Türkiye; Turkish, Türk`).
   * - A code counts in capitals, where a code goes (rule 2). It joins `prefixes`.
   * - A name counts for live categories, when no code before and no word matched (rule 4); and for
   *   films and series alone in the place of its line's codes (`Turkey | …`).
   * - A word counts anywhere (rule 3). It joins `words`.
   *
   * The first spelling names the line in `CategoryClassification.places`: `TR | …` and `Turkey …` are
   * the same place. A line whose first spelling is its tag (`FR`, `AR`, `EN`) is no place of its own.
   */
  readonly places: { readonly [K in LanguageNameTag]?: readonly string[] };
  /** Codes that one space may part from the rest (`FR EXAMPLE HD`, `EXAMPLE FR`): no word, and no other thing's initials. */
  readonly besideSpace: readonly string[];
  /** Also those, when the word after isn't in capitals: `EN Series`, not `EN DIRECT`. */
  readonly beforeLowerCase: readonly string[];
  /** And when the word before isn't: `Example IT`, not `WATCH IT`. */
  readonly afterLowerCase: readonly string[];
  /** A list with one of these words has more languages than the code beside it says: never `other`. */
  readonly several: readonly string[];
  /** A code of `other`, and the words before it that make something else of it (`SPORT | PL`: the Premier League). */
  readonly doubtful: { readonly [code: string]: readonly string[] };
  /** Codes that are words or other things' initials too: only alone in a field, at the start (`LA | …`, not `… (LA)`). */
  readonly onlyFirst: readonly string[];
  /** Codes that also start an Arabic name in Latin letters (`Es-…`): not before a dash inside a word. */
  readonly articles: readonly string[];
  /**
   * Regions of one language, for films and series too, and subjects in one language: these count when
   * nothing else does, and stay topic words.
   */
  readonly subjects: LanguagePhrases<LanguageNameTag>;
  /**
   * That month's series are the Arab channels': in a list of series, with a year or an Arab country,
   * when nothing else counts (`Ramadan 2026`). They stay topic words.
   */
  readonly ramadan: readonly string[];
  /**
   * Rule 5: whether a name in Arabic letters alone is Arabic, and a list of films or of series with
   * Arabic words Arabic too when all that the other rules read is `other`.
   */
  readonly readsScript: boolean;
  /** It isn't, with one of these words (`أفلام أجنبية`: foreign films). */
  readonly notArabic: readonly string[];
}

/**
 * The keyword rules (ADR-0019 §1): DATA, tuned by the PO in a data PR with fixture tests, never a
 * real provider's category names (ADR-0001). Every change bumps `dataVersion` and with it the number
 * that is stored with the tags; the names that are stored are then read again when their list is next
 * asked for, and no provider is asked.
 */
export interface ContentLanguageRules extends NameRules {
  /**
   * `LANGUAGE_RULES_VERSION`: shown in Diagnostics. What is stored with the cached tags (`rulesVersion`,
   * 03 §5) isn't this number but one for these rules and the themes' together, `CATEGORY_RULES_VERSION`
   * (../salon/version.ts): this one in the thousands.
   */
  readonly dataVersion: number;
  /** What only a category's name is read by. */
  readonly categories: CategoryNameRules;
}

/**
 * What gives a list of categories their tags. The rules load when `load` is first called, not with the
 * data worker (docs/briefs/CORE-18c.md); `version` is known before, to tell which stored tags are old.
 */
export interface CategoryTagger {
  readonly version: number;
  /** Rejects when the rules can't be loaded, or once `signal` aborts. The next call tries again. */
  load(signal?: AbortSignal): Promise<TagCategories>;
}
export type TagCategories = (categories: readonly Category[]) => Category[];

/** One rule that fired. */
export interface LanguageRuleMatch {
  readonly rule: LanguageRuleKind;
  readonly tag: LangTag;
  /** The phrase as written in the rules, for Diagnostics and the PO's tuning (`English Sub`); of rule 5, none: empty. */
  readonly phrase: string;
}

/**
 * What `classifyCategory` found. "Not sure" is a result of its own: no rule fired, so no tag, and
 * nothing is guessed (ADR-0019 §1; G0-7 found it common). The visibility rule shows such a category
 * and the review list files it under "Not sure" (ADR-0019 §2).
 */
export interface CategoryClassification {
  /** In `LANG_TAGS` order, no repeats; what the worker stores as `Category.langTags`. */
  readonly tags: readonly LangTag[];
  /** Every rule that fired, in the order the rules applied (markers, prefix, words, countries, script). */
  readonly matched: readonly LanguageRuleMatch[];
  /** True exactly when no rule fired, so `tags` and `matched` are empty. */
  readonly notSure: boolean;
  /**
   * The folded words of the name that no rule consumed, in name order, repeats kept (`foldWords`,
   * ADR-0019 §7 steps 1–7): what the name says besides its languages. Matching across accounts
   * builds a category's topic words from them (ADR-0020 §2.1; CORE-19b).
   */
  readonly unclaimed: readonly string[];
  /**
   * The countries and languages that the consumed words name and the tags don't, sorted, each by its
   * line's first spelling (`CategoryNameRules.places`): `other` doesn't say which language, nor `ar`
   * which country, and `TR | Sports` and `DE | Sports` must not become one category (ADR-0020 §2.1).
   */
  readonly places: readonly string[];
}

/** One folded word of a name, and the rule that consumed it, if one did. */
export interface NameWordReading {
  /** The word after `foldWords` (ADR-0019 §7 steps 1–7). */
  readonly word: string;
  /** The rule that consumed it; a phrase of several words gives each of them the same match. */
  readonly match?: LanguageRuleMatch;
}
