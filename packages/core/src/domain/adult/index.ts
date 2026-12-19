// The adult keyword rule in the domain (CORE-09a; PAR-02 lite, US-49 AC1): the default list as data
// and the whole-word match. The visibility function and the Settings switch come with CORE-18b and
// CORE-11b.
export { isAdultCategory } from './match.ts';
export { ADULT_KEYWORD_RULES, type AdultKeywordRules } from './rules.ts';
