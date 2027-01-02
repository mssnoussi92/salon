// @salon/core/search: the one matcher (US-38; ADR-0011 §3), for the companion's index (CMP-03a) and
// the device's fallback search in the data worker (CORE-16). `searchRowOf` once for each item, then
// `createSearchEngine`, then a search. The companion does its two halves apart: `packRows` when it
// builds an index, `searchEngineOf` when it opens one; `shownPlaces` says for its smart categories
// (US-64) what the household's choices leave. Pure functions: no I/O, no clock, no DOM.
// `SOURCE_HOST` is what the two sides write in place of a provider's address.
export {
  createSearchEngine,
  packRows,
  searchEngineOf,
  shownPlaces,
  type PackedRows,
  type SearchableRows,
  type SearchEngine,
  type SearchMatch,
  type SearchMatches,
} from './engine.ts';
export { searchRowOf, type SearchRow } from './words.ts';
export { wordListOf, type WordList } from './word-list.ts';
export { SOURCE_HOST } from './source-host.ts';
