// The device's search, in one account and in all of them (CORE-16; US-37). DESIGN PR: the shapes and
// the numbers; `createSearchService` and `createAccountIndexes` come with DESIGN.md §12's pull
// requests, in Search's own lazy chunk.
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
