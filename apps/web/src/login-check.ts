// The login form's check, and what its card then offers (US-04, US-08), for the accounts saved on the
// device (./session.ts). A part of ./login-parts.ts, which the form asks for as it opens
// (CHORE-BUDGET-3): no first screen needs it. The check saves nothing. Its answer holds the card's Save
// account, Save anyway or Replace, and the draft's credentials wait in their closures until then, never
// in a store.
import { maskHost, UNCHECKED, type AccountDraft } from '@salon/core/app';
import {
  appError,
  sourceKeyOf,
  toAppError,
  type AccountId,
  type AccountState,
  type AccountStatus,
  type ErrorCode,
} from '@salon/core/domain';
import type { WritableStore } from '@salon/core/ports';
import { normaliseServerUrl } from '@salon/core/sources/xtream';
import type {
  AccountSession,
  AccountToSave,
  CheckResult,
  LoginFields,
  Replacement,
  SaveResult,
  WelcomeProblem,
} from '@salon/ui';
import { nicknameOf, type SavedSessionDeps } from './session-base.ts';

const noop = (): void => undefined;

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
export function outcome(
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

/** The login form as the Xtream source's form: `{ baseUrl, username, password }`. */
export const formOf = (fields: LoginFields) => ({
  baseUrl: fields.server,
  username: fields.username,
  password: fields.password,
});

/** The server as the check card shows it (05 §4.2, P8): `http://pro•••:8080`. */
function serverShown(server: string): string {
  const clean = normaliseServerUrl(server);
  return clean.ok ? maskHost(sourceKeyOf('xtream', clean.value.origin)) : '•••';
}

/** `AccountSession.check` over CORE-11a. `problem`: the session's, which a save or a replace takes away. */
export function savedCheck(
  deps: SavedSessionDeps,
  problem: WritableStore<WelcomeProblem | null>,
): AccountSession['check'] {
  const { session, accounts, clock, log } = deps;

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
   * With none, the first on that server whose login is lost, or can't be read now (AND-03b): nobody can
   * tell whether it is this one, so the card asks (`lost`).
   */
  const sameAccount = async (draft: AccountDraft): Promise<Replacement | undefined> => {
    const user = draft.secrets.username;
    if (deps.details === undefined || user === undefined || problem.get() === 'storage-lost') {
      return undefined;
    }
    let lost: AccountId | undefined;
    for (const view of session.accounts.get()) {
      if (accounts.hostChange(view.id, draft) !== null) continue;
      const stored = await deps.details.secrets.get(view.id).catch(() => undefined);
      if (stored?.username === user) return replacementOf(view.id, draft, true);
      if (stored === undefined) lost ??= view.id;
    }
    const maybe = lost === undefined ? undefined : replacementOf(lost, draft, true);
    return maybe === undefined ? undefined : { ...maybe, lost: true };
  };

  return async (fields, signal, replacing) => {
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
  };
}
