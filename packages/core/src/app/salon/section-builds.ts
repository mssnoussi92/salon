// Who starts the preparation of an index for Salon's films and series: opening Movies or Series (US-72
// PR 6c; OD-30 item 2; ADR-0024 §6). It says which accounts, and when; the asking, the following and the
// stopping are the search's (../search/account-indexes.ts), by OD-27's rules as they are: nothing beside
// something that plays here, and what runs is stopped when something starts. Main thread.
//
// - **Nothing on the screen waits for it:** the section opens as if it weren't there, and an index that is
//   ready is found at the next opening of an entry or of the rail.
// - The section has to stay for 2 s. Passed over or left before, nothing is asked.
// - **Once a day at most for each provider's server.** A server whose account has an index of less than
//   24 h, whoever made it, has had its day. So has one for which this device started a build or was
//   refused one, also when a film stopped it: a visit doesn't take up again what another one began.
// - The other devices: before it asks for a build, it asks how the known indexes are. One that another
//   device has built since counts, and a server whose build runs is left alone. The companion runs one
//   build at a time, and gives two devices with one login the same one.
// - **One account of a server:** one without an index first, then the oldest index, and the account in use
//   when they are equal. Accounts known to have the same lists count as one, by their newest index.
// - What this device has asked for is known in memory only: a new start forgets it, but not the date of
//   an index.
// - Logs carry counts: no account, no server (rule 12).
import { toAppError, type Account, type AccountId, type SourceKey } from '../../domain/index.ts';
import type {
  Clock,
  CompanionClient,
  Logger,
  PlaybackState,
  ReadableStore,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { isPlaying } from '../search/builds.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import type { AccountIndexes } from '../search/types.ts';
import { askedAccounts } from '../smart/household.ts';
import { SMART_PAGES } from '../smart/limits.ts';
import type { AccountsView } from '../sources/types.ts';

/** The owner's answer (OD-30 item 2). False: the indexes that Search made are used, and no visit asks. */
const SECTIONS_MAY_PREPARE = true;

export interface SectionBuildsDeps {
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly account: (id: AccountId) => Account | undefined;
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  readonly indexes: Pick<AccountIndexes, 'refOf' | 'plan' | 'follow' | 'leave' | 'look'>;
  readonly capabilities: CompanionClient['capabilities'];
  readonly playback: ReadableStore<PlaybackState>;
  /** Known to have the same lists (`IndexEntries.haveSameLists`), of films or of series. */
  readonly haveSameLists: (a: AccountId, b: AccountId) => boolean;
  readonly clock: Clock;
  readonly log: Logger;
}

export interface SectionBuilds {
  /**
   * Movies or Series is on screen with Salon's categories. Gives what to call when it is left: nothing
   * more is asked then, and a build that runs goes on.
   */
  open(): () => void;
}

export function createSectionBuilds(deps: SectionBuildsDeps): SectionBuilds {
  const { account, indexes, playback, clock, log } = deps;
  const asked = askedAccounts(deps);
  /** When this device started a build on the server, or was refused one (`Clock.monotonic`). */
  const begun = new Map<SourceKey, number>();
  const day = SEARCH_LIMITS.indexMaxAgeMs;
  let current: object | null = null;

  const mayAsk = (): boolean =>
    deps.capabilities.get()?.features.salonTitles === true && !isPlaying(playback.get());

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

  const isBegunToday = (server: SourceKey): boolean => {
    const at = begun.get(server);
    return at !== undefined && clock.monotonic() - at < day;
  };
  const isDue = (server: SourceKey): boolean =>
    !isBegunToday(server) && !accountsOn(server).some((id) => isFresh(builtAt(id)));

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

  async function prepare(visit: object): Promise<void> {
    const due = [...servers()].filter(([server]) => isDue(server));
    if (due.length === 0) return;
    const building = await indexes.look(due.flatMap(([server]) => accountsOn(server)));
    // A smart category or Search that is open asks by its own rule, and isn't put out of its place.
    if (current !== visit || !mayAsk() || indexes.plan.get().length > 0) return;
    const isBusy = (server: SourceKey): boolean =>
      accountsOn(server).some((id) => building.has(id));
    const now = due.filter(([server]) => isDue(server) && !isBusy(server));
    const ids = now.flatMap(([, those]) => chosen(those) ?? []);
    if (ids.length === 0) return;
    log.info('Salon’s titles: indexes are asked for', { accounts: ids.length });
    indexes.follow(ids, { by: 'section' });
  }

  return {
    open() {
      const visit = {};
      current = visit;
      let isFollowing = false;
      const leave = (): void => {
        if (isFollowing) indexes.leave('section');
        isFollowing = false;
      };
      const stops = [
        clock.after(SMART_PAGES.stayMs, () => {
          if (!SECTIONS_MAY_PREPARE || !mayAsk()) return;
          isFollowing = true;
          prepare(visit).catch((caught: unknown) => {
            // The companion is away: the lists are there, and the next visit asks.
            log.info('Salon’s titles: no index is asked for', {
              code: toAppError(caught, 'search').code,
            });
          });
        }),
        indexes.plan.subscribe(() => {
          if (!isFollowing) return;
          for (const { accountId, phase } of indexes.plan.get()) {
            const server = account(accountId)?.sourceKey;
            const isBegun =
              phase.at === 'running' ||
              (phase.at === 'gave-up' && phase.error !== 'COMPANION_UNAVAILABLE');
            if (server !== undefined && isBegun && !isBegunToday(server)) {
              begun.set(server, clock.monotonic());
            }
          }
        }),
        // What runs is stopped by the search's service. This visit asks for nothing more.
        playback.subscribe((state) => {
          if (isPlaying(state)) leave();
        }),
      ];
      return () => {
        if (current !== visit) return;
        current = null;
        for (const stop of stops) stop();
        leave();
      };
    },
  };
}
