// The default of what compares categories (ADR-0020 §2.1): it brings the categories' own language rules
// along (domain/language/category-rules.ts), so import it only from code that loads later than a screen.
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from './rules.ts';
import type { MatchingRules } from './types.ts';

export const MATCHING_RULES: MatchingRules = {
  language: CONTENT_LANGUAGE_RULES,
  match: MATCH_RULES,
};
