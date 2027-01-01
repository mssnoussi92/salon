// The SessionService (CORE-11a; 03 §3.4.4, §4.1, §4.9, §6.3; ACC-02, ACC-04, NOTIF-01; OD-08), and
// the session steps the AccountService reuses.
//
// - One active account, whose data session is open (CORE-07c). Sessions are the pool's
//   (CORE-19a, ADR-0020 §1.1): the active account is an `active` hold. A switch stops playback and
//   waits for the release (US-07 AC2), lets the old hold go (its session closes at once unless
//   another hold keeps it), then holds the new account, opened with the secrets the pool reads
//   from the SecretStore (an account open already for a lookup isn't opened again). `active`
//   changes once the new hold has opened, so CORE-10's CatalogueService moves to it in one step;
//   if it can't open, no account is active.
// - The account check is paced by the StatusPacer (30 s, the classifier's bypass). The active
//   account's check goes through its open session (`checkAccount`); any other account's through
//   `checkDraft` with its stored secrets, so no second session is opened to check it.
// - `timer`: the active account is checked at least every 30 min (US-09 AC5), counted from the last
//   check sent. While a stream plays (`starting`, `playing`, `recovering`, `releasing`) the timer
//   sends nothing (OD-08, G0-14): the check is due and runs once playback stops. After a refused
//   login the timer stops: providers block repeated failed logins (US-55 AC4); a `user`,
//   `start` or `play-refused` check, or a replace, starts it again.
// - Each answered check is written to the account record (best effort: a failed write is logged
//   and the status kept in memory), and its server time anchors the countdown (US-09 AC3).
// - Logs carry codes and ops only: never a nickname, a host or a credential.
import { fail } from '../../domain/index.ts';
import type {
  Account,
  AccountId,
  AccountStatus,
  OperationId,
  SourceSecrets,
} from '../../domain/index.ts';
import type { DataClient } from '../../data/index.ts';
import {
  writable,
  type Clock,
  type Db,
  type Logger,
  type PlaybackController,
  type PlaybackState,
  type ReadableStore,
  type SecretStore,
  type Unsubscribe,
} from '../../ports/index.ts';
import type { InstallCanary } from '../library/index.ts';
import { createSourceSessionPool } from '../sources/pool.ts';
import type { SessionHold, SourceSessionPool } from '../sources/types.ts';
import { createAccountState, type AccountState } from './account-state.ts';
import { cleanStatus, createAccountRecords, type AccountRecords } from './records.ts';
import { failAs, holdsSecrets } from './rules.ts';
import { ACCOUNT_SOURCES } from './sources.ts';
import { createStatusPacer, type StatusPacer } from './status-pacer.ts';
import type { AccountSource, ActiveSession, SessionService, StatusReason } from './types.ts';

/** The active account is checked at least this often (US-09 AC5; 03 §3.4.4). */
export const STATUS_REFRESH_MS = 30 * 60_000;

export interface AccountServicesDeps {
  /** CORE-07c's DataClient; `openSession` and `closeSession` are the pool's alone (CORE-19a). */
  readonly data: Pick<
    DataClient,
    'openSession' | 'closeSession' | 'checkDraft' | 'checkAccount' | 'catalogue'
  >;
  /** `salon-library` (CORE-08's `openLibraryDb`): its `accounts` store. */
  readonly db: Db;
  /** CORE-08's web SecretStore (`createLibrarySecretStore`), or a later Keystore one. */
  readonly secrets: SecretStore;
  /** The PlaybackController: stopped before a switch (US-07 AC2); its state pauses the timer. */
  readonly playback: Pick<PlaybackController, 'state' | 'stop'>;
  readonly clock: Clock;
  readonly log: Logger;
  /** 16 bytes from `crypto.getRandomValues` (no secure context needed): new AccountIds. */
  readonly randomBytes: () => ArrayLike<number>;
  /** CORE-08's eviction canary: told whether any account is left after a save or a removal. */
  readonly canary?: Pick<InstallCanary, 'noteAccounts'>;
  /** The main logger's `setSecrets` (CORE-03): every saved and every typed credential. */
  readonly setSecrets?: (values: readonly string[]) => void;
  /** The source types accounts can have. Default: Xtream. */
  readonly sources?: readonly AccountSource[];
}

/** What the AccountService reuses of the session (internal to the module). */
export interface SessionCore {
  readonly session: SessionService;
  readonly state: AccountState;
  readonly pacer: StatusPacer;
  readonly records: AccountRecords;
  readonly sources: readonly AccountSource[];
  /** The saved accounts' data sessions (CORE-19a). */
  readonly pool: SourceSessionPool;
  /**
   * The account whose `active` hold is open (`PlayHoldsDeps.activeId`, ADR-0020 §1.1): null with
   * no account in use, and while a switch or a replace runs.
   */
  readonly activeId: ReadableStore<AccountId | null>;
  /** `activate` inside the queue. */
  activateNow(id: AccountId, op: OperationId): Promise<void>;
  /**
   * The active account's session closed and opened again (a replace in place, 03 §4.2) with the
   * secrets stored by then: the caller writes the new ones first, then the pool drops the account,
   * then it is held again (ADR-0020 §1.1). If it can't open, no account is active; rejects with
   * an AppFailure for `op`.
   */
  reopen(account: Account, op: OperationId): Promise<void>;
  /** No account is active any more: its hold goes, and its session closes unless held. */
  leave(): void;
  /**
   * Clears the account's catalogue cache (`scope` 'all': every account's). The data runtime clears
   * only through an open session (CORE-07c): a `maintenance` hold shares one open already (the
   * active one, a lookup) or opens a short one with the stored secrets; without secrets the
   * entries are left to the cache budget (US-55 AC5). Best effort: a failure is logged, never
   * thrown.
   */
  clearCache(account: Account, scope: 'account' | 'all'): Promise<void>;
  /**
   * The same clear, for an action the household asked for ("Clear catalogue cache", US-53): false
   * when the account has no stored secrets to open a session with (nothing done); rejects with the
   * failure's AppFailure, op `clear-cache`.
   */
  clearCacheNow(account: Account, scope: 'account' | 'all'): Promise<boolean>;
}

const STREAMING: ReadonlySet<PlaybackState['s']> = new Set<PlaybackState['s']>([
  'starting',
  'playing',
  'recovering',
  'releasing',
]);

const noop = (): void => undefined;

export function createSessionCore(deps: AccountServicesDeps): SessionCore {
  const { data, clock, log, playback } = deps;
  const sources = deps.sources ?? ACCOUNT_SOURCES;
  const records = createAccountRecords(deps.db, sources);
  let statusTimer: Unsubscribe | undefined;
  /**
   * The active account's data session is open. False while a switch or a replace closes and opens
   * it: a check then goes through `checkDraft`, never to a closed session.
   */
  let sessionOpen = false;
  /** The active account's hold; null with none, and while a switch or a replace runs. */
  let activeHold: SessionHold | null = null;
  const activeId = writable<AccountId | null>(null);
  /** A `timer` check skipped while a stream played: it runs once playback stops. */
  let due = false;
  let started = false;
  let disposed = false;

  const pacer = createStatusPacer({
    clock,
    send: sendCheck,
    onAnswer: answered,
    onChange: () => state.publish(),
  });
  const state = createAccountState({
    clock,
    pacer,
    ...(deps.setSecrets === undefined ? {} : { setSecrets: deps.setSecrets }),
  });

  const pool = createSourceSessionPool({
    data,
    secrets: deps.secrets,
    account: (id) => state.get(id),
    clock,
    log,
  });

  const streaming = (): boolean => STREAMING.has(playback.state.get().s);

  async function readSecrets(id: AccountId, op: OperationId): Promise<SourceSecrets> {
    let secrets: SourceSecrets | undefined;
    try {
      secrets = await deps.secrets.get(id);
    } catch (caught) {
      throw failAs(caught, op);
    }
    if (!holdsSecrets(secrets)) throw fail('STORAGE_LOST', op);
    return secrets;
  }

  async function sendCheck(id: AccountId, signal: AbortSignal): Promise<AccountStatus> {
    const account = state.get(id);
    if (account === undefined) throw fail('UNKNOWN', 'check-account');
    const answer =
      state.activeId() === id && sessionOpen
        ? await data.checkAccount(id, signal)
        : await data.checkDraft(
            account.sourceType,
            account.config,
            await readSecrets(id, 'check-account'),
            signal,
          );
    const status = cleanStatus(answer);
    if (status === null) throw fail('UNKNOWN', 'check-account');
    return status;
  }

  /** Stores an answered check with the account (03 §5.2) and shows it. */
  function answered(id: AccountId, status: AccountStatus): void {
    const account = state.get(id);
    if (account === undefined) return;
    const next: Account = { ...account, status, updatedAt: clock.now() };
    state.keep(next);
    records.put(next).catch((caught: unknown) => {
      log.warn('accounts: status not stored', { code: failAs(caught, 'save-library').error.code });
    });
  }

  function armStatusTimer(): void {
    statusTimer?.();
    statusTimer = undefined;
    const id = state.activeId();
    if (id === null || disposed) return;
    // A refused login isn't sent again by a timer (US-55 AC4).
    if (pacer.error(id)?.code === 'AUTH_REFUSED') return;
    const sentAt = pacer.sentAt(id);
    const wait =
      sentAt === undefined
        ? STATUS_REFRESH_MS
        : Math.max(0, sentAt + STATUS_REFRESH_MS - clock.monotonic());
    statusTimer = clock.after(wait, () => {
      statusTimer = undefined;
      refreshStatus(id, 'timer').catch(noop);
    });
  }

  const stopWatching = playback.state.subscribe(() => {
    if (!due || streaming()) return;
    due = false;
    const id = state.activeId();
    if (id !== null) refreshStatus(id, 'timer').catch(noop);
  });

  function refreshStatus(id: AccountId, why: StatusReason): Promise<AccountStatus> {
    const account = state.get(id);
    if (account === undefined || disposed) return Promise.reject(fail('UNKNOWN', 'check-account'));
    if (why === 'timer' && streaming()) {
      // OD-08 (G0-14): no background check while a stream plays; it runs when playback stops.
      if (id === state.activeId()) due = true;
      return Promise.resolve(account.status);
    }
    const result = pacer.refresh(id, why);
    if (id === state.activeId()) {
      const rearm = (): void => {
        if (id === state.activeId()) armStatusTimer();
      };
      result.then(rearm, rearm);
    }
    return result;
  }

  /** The hold opened: the account is the active one, its session open. */
  function takeActive(held: SessionHold): void {
    activeHold = held;
    state.setActive({ id: held.accountId, capabilities: held.capabilities });
    sessionOpen = true;
    activeId.set(held.accountId);
  }

  /** The active hold goes: its session closes at once unless another hold keeps it. */
  function letActiveGo(): void {
    sessionOpen = false;
    activeId.set(null);
    const held = activeHold;
    activeHold = null;
    held?.release();
  }

  function leave(): void {
    letActiveGo();
    if (state.activeId() === null) return;
    state.setActive(null);
    due = false;
    statusTimer?.();
    statusTimer = undefined;
    state.publish();
  }

  /** Marks `id` active in the records (best effort: the next start picks it again otherwise). */
  async function storeActive(id: AccountId): Promise<void> {
    const now = clock.now();
    const changed = state
      .list()
      .filter((account) => account.isActive !== (account.id === id))
      .map((account) => ({ ...account, isActive: account.id === id, updatedAt: now }));
    if (changed.length === 0) return;
    for (const account of changed) state.keep(account);
    try {
      await records.put(...changed);
    } catch (caught) {
      log.warn('accounts: active account not stored', {
        code: failAs(caught, 'save-library').error.code,
      });
    }
  }

  /**
   * The account's hold is open: it becomes active and its status is checked behind. `stays`: the next
   * start opens it too.
   */
  async function becomeActive(held: SessionHold, stays = true): Promise<void> {
    const id = held.accountId;
    takeActive(held);
    due = false;
    if (stays) await storeActive(id);
    state.publish();
    armStatusTimer();
    refreshStatus(id, 'start').catch(noop);
  }

  async function activateNow(id: AccountId, op: OperationId): Promise<void> {
    const account = state.get(id);
    if (account === undefined) throw fail('UNKNOWN', op);
    if (state.activeId() === id) return;
    // Read first: an account whose secrets are gone stops nothing (the pool reads them again).
    await readSecrets(id, op);
    // US-07 AC2: the stream is released before anything else changes.
    await playback.stop('account-switch');
    letActiveGo();
    let held: SessionHold;
    try {
      held = await pool.hold(id, 'active', op);
    } catch (failure) {
      leave();
      log.warn('session: the account did not open', { op });
      throw failure;
    }
    await becomeActive(held);
    log.info('session: account switched');
  }

  async function reopen(account: Account, op: OperationId): Promise<void> {
    // Dropped rather than let go: a lookup or play hold on the old credentials ends with it.
    activeHold = null;
    letActiveGo();
    await pool.drop(account.id);
    let held: SessionHold;
    try {
      held = await pool.hold(account.id, 'active', op);
    } catch (failure) {
      leave();
      throw failure;
    }
    takeActive(held);
    armStatusTimer();
  }

  async function clearCacheNow(account: Account, scope: 'account' | 'all'): Promise<boolean> {
    let held: SessionHold;
    try {
      held = await pool.hold(account.id, 'maintenance', 'clear-cache');
    } catch (caught) {
      const failure = failAs(caught, 'clear-cache');
      if (failure.error.code === 'STORAGE_LOST') return false;
      throw failure;
    }
    try {
      await data.catalogue(account.id).clear(scope);
      return true;
    } catch (caught) {
      throw failAs(caught, 'clear-cache');
    } finally {
      held.release();
    }
  }

  async function clearCache(account: Account, scope: 'account' | 'all'): Promise<void> {
    try {
      if (!(await clearCacheNow(account, scope))) {
        log.warn('accounts: cache left to its budget', { scope });
      }
    } catch (caught) {
      log.warn('accounts: cache not cleared', { code: failAs(caught, 'clear-cache').error.code });
    }
  }

  async function start(): Promise<ActiveSession | null> {
    if (started) return state.active.get();
    started = true;
    let list: Account[];
    try {
      const read = await records.list();
      list = read.accounts;
      if (read.skipped > 0) log.warn('accounts: records skipped', { count: read.skipped });
    } catch (caught) {
      throw failAs(caught, 'start');
    }
    for (const account of list) state.keep(account);
    // The logger masks every saved credential from the first line on (CORE-03).
    const lost = new Set<AccountId>();
    for (const account of list) {
      const secrets = await deps.secrets.get(account.id).catch(() => undefined);
      state.noteSaved(account.id, secrets);
      if (!holdsSecrets(secrets)) lost.add(account.id);
    }
    state.publish();
    // The check of one without its login fails before anything is sent: its row says so from now on.
    for (const id of lost) refreshStatus(id, 'start').catch(noop);
    const wanted = list.find((account) => account.isActive) ?? list[0];
    if (wanted === undefined) return null;
    // One lost login doesn't close the others (AND-03b): the next account that has its own opens, for
    // this time. The one wanted stays so, for when its login is back or typed again.
    const chosen = lost.has(wanted.id) ? list.find(({ id }) => !lost.has(id)) : wanted;
    const held = await pool.hold((chosen ?? wanted).id, 'active', 'start');
    await becomeActive(held, held.accountId === wanted.id);
    log.info('session: account opened');
    return state.active.get();
  }

  const session: SessionService = {
    accounts: state.accounts,
    active: state.active,
    start: () => state.serial(start),
    activate: (id) => state.serial(() => activateNow(id, 'switch-account')),
    refreshStatus,
    dispose() {
      disposed = true;
      statusTimer?.();
      statusTimer = undefined;
      stopWatching();
      pacer.dispose();
      pool.dispose();
      state.dispose();
    },
  };

  return {
    session,
    state,
    pacer,
    records,
    sources,
    pool,
    activeId,
    activateNow,
    reopen,
    leave,
    clearCache,
    clearCacheNow,
  };
}
