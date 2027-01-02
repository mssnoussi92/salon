// Other sources' parts (US-65; ADR-0020 §1–§3), a lazy chunk the slot (./other-sources.ts) loads
// the first time the player opens with two or more saved accounts:
// - PlayHolds (CORE-19a) around the data runtime's resolve: a copy's account session is held
//   while it plays (the account in use keeps its own `active` hold), let go when playback leaves
//   that account;
// - the SourceFinder (CORE-19c): an item's copies in the other saved accounts, by title in the index
//   the home server has of an account (CORE-21), else one category at a time (AGENTS.md rule 5), its
//   results forgotten for an account removed or given another host;
// - PLY-28's policy over the controller (every try is `play()`, through the one lease). Its
//   setting is Settings' (US-66, ./other-sources-setting.ts), which holds and writes the choice:
//   the policy reads the same record at its load, then follows the store, so a choice made in
//   Settings while the policy lives applies at once (its setMode writes the same value again).
//   An episode's place in its series is read from the series details of its own account, the one
//   in use or another (US-69: AccountCatalogues, ADR-0020 §12.4);
// - with the household's libraries (./grouped-live-parts.ts, CORE-20): the finder leaves out what
//   each library hides, and the policy knows the card of what plays, which of its copies follows one
//   that doesn't start, and which this device can't play, by its profile's rules; the player's end
//   screen asks for the next episode that only another account has. Without them, as before.
// Nothing here logs a nickname, a host, a title, an AccountId or a URL.
import {
  createCardCopies,
  createIndexCalls,
  createOtherSources,
  createPlayHolds,
  createSourceFinder,
  createTitleIndex,
  episodePlaceIn,
  lineOf,
  listWith,
  type AccountCatalogues,
  type AccountServices,
  type AccountView,
  type CopyChoice,
  type IndexCallsDeps,
  type OtherSourcesDeps,
  type OtherSourcesHandle,
  type OtherSourcesMode,
  type PlaybackControllerHandle,
  type PlaybackResolver,
  type RefuseStart,
  type TitleCard,
} from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import type { AccountId, ItemKey, LangTag } from '@salon/core/domain';
import {
  writable,
  type CapabilityProfile,
  type Clock,
  type CompanionClient,
  type Db,
  type Logger,
  type ReadableStore,
} from '@salon/core/ports';
import type { ChannelCopies, PlayerSources, SourceLists } from '@salon/ui';
import { copyChoice, versionInstead } from './copy-choice.ts';
import type { GroupedParts } from './grouped-live-parts.ts';

const NOBODY = writable<readonly AccountId[]>([]);

export interface SourcesPartsDeps {
  readonly playback: Pick<PlaybackControllerHandle, 'state' | 'position' | 'play' | 'intents'>;
  readonly data: Pick<DataClient, 'resolvePlayback' | 'catalogue'>;
  readonly services: Pick<AccountServices, 'pool' | 'activeId' | 'account' | 'keepIndexRef'>;
  /** SessionService.accounts: the saved accounts in the user's order, as screens show them. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /** Any saved account's catalogue (an episode's place, `episodePlaceIn`). */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  /** Settings → Playback → When a stream fails (US-66): the choice the policy follows. */
  readonly mode: ReadableStore<OtherSourcesMode>;
  /**
   * Grouped Live TV's sources of the row playing (US-67b; ADR-0020 §4.9): its other sources are
   * offered or tried at once, before the finder looks in the accounts that it is without (CORE-21c).
   * Absent: the finder looks, as for any item.
   */
  readonly sourcesOf?: OtherSourcesDeps['sourcesOf'];
  /** The household by title (CORE-20): its parts, and what orders a card's copies. */
  readonly household?: {
    /** The parts once they are there, null before; `load` never rejects. */
    readonly load: () => Promise<unknown>;
    readonly loaded: () => Pick<
      GroupedParts,
      'cards' | 'cardMemory' | 'episodes' | 'languages'
    > | null;
    /** The accounts that take part, the one in use first (`AccountsView.takingPart`). */
    readonly takingPart: ReadableStore<readonly AccountId[]>;
    /** The household's languages, the first wanted first (`TrackPreferences.audio`). */
    readonly languages: () => readonly LangTag[];
  };
  /** The home server, whose indexes the finder asks by title (CORE-21). Absent: categories alone. */
  readonly companion?: IndexCallsDeps & Pick<CompanionClient, 'capabilities'>;
  /** This device's profile and engine: what it can't play is neither tried nor offered (CORE-20). */
  readonly profile: CapabilityProfile;
  readonly engineMajor: number;
  /** salon-library: the policy's setting record. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
}

export interface SourcesParts {
  readonly resolver: PlaybackResolver;
  readonly refuse: RefuseStart;
  /** The controller's `movesOn` hook (CORE-20). */
  readonly movesOn: OtherSourcesHandle['movesOn'];
  /** The player's `sources` dep, the pages' (US-71) and a favourite channel's sheet's (US-72). */
  readonly player: PlayerSources & SourceLists & ChannelCopies;
  dispose(): void;
}

export function createSourcesParts(deps: SourcesPartsDeps): SourcesParts {
  const { playback, data, services, accounts, catalogues, household, mode, db, clock, log } = deps;
  const { companion } = deps;
  const holds = createPlayHolds({ pool: services.pool, data, activeId: services.activeId, log });
  const unfollow = holds.follow(playback.state);
  const index =
    companion === undefined
      ? undefined
      : createTitleIndex({
          index: createIndexCalls(companion),
          capabilities: companion.capabilities,
          account: services.account,
          forget: (id) => void services.keepIndexRef(id, null, clock.monotonic()),
          clock,
          log,
        });
  const finder = createSourceFinder({
    pool: services.pool,
    data,
    accounts,
    account: services.account,
    choices: (libraryKey) => household?.loaded()?.languages.of(libraryKey) ?? null,
    ...(index === undefined ? {} : { index }),
    playback: playback.state,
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
  /** The copies that a page's details have ruled out here: nothing starts or offers them either. */
  const known = new Set<ItemKey>();
  /** Those whose picture came: `playing` never comes without one. They aren't ruled out any more. */
  const played = new Set<ItemKey>();
  const see = (): void => {
    const now = playback.state.get();
    if (now.s === 'playing') played.add(now.ctx.itemKey);
  };
  const stopSeeing = playback.state.subscribe(see);
  see();
  const choice = (card: TitleCard): CopyChoice =>
    copyChoice(
      {
        takingPart: household?.takingPart ?? NOBODY,
        languages: household?.languages ?? (() => []),
        profile: deps.profile,
        engineMajor: deps.engineMajor,
        known,
        played,
      },
      household?.loaded()?.cards,
      card,
    );
  const policy = createOtherSources({
    playback,
    intents: playback.intents,
    finder,
    accounts,
    episodePlace: (origin, signal) =>
      episodePlaceIn(catalogues.of(origin.accountId), origin, { signal, priority: 'user' }),
    ...(deps.sourcesOf === undefined ? {} : { sourcesOf: deps.sourcesOf }),
    ...(household === undefined
      ? {}
      : {
          cards: {
            of: (itemKey) => household.loaded()?.cardMemory.of(itemKey),
            choice,
            same: (episode, series, signal) =>
              household.loaded()?.episodes.same(episode, series, 'user', signal) ??
              Promise.resolve(null),
          },
        }),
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
    movesOn: policy.movesOn,
    player: {
      state: policy.state,
      notice: policy.notice,
      accounts,
      lineOf,
      listWith,
      copies: (card, open) => createCardCopies({ accounts, finder }, card, open, choice(card)),
      channelCopies: ({ accountId, item }, exclude, signal) =>
        finder.find({ accountId, item }, { mode: 'all', signal, exclude }),
      versionInstead(card, open, codecs) {
        const next = versionInstead({ ...deps, played }, choice(card), card, open, codecs);
        if (next === null) known.delete(open.itemKey);
        else known.add(open.itemKey);
        return next;
      },
      hasPlayed: ({ itemKey }) => played.has(itemKey),
      // The policy's, which has read the stored choice: Settings' store has when that screen opened.
      mode: policy.mode,
      list: (signal) => policy.list(signal),
      choose: (candidate) => policy.choose(candidate),
      retryOrigin: () => policy.retryOrigin(),
      leave: () => {
        policy.leave();
      },
      nextElsewhere: (episode, signal) =>
        household?.loaded()?.episodes.next(episode, choice, signal) ?? Promise.resolve(null),
    },
    dispose() {
      stopMode();
      stopSeeing();
      stopAccounts();
      policy.dispose();
      index?.dispose();
      unfollow();
      holds.dispose();
    },
  };
}
