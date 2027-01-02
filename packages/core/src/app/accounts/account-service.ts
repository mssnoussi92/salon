// The AccountService (CORE-11a; 03 §3.4.4, §4.2; ONB-06, ACC-01, ACC-03, ACC-15; US-04, US-06,
// US-08, US-10, US-53).
//
// - Secrets and records are written apart (the SecretStore can't join a Db.tx, a Keystore never
//   could), secrets first: a record never exists without its secrets. If the record write fails,
//   a save deletes the new secrets and a replace puts the old ones back (03 §4.2).
// - A draft that passed `validate` is remembered (by object, in memory) with its answer: `replace`
//   doesn't log in a second time, and `save` and `replace` count that check for the 30 s pacing.
//   "Save anyway" passes a status of its own, so the account is checked at its first use (US-04
//   AC4).
// - The host-change rule (US-08 AC2, AC3; 03 A5): on the same host (same scheme, host and port)
//   the library stays; on another one `keepLibrary: false` moves it to the new host and
//   `keepLibrary: true` keeps it. Another host also clears the account's catalogue cache: it
//   holds another server's lists. On the same host the cache is kept, so the TV shows something
//   at once while it revalidates.
// - Removing an account deletes its secrets, its record and its catalogue cache; its library stays
//   (US-06 AC3). The cache of an account that isn't active is cleared under a `maintenance` hold
//   of the pool (CORE-19a): a session open already, or a short one opened with its stored secrets
//   (CORE-07c: the runtime clears only through an open session). Then the pool drops the account:
//   every session of it closes, a lookup's included, and until its secrets and record are gone the
//   pool refuses its holds, so none opens it again (ADR-0020 §1.4). Remove all accounts likewise.
// - A replace writes the new secrets first, then the pool drops the account, then the next hold
//   (the active one's, clear cache's) opens with them (ADR-0020 §1.1).
// - "Clear catalogue cache" (US-53) clears every account's cache the same way, and nothing else.
// - Several accounts kept in one go (CORE-17, ADR-0012 §8): each is written like a save or a
//   replace, none is made active on the way, then at most one is. An account that couldn't be
//   written stops none of the others. An import (US-41) writes its accounts itself, in its own
//   transaction with the library: `join` only lists them and opens one when none is in use.
// - Every change runs in the session's queue, one at a time. Logs carry codes and ops only.
import { accountIdFromBytes, fail, libraryKeyOf } from '../../domain/index.ts';
import type {
  Account,
  AccountId,
  AccountStatus,
  AppError,
  OperationId,
  Result,
  SourceKey,
  SourceSecrets,
} from '../../domain/index.ts';
import { maskHost } from './countdown.ts';
import { cleanStatus } from './records.ts';
import { cleanNickname, failAs, outReason, refuseUnusable } from './rules.ts';
import type { SessionCore, AccountServicesDeps } from './session-service.ts';
import type { CheckMade } from './status-pacer.ts';
import { sourceOf } from './sources.ts';
import type { AccountDraft, AccountService, AccountToKeep, KeptAccounts } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const noop = (): void => undefined;

export function createAccountService(deps: AccountServicesDeps, core: SessionCore): AccountService {
  const { data, clock, log, playback } = deps;
  const { state, pacer, records, sources } = core;
  /** Drafts that passed `validate`, with the check's answer. */
  const validated = new WeakMap<AccountDraft, CheckMade>();

  /** The draft's config as stored and its SourceKey; UNKNOWN for `op` when it isn't one. */
  function readDraft(
    draft: AccountDraft,
    op: OperationId,
  ): { readonly config: unknown; readonly sourceKey: SourceKey } {
    const read = sourceOf(sources, draft.sourceType)?.read(draft.config) ?? null;
    if (read === null) throw fail('UNKNOWN', op);
    state.noteTyped(draft.secrets);
    return read;
  }

  /** The account check of a draft (10 s, never retried), remembered for this draft. */
  async function check(draft: AccountDraft, op: OperationId, signal?: AbortSignal) {
    const { config } = readDraft(draft, op);
    const sentAt = clock.monotonic();
    let answer: AccountStatus;
    try {
      answer = await data.checkDraft(draft.sourceType, config, draft.secrets, signal);
    } catch (caught) {
      throw failAs(caught, op);
    }
    const status = cleanStatus(answer);
    if (status === null) throw fail('UNKNOWN', op);
    const made: CheckMade = { status, sentAt, answeredAt: clock.monotonic() };
    validated.set(draft, made);
    return made;
  }

  /** The secrets and the record of a new account written, last in the list; not made active. */
  async function store(
    draft: AccountDraft,
    given: AccountStatus,
    nickname: string,
  ): Promise<AccountId> {
    const op: OperationId = 'save-account';
    refuseUnusable(given, op);
    const name = cleanNickname(nickname);
    const status = cleanStatus(given);
    if (name === null || status === null) throw fail('UNKNOWN', op);
    const read = readDraft(draft, op);
    const now = clock.now();
    const id = accountIdFromBytes(deps.randomBytes());
    const last = state.list().reduce((top, account) => Math.max(top, account.order), -1);
    const account: Account = {
      id,
      sourceType: draft.sourceType,
      nickname: name,
      config: read.config,
      sourceKey: read.sourceKey,
      libraryKey: libraryKeyOf(read.sourceKey),
      order: last + 1,
      isActive: false,
      status,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await deps.secrets.set(id, draft.secrets);
    } catch (caught) {
      throw failAs(caught, op);
    }
    try {
      await records.put(account);
    } catch (caught) {
      await deps.secrets.delete(id).catch(noop);
      throw failAs(caught, op);
    }
    state.keep(account);
    state.noteSaved(id, draft.secrets);
    // The check card's own answer counts as the account's check (no second login at once).
    const made = validated.get(draft);
    if (made !== undefined && made.status === given) pacer.seed(id, made);
    state.publish();
    deps.canary?.noteAccounts(true);
    log.info('accounts: account saved');
    return id;
  }

  async function save(
    draft: AccountDraft,
    status: AccountStatus,
    nickname: string,
  ): Promise<AccountId> {
    const id = await store(draft, status, nickname);
    await core.activateNow(id, 'switch-account');
    return id;
  }

  /**
   * The new secrets and the record written over the account's. Returns what is left to do with
   * them (its session, its cache): when that fails, the account is replaced all the same.
   */
  async function overwrite(
    id: AccountId,
    draft: AccountDraft,
    keepLibrary: boolean,
  ): Promise<() => Promise<void>> {
    const op: OperationId = 'replace-account';
    const account = state.get(id);
    if (account === undefined) throw fail('UNKNOWN', op);
    const read = readDraft(draft, op);
    // US-08 AC4: nothing changes before the new credentials pass the check.
    const made = validated.get(draft) ?? (await check(draft, op));
    refuseUnusable(made.status, op);
    // A check of the old credentials still running is dropped: its answer would write the old
    // config back over the new record.
    pacer.forget(id);
    const sameHost = read.sourceKey === account.sourceKey;
    const wasActive = state.activeId() === id;
    if (wasActive) await playback.stop('account-switch');
    let old: SourceSecrets | undefined;
    try {
      // A login that can't be read (a lost Keystore key, AND-03b) is what a replace is there for.
      old = await deps.secrets.get(id).catch(() => undefined);
      await deps.secrets.set(id, draft.secrets);
    } catch (caught) {
      throw failAs(caught, op);
    }
    const next: Mutable<Account> = {
      ...account,
      config: read.config,
      sourceKey: read.sourceKey,
      libraryKey: sameHost || keepLibrary ? account.libraryKey : libraryKeyOf(read.sourceKey),
      status: made.status,
      updatedAt: clock.now(),
    };
    // The companion's index is of one user name on one server (ADR-0011 §1): a new trial on the same
    // server would search the old one's list.
    const sameIndex = sameHost && old?.username === draft.secrets.username;
    if (!sameIndex) delete next.indexRef;
    try {
      await records.put(next);
    } catch (caught) {
      await (old === undefined ? deps.secrets.delete(id) : deps.secrets.set(id, old)).catch(noop);
      throw failAs(caught, op);
    }
    state.keep(next);
    if (!sameIndex) state.noteReplaced(id);
    state.noteSaved(id, draft.secrets);
    // The new credentials count from the check just made.
    pacer.seed(id, made);
    state.publish();
    return async () => {
      // 03 §4.2: the worker session is closed and opened again with the new secrets; an account
      // that isn't active loses any session on the old ones (ADR-0020 §1.1: secrets, drop, hold).
      if (wasActive) await core.reopen(next, op);
      else await core.pool.drop(id);
      if (!sameHost) await core.clearCache(next, 'account');
      state.publish();
      log.info('accounts: account replaced', { sameHost });
    };
  }

  async function replace(id: AccountId, draft: AccountDraft, keepLibrary: boolean): Promise<void> {
    const finish = await overwrite(id, draft, keepLibrary);
    await finish();
  }

  /**
   * ADR-0012 §8: the account in use stays, unless there is none or it is still out now that the
   * batch is written. Then the first account kept as Active is used; with none in use and none
   * Active, the first one kept, so the app has an account to open (as `save` does, US-04 AC4).
   */
  function toOpen(written: readonly AccountId[]): AccountId | undefined {
    const views = new Map(state.accounts.get().map((view) => [view.id, view]));
    const inUse = state.activeId();
    const current = inUse === null ? undefined : views.get(inUse);
    if (current !== undefined && outReason(current) === null) return undefined;
    const active = written.find((id) => {
      const view = views.get(id);
      return view !== undefined && view.status.state === 'active' && outReason(view) === null;
    });
    return active ?? (current === undefined ? written[0] : undefined);
  }

  async function keepAll(items: readonly AccountToKeep[]): Promise<KeptAccounts> {
    const kept: Result<AccountId, AppError>[] = [];
    const written: AccountId[] = [];
    for (const { draft, status, nickname, into } of items) {
      const op: OperationId = into === undefined ? 'save-account' : 'replace-account';
      try {
        const finish = into === undefined ? undefined : await overwrite(into, draft, false);
        const id = into ?? (await store(draft, status, nickname));
        kept.push({ ok: true, value: id });
        written.push(id);
        try {
          await finish?.();
        } catch (caught) {
          // Written, but its session didn't open again: no account is in use now (`toOpen`).
          log.warn('accounts: kept, not opened', { code: failAs(caught, op).error.code });
        }
      } catch (caught) {
        const { error } = failAs(caught, op);
        log.warn('accounts: account not kept', { code: error.code, op });
        kept.push({ ok: false, error });
      }
    }
    return { kept, ...(await openOneOf(written)) };
  }

  /** Opens the account `toOpen` chooses, if any. */
  async function openOneOf(written: readonly AccountId[]): Promise<Omit<KeptAccounts, 'kept'>> {
    const before = state.activeId();
    const next = toOpen(written);
    if (next === undefined) return { opened: null, openError: null };
    try {
      await core.activateNow(next, 'switch-account');
      return { opened: next, openError: null };
    } catch (caught) {
      const { error } = failAs(caught, 'switch-account');
      // A switch that fails leaves none in use: the one before comes back.
      if (before !== null) await core.activateNow(before, 'switch-account').catch(noop);
      return { opened: null, openError: error };
    }
  }

  const join: AccountService['join'] = (write) =>
    state.serial(async () => {
      const { added, result } = await write();
      if (added.length === 0) return { result, opened: null, openError: null };
      for (const { account, secrets } of added) {
        state.keep(account);
        state.noteSaved(account.id, secrets);
      }
      state.publish();
      deps.canary?.noteAccounts(true);
      return { result, ...(await openOneOf(added.map(({ account }) => account.id))) };
    });

  async function rename(id: AccountId, nickname: string): Promise<void> {
    const op: OperationId = 'rename-account';
    const account = state.get(id);
    const name = cleanNickname(nickname);
    if (account === undefined || name === null) throw fail('UNKNOWN', op);
    if (name === account.nickname) return;
    const next: Account = { ...account, nickname: name, updatedAt: clock.now() };
    try {
      await records.put(next);
    } catch (caught) {
      throw failAs(caught, op);
    }
    state.keep(next);
    state.publish();
  }

  async function remove(id: AccountId): Promise<void> {
    const op: OperationId = 'remove-account';
    const account = state.get(id);
    if (account === undefined) return;
    // A check still running is dropped: its answer would write the record back.
    pacer.forget(id);
    const wasActive = state.activeId() === id;
    if (wasActive) await playback.stop('account-switch');
    await core.clearCache(account, 'account');
    // Before `leave`: a screen still listening to the account holds it again in that turn.
    const allow = core.pool.refuse([id]);
    try {
      if (wasActive) core.leave();
      await core.pool.drop(id);
      await deps.secrets.delete(id);
      await records.delete(id);
      state.drop(id);
    } catch (caught) {
      throw failAs(caught, op);
    } finally {
      allow();
    }
    state.noteSaved(id, undefined);
    state.publish();
    deps.canary?.noteAccounts(state.list().length > 0);
    log.info('accounts: account removed');
  }

  async function removeAll(): Promise<void> {
    const op: OperationId = 'remove-all-accounts';
    const accounts = state.list();
    for (const account of accounts) pacer.forget(account.id);
    await playback.stop('account-switch');
    // One session clears every account's entries: the active one's, or a short one.
    const activeId = state.activeId();
    const opener = activeId === null ? undefined : state.get(activeId);
    if (opener !== undefined) {
      await core.clearCache(opener, 'all');
    } else {
      // The first account with stored secrets; a failure is logged, as `clearCache` does.
      for (const account of accounts) {
        const tried = await core.clearCacheNow(account, 'all').catch((caught: unknown) => {
          log.warn('accounts: cache not cleared', {
            code: failAs(caught, 'clear-cache').error.code,
          });
          return true;
        });
        if (tried) break;
      }
    }
    const allow = core.pool.refuse(accounts.map((account) => account.id));
    try {
      core.leave();
      await core.pool.dropAll();
      await deps.secrets.clear();
      await records.clear();
      for (const account of accounts) state.drop(account.id);
    } catch (caught) {
      throw failAs(caught, op);
    } finally {
      allow();
    }
    for (const account of accounts) state.noteSaved(account.id, undefined);
    state.publish();
    deps.canary?.noteAccounts(false);
    log.info('accounts: every account removed');
  }

  async function clearCache(): Promise<void> {
    // One session clears every account's entries: the active one's, else one opened with the
    // first stored secrets. Nothing else is touched: no record, secret or library (ADR-0007).
    const activeId = state.activeId();
    const opener = activeId === null ? undefined : state.get(activeId);
    if (opener !== undefined && (await core.clearCacheNow(opener, 'all'))) {
      log.info('accounts: catalogue cache cleared');
      return;
    }
    for (const account of state.list()) {
      if (account.id === activeId) continue;
      if (await core.clearCacheNow(account, 'all')) {
        log.info('accounts: catalogue cache cleared');
        return;
      }
    }
    // No account could open a session: what is cached is left to its budget (US-55 AC5).
    log.warn('accounts: cache left to its budget', { scope: 'all' });
  }

  return {
    draft(sourceType, form) {
      const source = sourceOf(sources, sourceType);
      if (source === undefined) {
        return { ok: false, error: [{ field: 'sourceType', code: 'invalid' }] };
      }
      const split = source.split(form);
      if (!split.ok) return split;
      state.noteTyped(split.value.secrets);
      return { ok: true, value: { sourceType, ...split.value } };
    },
    validate: async (draft, signal) => (await check(draft, 'check-account', signal)).status,
    save: (draft, status, nickname) => state.serial(() => save(draft, status, nickname)),
    hostChange(id, draft) {
      const account = state.get(id);
      const read = sourceOf(sources, draft.sourceType)?.read(draft.config) ?? null;
      if (account === undefined || read === null || read.sourceKey === account.sourceKey) {
        return null;
      }
      return { from: maskHost(account.sourceKey), to: maskHost(read.sourceKey) };
    },
    replace: (id, draft, o) => state.serial(() => replace(id, draft, o.keepLibrary)),
    keepAll: (items) => state.serial(() => keepAll(items)),
    join,
    rename: (id, nickname) => state.serial(() => rename(id, nickname)),
    remove: (id) => state.serial(() => remove(id)),
    removeAll: () => state.serial(removeAll),
    clearCache: () => state.serial(clearCache),
  };
}
