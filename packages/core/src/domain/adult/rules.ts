// The adult keyword list, v1 (CORE-09a; PRD PAR-02 lite: US-49 AC1; 03 §3.4.1). DATA: the PO
// decides the content and tunes it in a data PR with tests, bumping `dataVersion`. It is the
// default list: the household can change its own copy in Settings (US-49 AC1 "The list can be
// changed"; UX §4.12 "Adult keywords"), stored as a device setting (03 §5.2).
//
// US-49's examples (`xxx`, `adult`, `18+`, `+18`) plus the plural and the French and Arabic words
// for "adults" (brief open point 3). Words that name a rating only, never a provider's category
// names (ADR-0001). A keyword matches whole words of a category name (match.ts), so `adult` does
// not match "adulte"; list each form that should match.

/** The adult keyword rules: DATA with a version, like the content-language rules (ADR-0019 §1). */
export interface AdultKeywordRules {
  /** Shown in Diagnostics; a change of the default list bumps it. */
  readonly dataVersion: number;
  /** Written as a person reads them: any case, accents or Arabic diacritics; one word or several. */
  readonly keywords: readonly string[];
}

export const ADULT_KEYWORD_RULES: AdultKeywordRules = {
  dataVersion: 1,
  keywords: ['xxx', 'adult', 'adults', 'adulte', 'adultes', '18+', '+18', 'للكبار'],
};
