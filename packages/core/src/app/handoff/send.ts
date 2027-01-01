// The phone's side of the handoff (CORE-17; ADR-0012 §7; 03 §4.7, §6.2; 05 §4.3.2; US-05 AC2).
//
// - Saved accounts: each one's record and its secrets, read from the SecretStore for this one call,
//   go through the login form's checks (a server, a user name, a password) before anything is
//   sent. Their providers aren't asked: the TV checks every account it receives (ADR-0012 §7).
// - A new account: its provider is asked first (ONB-06). It can be saved here too, before the send:
//   the household asked for that whatever the TV gets. The same rule as on the TV: the same server
//   and user name updates the saved account (ADR-0012 §9).
// - One `PUT`, never sent again by itself: a code works once. What a failure means for the person
//   is `SendProblem`; only a refusal says nothing was sent.
// - Logs carry a count, codes and statuses: no code of the TV's, no account.
import {
  appError,
  toAppError,
  type AccountId,
  type AccountStatus,
  type AppError,
  type ErrorCode,
} from '../../domain/index.ts';
import type { HandoffAccount } from '../../ports/index.ts';
import { HANDOFF_MAX_ACCOUNTS } from '../../schemas/index.ts';
import { cleanNickname, failAs, refuseUnusable } from '../accounts/rules.ts';
import type { AccountDraft } from '../accounts/types.ts';
import { draftFrom, identityOf, savedOn, serverOf } from './same-account.ts';
import { HANDOFF_CODE } from './session.ts';
import type {
  HandoffService,
  HandoffServiceDeps,
  NewAccountSent,
  NewAccountToSend,
  SendOutcome,
  SendProblem,
} from './types.ts';

type Failed = Extract<SendOutcome, { readonly kind: 'failed' }>;

const OP = 'send-handoff';

const failed = (why: SendProblem, error: AppError, more: Partial<Failed> = {}): Failed => ({
  ...more,
  kind: 'failed',
  why,
  error,
});

/** 03 §6.2, 05 §4.3.2. */
const PROBLEMS: Readonly<Partial<Record<ErrorCode, SendProblem>>> = {
  HANDOFF_CODE_EXPIRED: 'code',
  HANDOFF_RATE_LIMITED: 'limited',
};

/**
 * A refusal stored nothing: any answer below 500, and 503. No answer at all, or a server error
 * (Caddy's 502 and 504 when the companion's got lost): the TV may have the accounts.
 */
function problemOf({ code, httpStatus }: AppError): SendProblem {
  const known = PROBLEMS[code];
  if (known !== undefined) return known;
  if (httpStatus === undefined) return 'unsure';
  return httpStatus < 500 || httpStatus === 503 ? 'refused' : 'unsure';
}

const partOf = (draft: AccountDraft, nickname: string): HandoffAccount => {
  const name = cleanNickname(nickname);
  return { ...draft, ...(name === null ? {} : { nickname: name }) };
};

export function createSender(deps: HandoffServiceDeps): Pick<HandoffService, 'send' | 'sendNew'> {
  const { calls, accounts, session, log } = deps;
  /** New accounts whose check passed, with its answer; `saved`: here too. */
  const passed = new WeakMap<AccountDraft, { readonly status: AccountStatus; saved: boolean }>();

  async function put(code: string, list: readonly HandoffAccount[]): Promise<SendOutcome> {
    // Not a code: nothing to ask, and no try used up (US-05 AC5).
    if (!HANDOFF_CODE.test(code)) return failed('code', appError('HANDOFF_CODE_EXPIRED', OP));
    try {
      await calls.send(code, { v: 2, enc: 'none', accounts: list });
      log.info('handoff: accounts sent', { count: list.length });
      return { kind: 'sent', count: list.length };
    } catch (caught) {
      const error = toAppError(caught, OP);
      const why = problemOf(error);
      log.warn('handoff: not sent', { code: error.code, httpStatus: error.httpStatus, why });
      return failed(why, error);
    }
  }

  async function send(code: string, ids: readonly AccountId[]): Promise<SendOutcome> {
    const chosen = new Set(ids);
    const list: HandoffAccount[] = [];
    const seen = new Set<string>();
    for (const { id } of session.accounts.get()) {
      const record = chosen.has(id) ? deps.account(id) : undefined;
      if (record === undefined) continue;
      const secrets = await deps.secrets.get(id).catch(() => undefined);
      const draft = draftFrom(accounts, { ...record, secrets });
      const server = draft === null ? null : serverOf(draft, deps.sources);
      if (draft === null || server === null) continue;
      chosen.delete(id);
      const identity = identityOf(server, draft.secrets.username);
      if (identity !== null) {
        if (seen.has(identity)) continue;
        seen.add(identity);
      }
      list.push(partOf(draft, record.nickname));
    }
    // Not saved any more, or its credentials are gone: said, never left out quietly.
    if (chosen.size > 0 || list.length === 0) {
      log.warn('handoff: saved accounts can’t be read', { count: chosen.size });
      return failed('accounts', appError('STORAGE_LOST', OP), { ids: [...chosen] });
    }
    if (list.length > HANDOFF_MAX_ACCOUNTS) return failed('too-many', appError('UNKNOWN', OP));
    return put(code, list);
  }

  /** Saves it on this device; null once it is. */
  async function saveHere(
    { draft, nickname }: NewAccountToSend,
    status: AccountStatus,
  ): Promise<AppError | null> {
    const server = serverOf(draft, deps.sources);
    const identity = server === null ? null : identityOf(server, draft.secrets.username);
    const saved = server === null ? undefined : await savedOn(new Set([server]), deps);
    // Beside one whose login is lost, never in its place: nobody is asked here (ADR-0012 §9).
    const into = identity === null ? undefined : saved?.known.get(identity);
    const { kept } = await accounts.keepAll([
      { draft, status, nickname, ...(into === undefined ? {} : { into }) },
    ]);
    const [one] = kept;
    return one === undefined || one.ok ? null : one.error;
  }

  async function sendNew(
    code: string,
    account: NewAccountToSend,
    signal?: AbortSignal,
  ): Promise<NewAccountSent> {
    const { draft } = account;
    let check = passed.get(draft);
    if (check === undefined) {
      let status: AccountStatus | undefined;
      try {
        status = await accounts.validate(draft, signal);
        refuseUnusable(status, 'check-account');
      } catch (caught) {
        const { error } = failAs(caught, 'check-account');
        const answer = status === undefined ? {} : { status };
        return { send: failed('check', error, answer), saveError: null };
      }
      check = { status, saved: false };
      passed.set(draft, check);
    }
    let saveError: AppError | null = null;
    if (account.save && !check.saved) {
      saveError = await saveHere(account, check.status);
      check.saved = saveError === null;
    }
    return { send: await put(code, [partOf(draft, account.nickname)]), saveError };
  }

  return { send, sendNew };
}
