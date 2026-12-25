// @salon/core/data: the Data API (TL contract) now; the repositories, scheduler and cache policy
// (L2) are exported from here as they arrive.
export type {
  CacheRef,
  Cached,
  CatalogueRepository,
  DataClient,
  LibraryRepository,
  LoadOpts,
  OpenSessionRequest,
  Revalidated,
} from './api.ts';
export {
  CACHE_STORES,
  openCatalogueCache,
  SALON_CACHE_VERSION,
  upgradeSalonCache,
} from './catalogue-cache.ts';
export type { OpenCatalogueCacheDeps } from './catalogue-cache.ts';
export {
  CATALOGUE_TTL_MS,
  createCatalogueRepository,
  DEFAULT_CACHE_BUDGET_BYTES,
  QUOTA_EVICTION_SHARE,
} from './catalogue-repository.ts';
export type {
  CatalogueRepositoryDeps,
  CatalogueSource,
  SessionCatalogue,
} from './catalogue-repository.ts';
export { contentHash } from './content-hash.ts';
export { createFirstAnswers, NO_ANSWER } from './first-answer.ts';
export { createIndexPages } from './index-pages.ts';
export type { IndexPagesDeps, IndexPlace, ListRefused } from './index-pages.ts';
export {
  NOW_NEXT_FAILURES_BEFORE_PAUSE,
  NOW_NEXT_MAX_IN_FLIGHT,
  NOW_NEXT_PAUSE_MS,
  NOW_NEXT_TTL_MS,
} from './now-next.ts';
export { REQUEST_POLICIES, requestPolicy } from './request-policy.ts';
export type { RequestPolicy } from './request-policy.ts';
export { createRequestScheduler, MAX_CONCURRENT_REQUESTS } from './request-scheduler.ts';
export type { RequestSchedulerDeps } from './request-scheduler.ts';
export { createCachedSearch } from './search-cached.ts';
export { createTagRules } from './tag-rules.ts';
export type { TagRules, TagRulesDeps } from './tag-rules.ts';
export { upgradeInSteps } from './upgrade.ts';
export type { UpgradeStep } from './upgrade.ts';
