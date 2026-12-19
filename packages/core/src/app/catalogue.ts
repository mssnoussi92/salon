// The catalogue for screen models (03 §3.1 rule 3, §3.4.4). A TL contract in L3's folder, like the
// Data API in L2's: changed only through a contract PR. Built by `CORE-10` (BE-2, M1.1: after
// `CORE-07c`, before `WSK-01`) on top of `DataClient.catalogue()`.
import type { CatalogueRepository } from '../data/index.ts';

/**
 * The active account's catalogue, and screen models' only way to it: ui never imports core/data
 * (depcruise `ui-uses-services-only`), and `@salon/core/app` re-exports the view types (`Cached`,
 * `LoadOpts`, `CacheRef`, `Revalidated`). It follows the active account (`SessionService.active`;
 * in WSK-01, the composition root's own store): each call goes to the account active when it is
 * made, and `onRevalidated` listeners move with an account switch (US-07 AC2). The signatures and
 * rules are CatalogueRepository's. `clear` stays with the services that own it, and the v0.2
 * fallback search with SearchService. With no active account a call rejects with
 * AppFailure(UNKNOWN, op); the router never opens a catalogue screen then.
 */
export type CatalogueService = Pick<
  CatalogueRepository,
  'categories' | 'items' | 'movieDetail' | 'seriesDetail' | 'nowNext' | 'onRevalidated'
>;
