// What the login's session (./session.ts) shares with its lazy parts (./login-parts.ts; 04 B7): their
// types, the server clean-up, the nickname's pre-fill. Apart from both, so that neither imports the other.
import {
  maskNickname,
  type AccountService,
  type AppLogger,
  type SessionService,
} from '@salon/core/app';
import { sourceKeyOf, splitSourceKey } from '@salon/core/domain';
import type { Clock, Db, SecretStore } from '@salon/core/ports';
import { normaliseServerUrl } from '@salon/core/sources/xtream';
import type {
  AccountSession,
  CleanServer,
  HeaderAccount,
  SavedAccounts,
  WelcomeProblem,
} from '@salon/ui';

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

/** The server clean-up (US-02), the same for both sessions. */
export function cleanServerOver(redactor: Redactor): AccountSession['cleanServer'] {
  return (text): CleanServer => {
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
  };
}

const twoDigits = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));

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

/** The host a SourceKey's (or a LibraryKey's: the same text, CORE-01) text names. */
export function hostOf(key: unknown): string | undefined {
  return typeof key === 'string' ? splitSourceKey(key)?.host : undefined;
}
