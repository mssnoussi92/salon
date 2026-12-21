// Several accounts together (ADR-0020; CORE-19a, CORE-19c, CORE-19e): the play holds around the
// controller's resolver, the source finder, the account chooser's view, another account's
// catalogue, the limits, and the shapes of the pool, the finder and grouped Live TV. The pool
// itself is made once, by the account services (`AccountServices.pool`), so it has one owner.
export {
  ACCOUNTS_VIEW_SETTING,
  DEFAULT_ACCOUNTS_VIEW,
  DEFAULT_GROUPED_LIVE,
  FINDER_LIMITS,
  GROUPED_LIVE_SETTING,
  POOL_LIMITS,
} from './limits.ts';
export { createAccountCatalogues } from './account-catalogues.ts';
export { createAccountsView } from './accounts-view.ts';
export { createSourceFinder } from './finder.ts';
export { createPlayHolds } from './play-holds.ts';
export { ACCOUNTS_VIEWS, HOLD_PURPOSES } from './types.ts';
export type {
  AccountCatalogues,
  AccountCataloguesDeps,
  AccountsExpiry,
  AccountSearch,
  AccountsView,
  AccountsViewDeps,
  AccountsViewHandle,
  AccountsViewMode,
  ChannelSource,
  ExpiryBannerFact,
  ExpiryChipFact,
  FinderLimits,
  FindOpts,
  FindOrigin,
  FindRun,
  GroupedChannel,
  GroupedChannels,
  GroupedLive,
  GroupedLiveDeps,
  GroupedRail,
  GroupNote,
  HoldPurpose,
  LiveGroup,
  LiveGroupMember,
  PlayHolds,
  PlayHoldsDeps,
  PoolLimits,
  SessionHold,
  SourceCandidate,
  SourceFinder,
  SourceFinderDeps,
  SourceSessionPool,
  SourceSessionPoolDeps,
} from './types.ts';
