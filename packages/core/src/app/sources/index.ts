// Several accounts together (ADR-0020; CORE-19a, CORE-19c, CORE-19d, CORE-19e): the play holds
// around the controller's resolver, the source finder, the account chooser's view, another
// account's catalogue, grouped Live TV with its setting and each library's choices, the limits, and
// the shapes of the pool and the finder. The pool itself is made once, by the account services
// (`AccountServices.pool`), so it has one owner.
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
export { createGroupedLive } from './grouped-live.ts';
export { createGroupedLiveSetting } from './grouped-live-setting.ts';
export { entryHolding, rowHolding, zapEntriesOfRows, zapEntryOf } from './grouping.ts';
export { createLibraryLanguages } from './library-languages.ts';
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
  AppFavourites,
  ChannelSource,
  ExpiryBannerFact,
  ExpiryChipFact,
  FinderLimits,
  FindOpts,
  FindOrigin,
  FindRun,
  GroupedChange,
  GroupedChannel,
  GroupedChannels,
  GroupedLive,
  GroupedLiveDeps,
  GroupedLiveSetting,
  GroupedLiveSettingDeps,
  GroupedLoadOpts,
  GroupedRail,
  GroupNote,
  HoldPurpose,
  LibraryChoices,
  LibraryLanguages,
  LibraryLanguagesDeps,
  LiveGroup,
  LiveGroupMember,
  PlayHolds,
  PlayHoldsDeps,
  PoolLimits,
  SavedLibrary,
  SessionHold,
  SourceCandidate,
  SourceFinder,
  SourceFinderDeps,
  SourceSessionPool,
  SourceSessionPoolDeps,
} from './types.ts';
