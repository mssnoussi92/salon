// @salon/core/app: the app services (L3), the PlaybackController (L7) and their contracts. The
// services are exported from here as they arrive.
// The store helpers live in ports (focus may import ports only); they are re-exported here so
// services and features import them with the other app pieces.
export {
  derived,
  writable,
  type Equals,
  type StoreValues,
  type WritableStore,
} from '../ports/store.ts';
export type { CatalogueService } from './catalogue.ts';
// The CatalogueService over the DataClient, following the active account (CORE-10).
export {
  createCatalogueService,
  type ActiveAccount,
  type CatalogueServiceDeps,
} from './catalogue-service.ts';
// Saved accounts: the SessionService and the AccountService (CORE-11a), on the session pool.
export * from './accounts/index.ts';
// Several accounts together (ADR-0020): the play holds, the limits and the shapes (CORE-19a).
export * from './sources/index.ts';
// The redacting logger and the salon-diag ring buffers (CORE-03).
export * from './diagnostics/index.ts';
// salon-library, the LibraryRepository, the web SecretStore and the eviction canary (CORE-08).
export * from './library/index.ts';
// The error taxonomy: code + op → condition, actions and the Details line (US-51a).
export * from './errors/index.ts';
// Content languages: the ContentLanguageService and the one visibility rule's inputs (CORE-18b).
export * from './languages/index.ts';
// App updates: `/version.json` read on returning to Home, the reload offered (CORE-13).
export * from './update/index.ts';
// The CompanionClient, lite: `/api/v1/capabilities`, a 404 = none (CORE-12).
export * from './companion/index.ts';
// Phone-to-TV login: the HandoffService, the TV's side and the phone's (CORE-17, ADR-0012).
export * from './handoff/index.ts';
// Search in every account, and the accounts' indexes (CORE-16, ADR-0011).
export * from './search/index.ts';
// Smart categories: a filter over the accounts' whole catalogues (US-64, its design).
export * from './smart/index.ts';
// Salon's own categories: a language and a theme over every account's lists (US-72, its design).
export * from './salon/index.ts';
// The actors: who plays in a title, and the accounts' films and series with somebody (US-75).
export * from './people/index.ts';
// The PlaybackController's module (L7, PLT; PLY-01a): `createPlaybackController`, the lease, the
// stand-in route selector, the construction types, seams, timings and the US-47 machine as data.
export * from './playback/index.ts';
// The Data API's view types, for screen models: ui may import core/app, never core/data
// (03 §3.1 rule 3; depcruise `ui-uses-services-only`).
export type { CacheRef, Cached, LoadOpts, Revalidated } from '../data/index.ts';
