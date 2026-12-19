// The SessionService (CORE-11a; 03 §3.4.4, §4.1, §4.9, §6.3; ACC-02, ACC-04, NOTIF-01; OD-08), and
// the session steps the AccountService reuses.
//
// - One active account, whose data session is open (CORE-07c). A switch stops playback and waits
//   for the release (US-07 AC2), closes the old session, then opens the new one with the secrets
//   read from the SecretStore. `active` changes once the new session is open, so CORE-10's
//   CatalogueService moves to it in one step; if it can't open, no account is active.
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
import type {
  Clock,
  Db,
  Logger,
  PlaybackController,
  PlaybackState,
  SecretStore,
  SourceCapabilities,
  Unsubscribe,
} from '../../ports/index.ts';
import type { InstallCanary } from '../library/index.ts';
import { createAccountState, type AccountState } from './account-state.ts';
import { cleanStatus, createAccountRecords, type AccountRecords } from './records.ts';
import { failAs, holdsSecrets } from './rules.ts';
import { ACCOUNT_SOURCES } from './sources.ts';
import { createStatusPacer, type StatusPacer } from './status-pacer.ts';
import type { AccountSource, ActiveSession, SessionService, StatusReason } from './types.ts';

/** The active account is checked at least this often (US-09 AC5; 03 §3.4.4). */
export const STATUS_REFRESH_MS = 30 * 60_000;

export interface AccountServicesDeps {
  /** CORE-07c's DataClient. */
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
  /** `activate` inside the queue. */
  activateNow(id: AccountId, op: OperationId): Promise<void>;
  /**
   * The active account's session closed and opened again with `secrets` (a replace in place,
   * 03 §4.2). If it can't open, no account is active; rejects with an AppFailure for `op`.
   */
  reopen(account: Account, secrets: SourceSecrets, op: OperationId): Promise<void>;
  /** No account is active any more; its session is closed. */
  leave(): Promise<void>;
  /**
   * Clears the account's catalogue cache (`scope` 'all': every account's). The data runtime
   * clears only through an open session (CORE-07c), so an account that isn't active gets a short
   * one, opened with `secrets` and closed again; without secrets the entries are left to the cache
   * budget (US-55 AC5). Best effort: a failure is logged, never thrown.
   */
  clearCache(account: Account, scope: 'account' | 'all', secrets?: SourceSecrets): Promise<void>;
  /**
   * The same clear, for an action the household asked for ("Clear catalogue cache", US-53): false
   * when the account isn't active and has no secrets to open a short session with (nothing done);
   * rejects with the failure's AppFailure, op `clear-cache`.
   */
  clearCacheNow(
    account: Account,
    scope: 'account' | 'all',
    secrets?: SourceSecrets,
  ): Promise<boolean>;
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

  async function open(
    account: Account,
    secrets: SourceSecrets,
    op: OperationId,
  ): Promise<SourceCapabilities> {
    try {
      return await data.openSession({
        accountId: account.id,
        libraryKey: account.libraryKey,
        sourceType: account.sourceType,
        config: account.config,
        secrets,
      });
    } catch (caught) {
      throw failAs(caught, op);
    }
  }

  async function leave(): Promise<void> {
    const id = state.activeId();
    if (id === null) return;
    sessionOpen = false;
    state.setActive(null);
    due = false;
    statusTimer?.();
    statusTimer = undefined;
    state.publish();
    await data.closeSession(id).catch(noop);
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

  /** The account's session is open: it becomes active and its status is checked behind. */
  async function becomeActive(id: AccountId, capabilities: SourceCapabilities): Promise<void> {
    state.setActive({ id, capabilities });
    sessionOpen = true;
    due = false;
    await storeActive(id);
    state.publish();
    armStatusTimer();
    refreshStatus(id, 'start').catch(noop);
  }

  async function activateNow(id: AccountId, op: OperationId): Promise<void> {
    const account = state.get(id);
    if (account === undefined) throw fail('UNKNOWN', op);
    if (state.activeId() === id) return;
    // Read first: an account whose secrets are gone stops nothing.
    const secrets = await readSecrets(id, op);
    // US-07 AC2: the stream is released before anything else changes.
    await playback.stop('account-switch');
    const previous = state.activeId();
    if (previous !== null) {
      sessionOpen = false;
      await data.closeSession(previous).catch(noop);
    }
    let capabilities: SourceCapabilities;
    try {
      capabilities = await open(account, secrets, op);
    } catch (failure) {
      await leave();
      log.warn('session: the account did not open', { op });
      throw failure;
    }
    await becomeActive(id, capabilities);
    log.info('session: account switched');
  }

  async function reopen(account: Account, secrets: SourceSecrets, op: OperationId): Promise<void> {
    sessionOpen = false;
    await data.closeSession(account.id).catch(noop);
    let capabilities: SourceCapabilities;
    try {
      capabilities = await open(account, secrets, op);
    } catch (failure) {
      await leave();
      throw failure;
    }
    state.setActive({ id: account.id, capabilities });
    sessionOpen = true;
    armStatusTimer();
  }

  async function clearCacheNow(
    account: Account,
    scope: 'account' | 'all',
    secrets?: SourceSecrets,
  ): Promise<boolean> {
    try {
      if (state.activeId() === account.id && sessionOpen) {
        await data.catalogue(account.id).clear(scope);
        return true;
      }
      if (!holdsSecrets(secrets)) return false;
      await open(account, secrets, 'clear-cache');
      try {
        await data.catalogue(account.id).clear(scope);
      } finally {
        await data.closeSession(account.id).catch(noop);
      }
      return true;
    } catch (caught) {
      throw failAs(caught, 'clear-cache');
    }
  }

  async function clearCache(
    account: Account,
    scope: 'account' | 'all',
    secrets?: SourceSecrets,
  ): Promise<void> {
    try {
      if (!(await clearCacheNow(account, scope, secrets))) {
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
    for (const account of list) {
      const secrets = await deps.secrets.get(account.id).catch(() => undefined);
      state.noteSaved(account.id, secrets);
    }
    state.publish();
    const chosen = list.find((account) => account.isActive) ?? list[0];
    if (chosen === undefined) return null;
    const capabilities = await open(chosen, await readSecrets(chosen.id, 'start'), 'start');
    await becomeActive(chosen.id, capabilities);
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
      state.dispose();
    },
  };

  return {
    session,
    state,
    pacer,
    records,
    sources,
    activateNow,
    reopen,
    leave,
    clearCache,
    clearCacheNow,
  };
}
