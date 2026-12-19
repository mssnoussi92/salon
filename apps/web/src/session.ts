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
  countdownOf,
  LIBRARY_STORES,
  maskHost,
  maskNickname,
  UNCHECKED,
  type AccountDraft,
  type AccountService,
  type AccountView,
  type ActiveSession,
  type AppLogger,
  type SessionService,
} from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import {
  accountIdFromBytes,
  appError,
  libraryKeyOf,
  parseAccountId,
  parseSourceKey,
  sourceKeyOf,
  splitSourceKey,
  toAppError,
  type AccountId,
  type AccountState,
  type AccountStatus,
  type ErrorCode,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type Clock,
  type Db,
  type ReadableStore,
  type SecretStore,
  type Unsubscribe,
  type WritableStore,
} from '@salon/core/ports';
import {
  normaliseServerUrl,
  parseXtreamConfig,
  parseXtreamPaste,
  splitXtreamAccount,
  xtreamSourceKey,
  type XtreamConfig,
  type XtreamSecrets,
} from '@salon/core/sources/xtream';
import type {
  AccountChange,
  AccountRemoval,
  AccountSession,
  AccountToSave,
  CheckResult,
  CleanServer,
  HeaderAccount,
  HeaderAccountView,
  LoginFields,
  ManagedAccount,
  ReplaceTarget,
  Replacement,
  SaveResult,
  SavedAccounts,
  SignedInAccount,
  WelcomeProblem,
} from '@salon/ui';
import { maskUser } from '@salon/ui';
import type { SettingRecord } from './device-settings.ts';

/**
 * The account form's session, the header's account (UI-07) and the Accounts manager's saved
 * accounts (US-06), over the same accounts.
 */
export interface WebSession extends AccountSession {
  readonly header: HeaderAccount;
  readonly saved: SavedAccounts;
  /**
   * The provider hosts of the accounts this page has known (US-10): Diagnostics masks each one
   * wherever it would show (05 P8). Never shown, never logged.
   */
  hosts(): readonly string[];
}

/**
 * The logger's secrets (CORE-03) from two sources, since `setSecrets` replaces its list: the
 * account services' own (every saved account's and every draft's) and what the login read itself.
 */
export interface Redactor {
  /** CORE-11a's `setSecrets`: the services' whole list, replacing the last one. */
  accounts(values: readonly string[]): void;
  /** Credentials the login read (a paste, a link in the server field): kept for the page's life. */
  typed(...values: readonly string[]): void;
}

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

/** An account the provider answered for but that can't be used (US-04 AC3). */
const REFUSED: Readonly<Partial<Record<AccountState, ErrorCode>>> = {
  expired: 'ACCOUNT_EXPIRED',
  banned: 'ACCOUNT_DISABLED',
  disabled: 'ACCOUNT_DISABLED',
};

/**
 * The check's outcome for the card (US-04): usable (`checked`), refused by the provider with its
 * status, for the date (AC3), or, when the check got no answer, the account Save anyway saves
 * unchecked (AC4: checked again at its first use).
 */
function outcome(
  checked: AccountStatus | { readonly failure: unknown },
  toSave: (status: AccountStatus) => AccountToSave,
): CheckResult {
  if ('failure' in checked) {
    return {
      kind: 'failed',
      error: toAppError(checked.failure, 'check-account'),
      unchecked: toSave(UNCHECKED),
    };
  }
  const refused = REFUSED[checked.state];
  if (refused !== undefined) {
    return { kind: 'failed', error: appError(refused, 'check-account'), status: checked };
  }
  return { kind: 'checked', status: checked, account: toSave(checked) };
}

type Found = { -readonly [K in keyof LoginFields]?: string };

/** Smart paste and the server clean-up, the same for both sessions. */
function loginTools(redactor: Redactor): Pick<AccountSession, 'parsePaste' | 'cleanServer'> {
  return {
    parsePaste(text) {
      const found = parseXtreamPaste(text);
      if (found === null) return null;
      const fields: Found = {};
      if (found.config?.baseUrl !== undefined) fields.server = found.config.baseUrl;
      if (found.secrets?.username !== undefined) fields.username = found.secrets.username;
      if (found.secrets?.password !== undefined) fields.password = found.secrets.password;
      redactor.typed(fields.username ?? '', fields.password ?? '');
      return Object.keys(fields).length === 0 ? null : fields;
    },

    cleanServer(text): CleanServer {
      const clean = normaliseServerUrl(text);
      if (!clean.ok) return clean;
      const { baseUrl, changes, https, credentials } = clean.value;
      redactor.typed(credentials.username ?? '', credentials.password ?? '');
      return {
        ok: true,
        server: baseUrl,
        // What changed, for the hint under the field (05 §4.2: "Added http:// and …").
        changes,
        https,
        ...(credentials.username === undefined ? {} : { username: credentials.username }),
        ...(credentials.password === undefined ? {} : { password: credentials.password }),
      };
    },
  };
}

/** The login form as the Xtream source's form: `{ baseUrl, username, password }`. */
const formOf = (fields: LoginFields) => ({
  baseUrl: fields.server,
  username: fields.username,
  password: fields.password,
});

const twoDigits = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));

/** The server as the check card shows it (05 §4.2, P8): `http://pro•••:8080`. */
function serverShown(server: string): string {
  const clean = normaliseServerUrl(server);
  return clean.ok ? maskHost(sourceKeyOf('xtream', clean.value.origin)) : '•••';
}

/**
 * US-04 AC1's nickname pre-fill: the server's host and today's date, the host partly hidden as in
 * every nickname (05 P8, US-10: core's `maskNickname`), "pro••• 2026-12-10": the nickname is what
 * the header's account chip shows (05 §4.4), and it showed the whole address (CHORE-UI-8). Never a
 * user name. US-04's check card lets the user change it.
 */
export function nicknameOf(server: string, now: number): string {
  const clean = normaliseServerUrl(server);
  const day = new Date(now);
  const date = `${String(day.getFullYear())}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}`;
  if (!clean.ok) return date;
  const { origin } = clean.value;
  return maskNickname(`${origin.host} ${date}`, sourceKeyOf('xtream', origin));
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

/** The host a SourceKey's (or a LibraryKey's: the same text, CORE-01) text names. */
function hostOf(key: unknown): string | undefined {
  return typeof key === 'string' ? splitSourceKey(key)?.host : undefined;
}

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

export interface SavedSessionDeps {
  readonly session: Pick<SessionService, 'active' | 'accounts' | 'activate' | 'refreshStatus'>;
  readonly accounts: Pick<
    AccountService,
    'draft' | 'validate' | 'save' | 'removeAll' | 'rename' | 'remove' | 'replace' | 'hostChange'
  >;
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Pick<AppLogger, 'warn'>;
  readonly redactor: Redactor;
  /** Why the start opened no saved account (accounts.ts); null when it did, or had none. */
  readonly problem: WelcomeProblem | null;
  /** salon-library's `settings` store: the account in use before (US-07). None: the page's life. */
  readonly settings?: Pick<Db, 'get' | 'put'>;
  /**
   * Where a saved account's details are (CORE-08), for replace in place (US-08): salon-library's
   * `accounts` store (the record's credential-free server, which the replace form fills in) and
   * the SecretStore (the user name a login repeats). None: the replace form's server starts
   * empty, and a login is never found to repeat a saved account.
   */
  readonly details?: { readonly db: Pick<Db, 'get'>; readonly secrets: Pick<SecretStore, 'get'> };
}

export function createSavedSession(deps: SavedSessionDeps): WebSession {
  const { session, accounts, clock, log } = deps;
  const problem = writable<WelcomeProblem | null>(deps.problem);

  /** The card's Save account, or Save anyway with an unchecked status (US-04 AC4). */
  const save = async (
    draft: AccountDraft,
    status: AccountStatus,
    nickname: string,
  ): Promise<SaveResult> => {
    const before = session.active.get()?.id;
    const known = new Set(session.accounts.get().map((view) => view.id));
    try {
      // The browser deleted Salon's data (03 §6.5): what is left of the accounts can't open (their
      // secrets are gone), so they go before the new one is saved. Otherwise every login stays.
      if (problem.get() === 'storage-lost' && known.size > 0) await accounts.removeAll();
      await accounts.save(draft, status, nickname);
    } catch (caught) {
      const error = toAppError(caught, 'save-account');
      log.warn('session: the account was not saved', { code: error.code, op: error.op });
      // Written but its session didn't open: it goes, so Save account again doesn't save it twice,
      // and the account in use before opens again (CORE-11a leaves none in use).
      const written = session.accounts.get().filter((view) => !known.has(view.id));
      await Promise.all(written.map((view) => accounts.remove(view.id).catch(noop)));
      if (before !== undefined && session.active.get() === null) {
        await session.activate(before).catch(noop);
      }
      return { kind: 'failed', error };
    }
    problem.set(null);
    return { kind: 'saved' };
  };

  /**
   * The card's Replace (US-08): CORE-11a writes the checked draft into the saved account (no second
   * login; playback stops first when it is in use). Another server moves the account to that
   * server's library ("Replace anyway", AC3). `open`: from the add form, the account then becomes
   * the one in use, as a save makes it; the replace form keeps whether it was (AC1).
   */
  const replaceWith = async (
    id: AccountId,
    draft: AccountDraft,
    open: boolean,
  ): Promise<SaveResult> => {
    const before = session.active.get()?.id;
    try {
      await accounts.replace(id, draft, { keepLibrary: false });
      if (open && session.active.get()?.id !== id) await session.activate(id);
    } catch (caught) {
      const error = toAppError(caught, 'replace-account');
      log.warn('session: the account was not replaced', { code: error.code, op: error.op });
      // A session that didn't open again leaves none in use: the one before comes back.
      if (before !== undefined && session.active.get() === null) {
        await session.activate(before).catch(noop);
      }
      return { kind: 'failed', error };
    }
    problem.set(null);
    return { kind: 'saved' };
  };

  /** The saved account `id` as the card's Replace; undefined once it isn't saved any more. */
  const replacementOf = (
    id: AccountId,
    draft: AccountDraft,
    open: boolean,
  ): Replacement | undefined => {
    const view = session.accounts.get().find((each) => each.id === id);
    if (view === undefined) return undefined;
    return {
      id,
      nickname: view.nickname,
      // US-08 AC3: the saved account's host, partly hidden, when the draft is on another one.
      from: accounts.hostChange(id, draft)?.from ?? null,
      replace: () => replaceWith(id, draft, open),
    };
  };

  /**
   * The saved account a login repeats (US-06's review: no second identical account): the first on
   * the same server (CORE-11a's `hostChange` says none) whose stored user name is the draft's.
   * Compared here only. After the browser deleted Salon's data, the leftovers go instead (`save`).
   */
  const sameAccount = async (draft: AccountDraft): Promise<Replacement | undefined> => {
    const user = draft.secrets.username;
    if (deps.details === undefined || user === undefined || problem.get() === 'storage-lost') {
      return undefined;
    }
    for (const view of session.accounts.get()) {
      if (accounts.hostChange(view.id, draft) !== null) continue;
      const stored = await deps.details.secrets.get(view.id).catch(() => undefined);
      if (stored?.username === user) return replacementOf(view.id, draft, true);
    }
    return undefined;
  };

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
    ...loginTools(deps.redactor),

    async check(fields, signal, replacing): Promise<CheckResult> {
      // The draft's credentials go to the redactor before anything is sent (CORE-11a).
      const draft = accounts.draft('xtream', formOf(fields));
      if (!draft.ok) return { kind: 'invalid', fields: draft.error };
      const toSave = (status: AccountStatus): AccountToSave => ({
        host: serverShown(fields.server),
        nickname: nicknameOf(fields.server, clock.now()),
        save: (nickname) => save(draft.value, status, nickname),
      });
      const checked = await accounts
        .validate(draft.value, signal)
        .then(undefined, (failure: unknown) => ({ failure }));
      const result = outcome(checked, toSave);
      if (result.kind !== 'checked') return result;
      // US-08: the account the replace form is for, or the saved one these details repeat.
      const replace =
        replacing === undefined
          ? await sameAccount(draft.value)
          : replacementOf(replacing, draft.value, false);
      return replace === undefined ? result : { ...result, replace };
    },

    async target(id): Promise<ReplaceTarget | null> {
      const view = session.accounts.get().find((each) => each.id === id);
      if (view === undefined) return null;
      const server = await serverOf(id);
      return { id, nickname: view.nickname, server };
    },
  };
}

export interface PageSessionDeps {
  readonly data: Pick<DataClient, 'checkDraft' | 'openSession' | 'closeSession'>;
  /** The nickname's date and the header's countdown, renewed each minute (US-09 AC1). */
  readonly clock: Pick<Clock, 'now' | 'after'>;
  readonly log: Pick<AppLogger, 'info' | 'warn'>;
  readonly redactor: Redactor;
  /** 16 bytes from `crypto.getRandomValues` (no secure context needed, ADR-0013): an AccountId. */
  readonly randomBytes: () => Uint8Array;
}

const MINUTE_MS = 60_000;

export function createPageSession(deps: PageSessionDeps): WebSession {
  const { data, log, redactor, clock } = deps;
  const active = writable<SignedInAccount | null>(null);

  // The header's view of the account: its countdown by the provider's clock (US-09 AC3), renewed
  // each minute while it counts down (no SessionService here to do it).
  const view = writable<HeaderAccountView | null>(null);
  let stopMinutes: Unsubscribe = () => undefined;
  const show = (shown: Omit<HeaderAccountView, 'countdown'>): void => {
    stopMinutes();
    const countdown = countdownOf(shown.status, clock.now() + (shown.status.clockOffsetMs ?? 0));
    view.set({ ...shown, countdown });
    const { band } = countdown;
    stopMinutes =
      band === 'never' || band === 'unknown' || band === 'expired'
        ? () => undefined
        : clock.after(MINUTE_MS, () => show(shown));
  };

  /** The page's account's nickname as screens show it (US-10): its host and credentials masked. */
  let masked = (nickname: string): string => nickname;
  /** The hosts this page's accounts were on, for Diagnostics (US-10). */
  const hosts = new Set<string>();
  /** The page's account's user name, for its Status (US-50), shown only masked; '' with none. */
  let user = '';

  const close = async (): Promise<void> => {
    const previous = active.get();
    if (previous === null) return;
    stopMinutes();
    view.set(null);
    active.set(null);
    await data.closeSession(previous.id).catch(() => undefined);
  };

  /**
   * The Accounts manager's list (US-06): the page's one account, always the one in use; no check
   * of its own (no SessionService here), a rename for the page's life, and a delete (or Remove all
   * accounts, US-10) that closes it.
   */
  const saved: SavedAccounts = {
    list: derived([active, view], ([signed, shown]): readonly ManagedAccount[] =>
      signed === null || shown === null
        ? []
        : [
            {
              id: signed.id,
              nickname: shown.nickname,
              maskedHost: shown.maskedHost,
              status: shown.status,
              countdown: shown.countdown,
              isActive: true,
              checking: false,
              checkError: null,
            },
          ],
    ),
    // One account: none in use before it.
    previous: writable<AccountId | null>(null),
    keeping: 'page',
    refresh: () => Promise.resolve(),
    // The page's account's user name, masked (US-50 AC2); none for another ID.
    maskedUser: (id) =>
      Promise.resolve(active.get()?.id === id && user !== '' ? maskUser(user) : null),
    activate: () => Promise.resolve({ kind: 'done' }),
    rename(id, nickname) {
      const shown = view.get();
      // One line, at most 60 characters, as CORE-11a stores a nickname.
      const name = Array.from(nickname.replace(/\s+/g, ' ').trim()).slice(0, 60).join('').trim();
      if (shown === null || active.get()?.id !== id || name === '') {
        return Promise.resolve({ kind: 'failed', error: appError('UNKNOWN', 'rename-account') });
      }
      const { maskedHost, status, checking } = shown;
      show({ nickname: masked(name), maskedHost, status, checking });
      return Promise.resolve({ kind: 'done' });
    },
    async remove(id) {
      if (active.get()?.id === id) await close();
      return { kind: 'removed', left: active.get() === null ? 0 : 1 };
    },
    async removeAll() {
      await close();
      return { kind: 'done' };
    },
  };

  /** The page's account's server, for the replace form (US-08); '' with none. */
  let server = '';

  /**
   * The card's Save account (or Save anyway): the data worker's session, for the page's life. A
   * replace (US-08) opens the new details under the same ID, so the account stays what it was.
   */
  const open = async (
    config: XtreamConfig,
    account: XtreamSecrets,
    status: AccountStatus,
    nickname: string,
    same?: AccountId,
  ): Promise<SaveResult> => {
    await close();
    const id = same ?? accountIdFromBytes(deps.randomBytes());
    const sourceKey = xtreamSourceKey(config);
    const libraryKey = libraryKeyOf(sourceKey);
    try {
      await data.openSession({
        accountId: id,
        libraryKey,
        sourceType: 'xtream',
        config,
        secrets: account,
      });
    } catch (caught) {
      log.warn('session: the session did not open');
      return {
        kind: 'failed',
        error: toAppError(caught, same === undefined ? 'save-account' : 'replace-account'),
      };
    }
    server = config.baseUrl;
    user = account.username.trim();
    const host = hostOf(sourceKey);
    if (host !== undefined) hosts.add(host);
    const secrets = [account.username, account.password];
    masked = (text) => maskNickname(text, sourceKey, secrets);
    active.set({ id, libraryKey });
    show({ nickname: masked(nickname), maskedHost: maskHost(sourceKey), status, checking: false });
    log.info('session: account opened');
    return { kind: 'saved' };
  };

  return {
    active,
    header: { active: view },
    saved,
    keeping: 'page',
    problem: writable<WelcomeProblem | null>(null),
    hosts: () => [...hosts],
    ...loginTools(redactor),

    async check(fields, signal, replacing): Promise<CheckResult> {
      const parts = splitXtreamAccount(formOf(fields));
      if (!parts.ok) return { kind: 'invalid', fields: parts.error };
      const { config, secrets: account } = parts.value;
      redactor.typed(account.username, account.password);
      const sourceKey = xtreamSourceKey(config);
      const toSave = (status: AccountStatus): AccountToSave => ({
        host: maskHost(sourceKey),
        nickname: nicknameOf(fields.server, clock.now()),
        save: (nickname) => open(config, account, status, nickname),
      });
      const checked = await data
        .checkDraft('xtream', config, account, signal)
        .then(undefined, (failure: unknown) => ({ failure }));
      const result = outcome(checked, toSave);
      // US-08: the page's one account, replaced under its own ID and nickname. A new account
      // takes its place anyway, so the add form has nothing to repeat.
      const signed = active.get();
      const shown = view.get();
      if (result.kind !== 'checked' || replacing === undefined) return result;
      if (signed === null || shown === null || signed.id !== replacing) return result;
      const { status } = result;
      // The library key is the source key's text (CORE-01): the same server's is the same.
      const before = parseSourceKey(signed.libraryKey);
      const same = before === null || libraryKeyOf(sourceKey) === signed.libraryKey;
      const replace: Replacement = {
        id: signed.id,
        nickname: shown.nickname,
        from: same ? null : maskHost(before),
        replace: () => open(config, account, status, shown.nickname, signed.id),
      };
      return { ...result, replace };
    },

    target(id): Promise<ReplaceTarget | null> {
      const signed = active.get();
      const shown = view.get();
      if (signed === null || shown === null || signed.id !== id) return Promise.resolve(null);
      return Promise.resolve({ id, nickname: shown.nickname, server });
    },
  };
}
