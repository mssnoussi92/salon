// The rules as version 1 had them, for the tests that compare (CORE-18c): without `categories`, the
// classifier reads a name as version 1 did. Test files only.
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import type { CategoryNameRules, ContentLanguageRules } from './types.ts';

export const NO_CATEGORY_RULES: CategoryNameRules = {
  separators: '',
  dashes: '',
  leads: { kinds: { live: [], movie: [], series: [] }, regions: [], others: [] },
  codes: {},
  languageCodes: [],
  beforeSpace: [],
  beforeLowerCase: [],
  articles: [],
  countries: {},
};

export const RULES_V1: ContentLanguageRules = {
  ...CONTENT_LANGUAGE_RULES,
  dataVersion: 1,
  categories: NO_CATEGORY_RULES,
};
