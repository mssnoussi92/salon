// The device's search, in one account and in all of them (CORE-16; US-37): the shapes, the numbers
// and the accounts' indexes. `createSearchService` comes with DESIGN.md §12's fourth pull request.
// Nothing makes either before Search has a screen (US-37), and then in its own lazy chunk.
export { createAccountIndexes } from './account-indexes.ts';
export { SEARCH_LIMITS } from './limits.ts';
export type {
  AccountIndexes,
  AccountIndexesDeps,
  BuildPhase,
  BuildPlan,
  IndexRef,
  PlannedBuild,
  ScopeLine,
  SearchCard,
  SearchCards,
  SearchLimits,
  SearchService,
  SearchServiceDeps,
  SearchView,
  SearchVisit,
} from './types.ts';
