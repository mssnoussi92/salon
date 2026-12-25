// Content languages in the domain (CORE-18a, CORE-18b; ADR-0019 §1, §2, §5): the category
// classifier, its keyword rules as data, the language chips, and the one visibility rule. The
// ContentLanguageService that holds the household's choices is in core/app/languages.
export { languageChips } from './chips.ts';
export { classifyCategory } from './classify.ts';
export { CONTENT_LANGUAGE_RULES } from './rules.ts';
export { createCategoryTagger } from './tagger.ts';
export { LANGUAGE_RULES_VERSION } from './words.ts';
export {
  LANGUAGE_RULE_KINDS,
  type CategoryClassification,
  type CategoryTagger,
  type ContentLanguageRules,
  type LanguageNameTag,
  type LanguagePhrases,
  type LanguageRuleKind,
  type LanguageRuleMatch,
  type MarkerTag,
  type TagCategories,
} from './types.ts';
export {
  DEFAULT_CONTENT_LANGUAGES,
  REVIEW_GROUPS,
  categoryNameSnapshot,
  isCategoryVisible,
  matchOverrides,
  meetsSelection,
  reviewGroup,
  type CategoryVisibility,
  type ReviewGroup,
  type VisibilityFacts,
} from './visibility.ts';
