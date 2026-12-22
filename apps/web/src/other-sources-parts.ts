// Other sources' parts (US-65; ADR-0020 §1–§3), a lazy chunk the slot (./other-sources.ts) loads
// the first time the player opens with two or more saved accounts:
// - PlayHolds (CORE-19a) around the data runtime's resolve: a copy's account session is held
//   while it plays (the account in use keeps its own `active` hold), let go when playback leaves
//   that account;
// - the SourceFinder (CORE-19c): an item's copies in the other saved accounts, one category at a
//   time (AGENTS.md rule 5), its results forgotten for an account removed or given another host;
// - PLY-28's policy over the controller (every try is `play()`, through the one lease). Its
//   setting is Settings' (US-66, ./other-sources-setting.ts), which holds and writes the choice:
//   the policy reads the same record at its load, then follows the store, so a choice made in
//   Settings while the policy lives applies at once (its setMode writes the same value again).
//   An episode's place in its series is read from the series details of its own account, the one
//   in use or another (US-69: AccountCatalogues, ADR-0020 §12.4).
// Nothing here logs a nickname, a host, a title, an AccountId or a URL.
import {
  createOtherSources,
  createPlayHolds,
  createSourceFinder,
  lineOf,
  type AccountCatalogues,
  type AccountServices,
  type AccountView,
  type OtherSourcesDeps,
  type OtherSourcesMode,
  type PlaybackControllerHandle,
  type PlaybackResolver,
  type RefuseStart,
} from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import type { EpisodePlace } from '@salon/core/domain';
import type { Clock, Db, Logger, PlayOrigin, ReadableStore } from '@salon/core/ports';
import type { PlayerSources } from '@salon/ui';

export interface SourcesPartsDeps {
  readonly playback: Pick<PlaybackControllerHandle, 'state' | 'position' | 'play' | 'intents'>;
  readonly data: Pick<DataClient, 'resolvePlayback' | 'catalogue'>;
  readonly services: Pick<AccountServices, 'pool' | 'activeId' | 'account'>;
  /** SessionService.accounts: the saved accounts in the user's order, as screens show them. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** Any saved account's catalogue (an episode's place, `episodePlace`). */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  /** Settings → Playback → When a stream fails (US-66): the choice the policy follows. */
  readonly mode: ReadableStore<OtherSourcesMode>;
  /**
   * Grouped Live TV's sources of the row playing (US-67b; ADR-0020 §4.9): its other sources are
   * offered or tried at once, with no lookup. Absent: the finder looks, as for any item.
   */
  readonly sourcesOf?: OtherSourcesDeps['sourcesOf'];
  /** salon-library: the policy's setting record. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
}

export interface SourcesParts {
  readonly resolver: PlaybackResolver;
  readonly refuse: RefuseStart;
  /** The player's `sources` dep. */
  readonly player: PlayerSources;
  dispose(): void;
}

export function createSourcesParts(deps: SourcesPartsDeps): SourcesParts {
  const { playback, data, services, accounts, catalogues, mode, db, clock, log } = deps;
  const holds = createPlayHolds({ pool: services.pool, data, activeId: services.activeId, log });
  const unfollow = holds.follow(playback.state);
  const finder = createSourceFinder({
    pool: services.pool,
    data,
    accounts,
    account: services.account,
    clock,
    log,
  });
  // An account removed, or given another host (Edit account): its results go (CORE-19c).
  let hosts = new Map(accounts.get().map((view) => [view.id, view.maskedHost]));
  const stopAccounts = accounts.subscribe((views) => {
    const now = new Map(views.map((view) => [view.id, view.maskedHost]));
    for (const [id, host] of hosts) {
      if (now.get(id) !== host) finder.forget(id);
    }
    hosts = now;
  });
  const episodePlace = async (
    origin: PlayOrigin,
    signal: AbortSignal,
  ): Promise<EpisodePlace | null> => {
    const { seriesId } = origin;
    if (seriesId === undefined) return null;
    const catalogue = catalogues.of(origin.accountId);
    const { data: series } = await catalogue.seriesDetail(seriesId, { signal, priority: 'user' });
    const episode = series.episodes.find((one) => one.id === origin.item.id);
    return episode === undefined ? null : { season: episode.season, number: episode.number };
  };
  const policy = createOtherSources({
    playback,
    intents: playback.intents,
    finder,
    accounts,
    episodePlace,
    ...(deps.sourcesOf === undefined ? {} : { sourcesOf: deps.sourcesOf }),
    db,
    clock,
    log,
  });
  // The policy reads the record itself; a choice made in Settings after that applies at once. Never
  // the other way: a store that couldn't read the record (Ask me) doesn't write over it. A failed
  // write is the policy's to log; its mode goes back, as Settings' does.
  const stopMode = mode.subscribe((next) => {
    if (policy.mode.get() !== next) policy.setMode(next).catch(() => undefined);
  });
  void policy.load();
  return {
    resolver: holds.resolver,
    refuse: policy.refuse,
    player: {
      state: policy.state,
      notice: policy.notice,
      accounts,
      lineOf,
      list: (signal) => policy.list(signal),
      choose: (candidate) => policy.choose(candidate),
      retryOrigin: () => policy.retryOrigin(),
    },
    dispose() {
      stopMode();
      stopAccounts();
      policy.dispose();
      unfollow();
      holds.dispose();
    },
  };
}
