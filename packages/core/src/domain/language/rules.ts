// The content-language keyword rules, v2 (CORE-18a, CORE-18c; ADR-0019 §1; OD-01). DATA: the PO
// decides the content and tunes it in a data PR with fixture tests (docs/lanes.md), raising
// `LANGUAGE_RULES_VERSION`; the next category load then classifies every category again. Languages,
// countries and markers only, never a real provider's category names (ADR-0001).
//
// In two files, because the first download holds the titles' rules and not the categories': words.ts
// for the lists they share, category-rules.ts for the rest. Import this one only from code that
// loads later.
import { CATEGORY_NAME_RULES } from './category-rules.ts';
import type { ContentLanguageRules } from './types.ts';
import { LANGUAGE_RULES_VERSION, LANGUAGE_WORDS } from './words.ts';

export const CONTENT_LANGUAGE_RULES: ContentLanguageRules = {
  dataVersion: LANGUAGE_RULES_VERSION,
  prefixSeparators: ['|', ':', '-'],
  partSeparators: ['|'],
  ...LANGUAGE_WORDS,
  categories: CATEGORY_NAME_RULES,
};
