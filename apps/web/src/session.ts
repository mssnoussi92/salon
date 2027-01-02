// The account form's sessions (WSK-01, WSK-02; the form is US-02's, its check card US-04's): the
// `AccountSession` the root hands onboarding's account form, over CORE-04a's clean-up and smart
// paste. The check comes first and saves nothing; the card's Save account saves (US-04 AC1), Save
// anyway saves it unchecked after a check that got no answer (AC4). The draft's credentials wait
// in the check's closure until then, never in a store.
// - `createSavedSession` (WSK-02): CORE-11a's AccountService and SessionService. The check is
//   `validate`; the save writes the account, its secrets apart in CORE-08's SecretStore, and makes
//   it active; the next start opens it again (accounts.ts). A save adds the account to the ones
//   already saved (OD-11: every login stays saved), except after the browser deleted Salon's data
//   (`storage-lost`), whose leftover records can't open and are cleared first.
// - `createPageSession` (WSK-01's): the account for the page's life only, when the browser keeps
//   no data for Salon (03 §6.4: IndexedDB unavailable). The credentials go to the data worker's
//   session and nowhere else; a reload asks again.
// Either way every credential typed or pasted goes to the logger's redactor (CORE-03), and never to
// a route, a log line or a library record (03 §3.1 rule 6). Each also gives the header its account
// (UI-07), the active one as the account chip shows it, and the Accounts manager (US-06) and the
// account switcher (US-07) their saved accounts: every one over CORE-11a, or the page's one.
// Replace in place (US-08): the replace form's saved account (`target`: its nickname and the
// record's server, to fill in) and the check made for it, whose Replace is CORE-11a's
// `AccountService.replace` (its id, nickname, place and active state kept; the same server keeps
// the library; another one moves it, "Replace anyway"). The add form's check names a saved account
// with the same server and user (the user name read from the SecretStore and compared here, never
// shown or logged), so the card offers its Replace instead of saving it twice (US-06's review).
// Masking (US-10): every nickname is CORE-11a's view of it, the account's own host partly hidden
// and its own credentials masked (core's `maskNickname`, which the page session applies too);
// `hosts()` names the hosts this page has known, which Diagnostics masks. Remove all accounts
// (US-10; the manager's, and US-53's Data and privacy) is CORE-11a's `removeAll`. An account's
// Status (US-50) gets its user name from here, read from the SecretStore and masked (`US•••`):
// the whole name never reaches a screen.
import {
  LIBRARY_STORES,
  type AccountView,
  type ActiveSession,
  type AppLogger,
} from '@salon/core/app';
import { parseAccountId, toAppError, type AccountId } from '@salon/core/domain';
import {
  derived,
  writable,
  type Db,
  type ReadableStore,
  type WritableStore,
} from '@salon/core/ports';
import { parseXtreamConfig } from '@salon/core/sources/xtream';
import type {
  AccountChange,
  AccountRemoval,
  HeaderAccountView,
  ManagedAccount,
  ReplaceTarget,
  SavedAccounts,
  WelcomeProblem,
} from '@salon/ui';
import { maskUser } from '@salon/ui';
import type { SettingRecord } from './device-settings.ts';
import {
  cleanServerOver,
  hostOf,
  type Redactor,
  type SavedSessionDeps,
  type WebSession,
} from './session-base.ts';

export { nicknameOf, type Redactor, type WebSession } from './session-base.ts';

export function createRedactor(log: Pick<AppLogger, 'setSecrets'>): Redactor {
  let saved: readonly string[] = [];
  const typed = new Set<string>();
  const push = (): void => log.setSecrets([...new Set([...saved, ...typed])]);
  return {
    accounts(values) {
      saved = values;
      push();
    },
    typed(...values) {
      const before = typed.size;
      for (const value of values) if (value !== '') typed.add(value);
      if (typed.size !== before) push();
    },
  };
}

function headerViewOf(
  active: ReadableStore<ActiveSession | null>,
): ReadableStore<HeaderAccountView | null> {
  return derived([active], ([session]): HeaderAccountView | null => {
    if (session === null) return null;
    const { nickname, maskedHost, status, countdown, checking } = session;
    return { nickname, maskedHost, status, countdown, checking };
  });
}

/**
 * A row of the Accounts manager (US-06 AC1): CORE-11a's view, no secret, no whole host; its
 * nickname as CORE-11a shows it, with its own host and credentials masked (US-10).
 */
function managedOf(view: AccountView): ManagedAccount {
  return {
    id: view.id,
    nickname: view.nickname,
    maskedHost: view.maskedHost,
    status: view.status,
    countdown: view.countdown,
    isActive: view.isActive,
    checking: view.checking,
    checkError: view.checkError,
  };
}

const noop = (): void => undefined;

/**
 * The `Setting` record (03 §5.2) of the account in use before the one in use now, where the
 * account switcher's focus starts (US-07; 05 §5.4). Its value is the AccountId alone.
 */
const PREVIOUS_ACCOUNT_SETTING = 'accounts.previous';

/**
 * The account in use before (US-07): the last one that was in use other than the one in use now,
 * followed from CORE-11a's active session and kept on the device, so a TV that reloads still
 * starts the switcher on it. The stored one is read once; a switch made meanwhile wins. A deleted
 * account stops being it. Nothing but the AccountId is kept; a store that refuses keeps it for the
 * page's life.
 */
function previousAccountOf(
  session: SavedSessionDeps['session'],
  settings: SavedSessionDeps['settings'],
  now: () => number,
): { readonly store: WritableStore<AccountId | null>; forget(id: AccountId): void } {
  const store = writable<AccountId | null>(null);
  let switched = false;
  const keep = (id: AccountId | null): void => {
    store.set(id);
    const record: SettingRecord = { key: PREVIOUS_ACCOUNT_SETTING, value: id, updatedAt: now() };
    settings?.put<SettingRecord>(LIBRARY_STORES.settings, record).catch(noop);
  };
  settings?.get<SettingRecord>(LIBRARY_STORES.settings, PREVIOUS_ACCOUNT_SETTING).then((record) => {
    const id = typeof record?.value === 'string' ? parseAccountId(record.value) : null;
    if (!switched && id !== null) store.set(id);
  }, noop);
  let last = session.active.get()?.id ?? null;
  session.active.subscribe((active) => {
    // CORE-11a may leave none in use for a moment (a switch that failed): the last one counts.
    const id = active?.id ?? null;
    if (id === null || id === last) return;
    if (last !== null) {
      switched = true;
      keep(last);
    } else if (store.get() === id) {
      // In place of a deleted one: the one before is in use now, so none is.
      keep(null);
    }
    last = id;
  });
  return {
    store,
    forget(id) {
      // Deleted: not the one before, nor the one the next switch would make it.
      if (last === id) last = null;
      if (store.get() === id) keep(null);
    },
  };
}

/** An object's own fields, for a stored record read back. */
const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * The provider hosts of the accounts this page has known (US-10): the one in use (its library
 * key) and every saved one (its record's SourceKey, read again when its masked host changes: a
 * replace onto another server), kept for the page's life, a deleted account's too: lines it left
 * may still be in the logs Diagnostics shows. In memory only.
 */
function knownHostsOf(
  session: SavedSessionDeps['session'],
  db: Pick<Db, 'get'> | undefined,
): () => readonly string[] {
  const hosts = new Set<string>();
  const add = (key: unknown): void => {
    const host = hostOf(key);
    if (host !== undefined) hosts.add(host);
  };
  const read = new Set<string>();
  const readAll = (views: readonly AccountView[]): void => {
    for (const view of views) {
      const seen = `${view.id} ${view.maskedHost}`;
      if (db === undefined || read.has(seen)) continue;
      read.add(seen);
      db.get<unknown>(LIBRARY_STORES.accounts, view.id).then(
        (record) => add(fieldsOf(record)['sourceKey']),
        noop,
      );
    }
  };
  add(session.active.get()?.libraryKey);
  readAll(session.accounts.get());
  session.active.subscribe((active) => add(active?.libraryKey));
  session.accounts.subscribe(readAll);
  return () => [...hosts];
}

/**
 * The Accounts manager's saved accounts over CORE-11a (US-06): the list in the user's order, the
 * paced check, the switch (playback stops first; when the account doesn't open, the one in use
 * before opens again), rename, and delete (the one in use: the first account left opens in its
 * place); and the account in use before, for the switcher (US-07); the user name a Status shows,
 * masked (US-50). Failures are logged with their code only.
 */
function savedAccountsOf(
  session: SavedSessionDeps['session'],
  accounts: SavedSessionDeps['accounts'],
  log: SavedSessionDeps['log'],
  previous: ReturnType<typeof previousAccountOf>,
  cleared: () => void,
  maskedUser: SavedAccounts['maskedUser'],
): SavedAccounts {
  const failed = (
    caught: unknown,
    op: 'switch-account' | 'rename-account' | 'remove-account' | 'remove-all-accounts',
  ) => {
    const error = toAppError(caught, op);
    log.warn('session: an account action failed', { code: error.code, op: error.op });
    return error;
  };
  const switchTo = async (id: AccountView['id']): Promise<AccountChange> => {
    try {
      await session.activate(id);
      return { kind: 'done' };
    } catch (caught) {
      return { kind: 'failed', error: failed(caught, 'switch-account') };
    }
  };
  return {
    list: derived([session.accounts], ([views]) => views.map(managedOf)),
    previous: previous.store,
    keeping: 'device',
    refresh: (id) => session.refreshStatus(id, 'user').then(noop, noop),
    maskedUser,
    async activate(id) {
      const before = session.active.get()?.id;
      const result = await switchTo(id);
      // CORE-11a leaves no account in use when the new one doesn't open: the one before comes back.
      if (result.kind === 'failed' && before !== undefined && before !== id) {
        await session.activate(before).catch(noop);
      }
      return result;
    },
    async rename(id, nickname) {
      try {
        await accounts.rename(id, nickname);
        return { kind: 'done' };
      } catch (caught) {
        return { kind: 'failed', error: failed(caught, 'rename-account') };
      }
    },
    async remove(id): Promise<AccountRemoval> {
      const wasActive = session.active.get()?.id === id;
      try {
        await accounts.remove(id);
      } catch (caught) {
        return { kind: 'failed', error: failed(caught, 'remove-account') };
      }
      previous.forget(id);
      const left = session.accounts.get();
      const next = wasActive ? left[0] : undefined;
      if (next === undefined) return { kind: 'removed', left: left.length };
      const opened = await switchTo(next.id);
      return opened.kind === 'done'
        ? { kind: 'removed', left: left.length }
        : { kind: 'removed', left: left.length, openFailed: opened.error };
    },
    async removeAll() {
      const ids = session.accounts.get().map((view) => view.id);
      try {
        // CORE-11a: playback stops, every account's catalogue cache is cleared, the session
        // closes, then every secret and record goes; the library stays (LIB-05).
        await accounts.removeAll();
      } catch (caught) {
        return { kind: 'failed', error: failed(caught, 'remove-all-accounts') };
      }
      for (const id of ids) previous.forget(id);
      cleared();
      return { kind: 'done' };
    },
  };
}

export function createSavedSession(deps: SavedSessionDeps): WebSession {
  const { session, accounts, clock, log } = deps;
  const problem = writable<WelcomeProblem | null>(deps.problem);

  /**
   * An account's user name partly hidden (US-50 AC2: `US•••`), from the SecretStore; null with
   * none stored or no store. Never the whole name, never logged.
   */
  const maskedUser = async (id: AccountId): Promise<string | null> => {
    const stored = await deps.details?.secrets.get(id).catch(() => undefined);
    const user = stored?.username?.trim() ?? '';
    return user === '' ? null : maskUser(user);
  };

  /** The record's credential-free server (05 §5.4: the replace form fills it in); '' unknown. */
  const serverOf = async (id: AccountId): Promise<string> => {
    const record = await deps.details?.db
      .get<unknown>(LIBRARY_STORES.accounts, id)
      .catch(() => undefined);
    const config = parseXtreamConfig(fieldsOf(record)['config']);
    return config.ok ? config.value.baseUrl : '';
  };

  return {
    active: session.active,
    // CORE-11a's ActiveSession is what the header shows: nickname, masked host, status, countdown.
    header: { active: headerViewOf(session.active) },
    saved: savedAccountsOf(
      session,
      accounts,
      log,
      previousAccountOf(session, deps.settings, () => clock.now()),
      // Nothing left of what the browser deleted either: Welcome's notice about it goes.
      () => problem.set(null),
      maskedUser,
    ),
    hosts: knownHostsOf(session, deps.details?.db),
    keeping: 'device',
    problem,
    cleanServer: cleanServerOver(deps.redactor),
    // Smart paste, whose parser is in the lazy chunk.
    pasteReader: async () =>
      (await import('./login-parts.ts')).pasteReaderOver((...values) => {
        deps.redactor.typed(...values);
      }),

    // The form asked for the chunk as it opened (`pasteReader`). One that doesn't load is a check that
    // failed, as any other rejection of it; the next one asks again.
    check: async (...asked) =>
      (await import('./login-parts.ts')).savedCheck(deps, problem)(...asked),

    async target(id): Promise<ReplaceTarget | null> {
      const view = session.accounts.get().find((each) => each.id === id);
      if (view === undefined) return null;
      const server = await serverOf(id);
      return { id, nickname: view.nickname, server };
    },
  };
}
