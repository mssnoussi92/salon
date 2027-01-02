// The account for the page's life only (WSK-01), when the browser keeps no data for Salon (03 §6.4:
// IndexedDB unavailable): what the root uses in place of ./session.ts's `createSavedSession`. The
// credentials go to the data worker's session and nowhere else; a reload asks again. Few devices need
// it, so it is a part of ./login-parts.ts, which the root then waits for (CHORE-BUDGET-3).
import { countdownOf, maskHost, maskNickname, type AppLogger } from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import {
  accountIdFromBytes,
  appError,
  libraryKeyOf,
  parseSourceKey,
  toAppError,
  type AccountId,
  type AccountStatus,
} from '@salon/core/domain';
import { derived, writable, type Clock, type Unsubscribe } from '@salon/core/ports';
import {
  splitXtreamAccount,
  xtreamSourceKey,
  type XtreamConfig,
  type XtreamSecrets,
} from '@salon/core/sources/xtream';
import {
  maskUser,
  type AccountToSave,
  type CheckResult,
  type HeaderAccountView,
  type ManagedAccount,
  type ReplaceTarget,
  type Replacement,
  type SaveResult,
  type SavedAccounts,
  type SignedInAccount,
  type WelcomeProblem,
} from '@salon/ui';
import { formOf, outcome } from './login-check.ts';
import { pasteReaderOver } from './paste-reader.ts';
import {
  cleanServerOver,
  hostOf,
  nicknameOf,
  type Redactor,
  type WebSession,
} from './session-base.ts';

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
    cleanServer: cleanServerOver(redactor),
    pasteReader: () =>
      Promise.resolve(
        pasteReaderOver((...values) => {
          redactor.typed(...values);
        }),
      ),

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
