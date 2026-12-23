// @salon/core/search: the one matcher (US-38; ADR-0011 §3), for the companion's index (CMP-03a) and
// the device's fallback search in the data worker (CORE-16). `searchRowOf` once for each item, then
// `createSearchEngine`, then a search. Pure functions: no I/O, no clock, no DOM.
export { createSearchEngine, type SearchEngine, type SearchMatches } from './engine.ts';
export { searchRowOf, type SearchRow } from './words.ts';
