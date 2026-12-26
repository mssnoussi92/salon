// Who starts the preparation of an index for Salon's films and series: opening Movies or Series (US-72
// PR 6c; OD-30 item 2; ADR-0024 §6). It says which accounts, and when; the asking, the following and the
// stopping are the search's (../search/account-indexes.ts), by OD-27's rules as they are: nothing beside
// something that plays here, and what runs is stopped when something starts. Main thread.
//
// - **Nothing on the screen waits for it:** the section opens as if it weren't there, and an index that is
//   ready is found at the next opening of an entry or of the rail.
// - **An opening only notes that an index is wanted,** once the section has stayed for 2 s. The usual way
//   in is to open Movies and start a film: a build begun at once would be stopped, and the day gone.
// - **It begins after two quiet minutes in a row:** the app visible, nothing playing, no other screen that
//   follows builds. On any screen, and after the film too. What is wanted is kept until then.
// - One server after another. A film that starts, or an app that is hidden, keeps the next ones for the
//   next two quiet minutes; the one that runs is stopped by the film, and goes on when the app is hidden.
// - **Once a day at most for each provider's server.** A server whose account has an index of less than
//   24 h, whoever made it, has had its day. So has one for which a section of this device started a
//   build or was refused one, also when a film stopped it or its answer was lost. What is only wanted has
//   cost nothing, and neither has a build of Search's that a film stopped.
// - **For the whole house the companion holds that limit** (`onceADay`): it refuses when another device
//   used the server's day, and says for how long still. One from before it starts the build, and then
//   each device keeps the limit for itself.
// - The other devices: before it asks for a build, it asks how the known indexes are. One that another
//   device has built since counts, and a server whose build runs is left alone. The companion runs one
//   build at a time, and gives two devices with one login the same one.
// - **One account of a server:** one without an index first, then the oldest index, and the account in use
//   when they are equal. Accounts known to have the same lists count as one, by their newest index.
// - What is wanted, and what this device has asked for, is known in memory only: a new start forgets it,
//   but not the date of an index.
// - Logs carry counts: no account, no server (rule 12).
import { toAppError, type Account, type AccountId, type SourceKey } from '../../domain/index.ts';
import type {
  Clock,
  CompanionClient,
  Lifecycle,
  Logger,
  PlaybackState,
  ReadableStore,
  Unsubscribe,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { isPlaying } from '../search/builds.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import type { AccountIndexes, BuildPhase } from '../search/types.ts';
import { askedAccounts } from '../smart/household.ts';
import { SMART_PAGES } from '../smart/limits.ts';
import type { AccountsView } from '../sources/types.ts';

/** The owner's answer (OD-30 item 2). False: the indexes that Search made are used, and no visit asks. */
const SECTIONS_MAY_PREPARE = true;
/** Long enough to choose a film and start it (the coordinator's figure, UNVERIFIED in the household). */
const QUIET_MS = 2 * 60_000;

export interface SectionBuildsDeps {
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly account: (id: AccountId) => Account | undefined;
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  readonly indexes: Pick<AccountIndexes, 'refOf' | 'plan' | 'follow' | 'leave' | 'look'>;
  readonly capabilities: CompanionClient['capabilities'];
  readonly playback: ReadableStore<PlaybackState>;
  readonly lifecycle: Pick<Lifecycle, 'on'>;
  /** Known to have the same lists (`IndexEntries.haveSameLists`), of films or of series. */
  readonly haveSameLists: (a: AccountId, b: AccountId) => boolean;
  readonly clock: Clock;
  readonly log: Logger;
}

export interface SectionBuilds {
  /**
   * Movies or Series is on screen with Salon's categories. Gives what to call when it is left. What was
   * noted by then stays wanted, whatever screen comes next.
   */
  open(): () => void;
  dispose(): void;
}

/** The one build that is followed, and what was last heard of it. */
interface Step {
  readonly accountId: AccountId;
  readonly server: SourceKey;
  phase: BuildPhase;
}

export function createSectionBuilds(deps: SectionBuildsDeps): SectionBuilds {
  const { account, indexes, playback, clock, log } = deps;
  const asked = askedAccounts(deps);
  /** Until when the server has had its day, by what this device was told (`Clock.monotonic`). */
  const usedUntil = new Map<SourceKey, number>();
  const day = SEARCH_LIMITS.indexMaxAgeMs;
  let isWanted = false;
  /** The servers that had their turn since the last opening, whatever came of it. */
  const tried = new Set<SourceKey>();
  let isVisible = true;
  let isDisposed = false;
  let isLooking = false;
  let step: Step | null = null;
  let quiet: Unsubscribe | undefined;

  /** Search or a smart category that is open asks by its own rule, and isn't put out of its place. */
  const isQuiet = (): boolean =>
    isVisible && !isPlaying(playback.get()) && step === null && indexes.plan.get().length === 0;

  /** The servers in the accounts' order, the one in use first, each with its accounts. */
  function servers(): ReadonlyMap<SourceKey, readonly AccountId[]> {
    const views = deps.accounts.get();
    const inUse = views.find((one) => one.isActive)?.id;
    const ids = [...asked.get()].sort((a, b) => Number(b === inUse) - Number(a === inUse));
    const all = new Map<SourceKey, AccountId[]>();
    for (const id of ids) {
      const server = account(id)?.sourceKey;
      if (server === undefined) continue;
      const those = all.get(server);
      if (those === undefined) all.set(server, [id]);
      else those.push(id);
    }
    return all;
  }

  const builtAt = (id: AccountId): number | undefined => indexes.refOf(id)?.builtAt;
  /** A date in the future counts as old, as for the search (../search/builds.ts). */
  const isFresh = (at: number | undefined): boolean =>
    at !== undefined && Math.abs(clock.now() - at) <= day;

  /** Every saved account of the server counts, also one that isn't looked at now. */
  const accountsOn = (server: SourceKey): readonly AccountId[] =>
    deps.accounts.get().flatMap(({ id }) => (account(id)?.sourceKey === server ? [id] : []));

  const isUsed = (server: SourceKey): boolean =>
    clock.monotonic() < (usedUntil.get(server) ?? -Infinity);
  const use = (server: SourceKey, forMs = day): void => {
    usedUntil.set(server, clock.monotonic() + forMs);
  };
  const isDue = (server: SourceKey): boolean =>
    !tried.has(server) && !isUsed(server) && !accountsOn(server).some((id) => isFresh(builtAt(id)));

  /** The one to prepare, of accounts in the order that decides between equals. */
  function chosen(ids: readonly AccountId[]): AccountId | undefined {
    const newest = (id: AccountId): number =>
      Math.max(
        ...ids
          .filter((other) => other === id || deps.haveSameLists(id, other))
          .map((other) => builtAt(other) ?? 0),
      );
    return [...ids].sort((a, b) => newest(a) - newest(b))[0];
  }

  /** The next server's account, null when none is due. */
  async function nextOne(): Promise<Pick<Step, 'accountId' | 'server'> | null> {
    const due = [...servers()].filter(([server]) => isDue(server));
    if (due.length === 0) return null;
    const building = await indexes.look(due.flatMap(([server]) => accountsOn(server)));
    for (const [server, ids] of due) {
      if (!isDue(server) || accountsOn(server).some((id) => building.has(id))) continue;
      const accountId = chosen(ids);
      if (accountId !== undefined) return { accountId, server };
    }
    return null;
  }

  async function prepare(): Promise<void> {
    if (isLooking) return;
    isLooking = true;
    try {
      const canAnswer = deps.capabilities.get()?.features.salonTitles === true;
      const next = SECTIONS_MAY_PREPARE && canAnswer ? await nextOne() : null;
      if (next === null) isWanted = false;
      else if (isWanted && isQuiet()) begin(next);
    } catch (caught) {
      // The companion is away: the lists are there, and the next opening asks.
      isWanted = false;
      log.info('Salon’s titles: no index is asked for', {
        code: toAppError(caught, 'search').code,
      });
    } finally {
      isLooking = false;
    }
    check();
  }

  function begin({ accountId, server }: Pick<Step, 'accountId' | 'server'>): void {
    log.info('Salon’s titles: an index is asked for', { accounts: 1 });
    indexes.follow([accountId], { by: 'section' });
    step = { accountId, server, phase: { at: 'rest' } };
    heard();
  }

  /** Follows no more. `ensure` may be on its way: it can have started the build, so the day is used. */
  function interrupt({ server, phase }: Step): void {
    if (phase.at === 'waiting' && phase.from <= clock.now()) use(server);
    step = null;
    indexes.leave('section');
  }

  /** The plan has changed. */
  function heard(): void {
    if (step === null) {
      check();
      return;
    }
    const { accountId, server } = step;
    const phase = indexes.plan.get().find((one) => one.accountId === accountId)?.phase;
    if (phase === undefined) {
      // Another screen follows builds now.
      interrupt(step);
      check();
      return;
    }
    step.phase = phase;
    const dayLeftMs = phase.at === 'gave-up' ? phase.dayLeftMs : undefined;
    const isAway =
      phase.at === 'gave-up' &&
      dayLeftMs === undefined &&
      (phase.error === 'COMPANION_UNAVAILABLE' || phase.error === 'DEVICE_OFFLINE');
    const isBegun =
      phase.at === 'running' ||
      (phase.at === 'gave-up' && (!isAway || phase.mayHaveStarted === true));
    if (isBegun && !isUsed(server)) use(server, dayLeftMs);
    if (phase.at === 'waiting' || phase.at === 'running') return;
    tried.add(server);
    if (isAway) isWanted = false;
    step = null;
    indexes.leave('section');
    // The quiet has lasted: the next server has its turn at once.
    if (isWanted && isQuiet()) void prepare();
    else check();
  }

  /** The two minutes run while all is quiet, and start again from nothing. */
  function check(): void {
    if (!isWanted || isLooking || !isQuiet()) {
      quiet?.();
      quiet = undefined;
      return;
    }
    quiet ??= clock.after(QUIET_MS, () => {
      quiet = undefined;
      void prepare();
    });
  }

  const stops = [
    indexes.plan.subscribe(heard),
    // What runs is stopped by the search's service, and isn't taken up again.
    playback.subscribe((state) => {
      if (step !== null && isPlaying(state)) interrupt(step);
      check();
    }),
    deps.lifecycle.on('hidden', () => {
      isVisible = false;
      // A build that runs goes on. One that waits for its turn isn't begun by an app nobody sees.
      if (step?.phase.at === 'waiting') interrupt(step);
      check();
    }),
    deps.lifecycle.on('visible', () => {
      isVisible = true;
      check();
    }),
  ];

  return {
    open() {
      return clock.after(SMART_PAGES.stayMs, () => {
        if (isDisposed) return;
        isWanted = true;
        tried.clear();
        check();
      });
    },
    dispose() {
      isDisposed = true;
      for (const stop of stops) stop();
      quiet?.();
      isWanted = false;
      step = null;
      indexes.leave('section');
    },
  };
}
