// The SourceSessionPool (CORE-19a; ADR-0020 §1.1, §1.3, §1.4): the one owner of the saved accounts'
// data sessions, keyed by AccountId. Main thread.
//
// - The only caller of `DataClient.openSession` and `closeSession` for saved accounts (the page
//   session keeps its own). A session opens at its first hold with the secrets read from the
//   SecretStore, sent once to the data runtime and never kept here; holds of one account share
//   one open, even while it waits.
// - When the last hold goes: `active` closes it at once (a switch wipes the old account's
//   credentials, 03 §4.9); `maintenance` at once too, unless a `lookup` or `play` hold released
//   within the idle delay still keeps it (then that delay goes on, so a cache clear never cuts a
//   lookup session); `lookup`, `read` and `play` keep it `idleCloseMs` after their release.
// - At most `maxLookupSessions` sessions held only by `lookup` (or by nothing, in their idle
//   delay): past it the least recently used closes first, an idle one before one in use. A
//   session with an `active`, `play`, `read` or `maintenance` hold never closes for the limit.
// - `drop` (removed or replaced account) and `dropAll` (Remove all accounts, Reset) close at once
//   and abort the holds' `ended`; the next hold opens again with the secrets stored then.
// - `refuse` (accounts being removed): until the removal has ended, every hold of them is refused,
//   one that waits for a session included, so nothing opens a removed account again with the
//   secrets about to go (CORE-19e: a listener's hold taken as the account in use is let go).
// - An open waits for a close of the same account still running, so the worker never sees a close
//   after the newer open (it would wipe it).
// - Logs carry a purpose, a reason and a code only: never a nickname, a host or an AccountId.
import { fail } from '../../domain/index.ts';
import type { AccountId, OperationId } from '../../domain/index.ts';
import { writable, type SourceCapabilities, type Unsubscribe } from '../../ports/index.ts';
import { failAs, holdsSecrets } from '../accounts/rules.ts';
import { POOL_LIMITS } from './limits.ts';
import type {
  HoldPurpose,
  SessionHold,
  SourceSessionPool,
  SourceSessionPoolDeps,
} from './types.ts';

/** One hold, as the pool counts it. */
interface Held {
  readonly purpose: HoldPurpose;
  released: boolean;
}

/** One account's session. */
interface Entry {
  readonly id: AccountId;
  /** The open, shared by every hold; rejects with the open's own failure. */
  readonly opened: Promise<SourceCapabilities>;
  /** Set once the open answered. */
  capabilities: SourceCapabilities | null;
  readonly holds: Set<Held>;
  readonly ended: AbortController;
  /** Monotonic time until which a released `lookup` or `play` hold keeps the session. */
  keepUntil: number;
  /** Monotonic time of the last hold taken or let go: the limit's order. */
  usedAt: number;
  timer: Unsubscribe | undefined;
  closed: boolean;
}

type CloseReason = 'released' | 'idle' | 'limit' | 'dropped';

const noop = (): void => undefined;

const sameIds = (a: readonly AccountId[], b: readonly AccountId[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** Only `lookup` holds, or none (an idle delay): what the limit counts. */
const lookupOnly = (entry: Entry): boolean =>
  [...entry.holds].every((held) => held.purpose === 'lookup');

/** An idle session first, then the least recently used. */
const byUse = (a: Entry, b: Entry): number =>
  Number(a.holds.size > 0) - Number(b.holds.size > 0) || a.usedAt - b.usedAt;

export function createSourceSessionPool(deps: SourceSessionPoolDeps): SourceSessionPool {
  const { data, clock, log } = deps;
  const limits = { ...POOL_LIMITS, ...deps.limits };
  const entries = new Map<AccountId, Entry>();
  /** Closes still running, by account: an open of that account waits for it. */
  const closing = new Map<AccountId, Promise<void>>();
  const open = writable<readonly AccountId[]>([], sameIds);
  /** The accounts being removed: no hold, and no open, until the removal has ended. */
  const refused = new Set<AccountId>();
  let disposed = false;

  function publish(): void {
    const ids: AccountId[] = [];
    for (const entry of entries.values()) if (entry.capabilities !== null) ids.push(entry.id);
    open.set(ids);
  }

  function close(entry: Entry, why: CloseReason): Promise<void> {
    if (entry.closed) return closing.get(entry.id) ?? Promise.resolve();
    entry.closed = true;
    entry.timer?.();
    entry.timer = undefined;
    if (entries.get(entry.id) === entry) entries.delete(entry.id);
    // An open still waiting is closed once it answers: closing now would come before it.
    const closed =
      entry.capabilities === null
        ? entry.opened.then(() => data.closeSession(entry.id), noop)
        : data.closeSession(entry.id);
    const done: Promise<void> = closed.catch(noop).then(() => {
      if (closing.get(entry.id) === done) closing.delete(entry.id);
    });
    // Known before the holders are told: one that holds again from `ended` (or a subscriber of
    // `open`) opens only once this close has answered.
    closing.set(entry.id, done);
    entry.ended.abort();
    publish();
    log.info('pool: session closed', { why });
    return done;
  }

  /** Closes the least recently used lookup-only sessions while there are more than the limit. */
  function enforceLimit(): void {
    for (;;) {
      const counted = [...entries.values()].filter(lookupOnly);
      if (counted.length <= limits.maxLookupSessions) return;
      // An open still waiting is counted, never closed. Opens waiting side by side can go past the
      // limit once they answer: it isn't checked then, but at the next release (P5).
      const victim = counted.filter((entry) => entry.capabilities !== null).sort(byUse)[0];
      if (victim === undefined) return;
      void close(victim, 'limit');
    }
  }

  /** Reads the account and its secrets, then opens. Failures are re-wrapped by each holder. */
  async function openSession(id: AccountId): Promise<SourceCapabilities> {
    await closing.get(id);
    const account = deps.account(id);
    if (account === undefined) throw fail('UNKNOWN', 'start');
    const secrets = await deps.secrets.get(id);
    if (!holdsSecrets(secrets)) throw fail('STORAGE_LOST', 'start');
    // Its removal started while this open waited: it isn't sent.
    if (refused.has(id)) throw fail('UNKNOWN', 'start');
    // A new lookup session makes room first: the least recently used one closes before it opens.
    enforceLimit();
    return data.openSession({
      accountId: id,
      libraryKey: account.libraryKey,
      sourceType: account.sourceType,
      config: account.config,
      secrets,
    });
  }

  function start(id: AccountId, purpose: HoldPurpose): Entry {
    const entry: Entry = {
      id,
      opened: openSession(id),
      capabilities: null,
      holds: new Set(),
      ended: new AbortController(),
      keepUntil: 0,
      usedAt: clock.monotonic(),
      timer: undefined,
      closed: false,
    };
    entries.set(id, entry);
    entry.opened.then(
      (capabilities) => {
        entry.capabilities = capabilities;
        if (entry.closed) return;
        publish();
        log.info('pool: session opened', { purpose });
      },
      (caught: unknown) => {
        if (entries.get(id) === entry) entries.delete(id);
        entry.closed = true;
        const { code } = failAs(caught, 'start').error;
        // No secrets: the caller decides (the finder logs it once per page, ADR-0020 §1.3).
        if (code !== 'STORAGE_LOST') log.warn('pool: session not opened', { purpose, code });
      },
    );
    return entry;
  }

  function release(entry: Entry, held: Held): void {
    if (held.released) return;
    held.released = true;
    if (entry.closed || !entry.holds.delete(held)) return;
    const now = clock.monotonic();
    entry.usedAt = now;
    if (held.purpose !== 'active' && held.purpose !== 'maintenance') {
      entry.keepUntil = now + limits.idleCloseMs;
    }
    if (entry.holds.size === 0) {
      if (held.purpose === 'active' || entry.keepUntil <= now) {
        void close(entry, 'released');
        return;
      }
      if (!disposed) {
        entry.timer = clock.after(entry.keepUntil - now, () => {
          entry.timer = undefined;
          if (entry.holds.size === 0) void close(entry, 'idle');
        });
      }
    }
    // It may have become lookup-only.
    enforceLimit();
  }

  async function hold(id: AccountId, purpose: HoldPurpose, op: OperationId): Promise<SessionHold> {
    // A session closed while its open waited (dropped, Reset) opens once more: the account may
    // have been replaced, and its new secrets are stored by then.
    for (let tries = 0; tries < 2; tries += 1) {
      if (refused.has(id)) throw fail('UNKNOWN', op);
      const entry = entries.get(id) ?? start(id, purpose);
      const held: Held = { purpose, released: false };
      entry.holds.add(held);
      entry.usedAt = clock.monotonic();
      entry.timer?.();
      entry.timer = undefined;
      let capabilities: SourceCapabilities;
      try {
        capabilities = await entry.opened;
      } catch (caught) {
        entry.holds.delete(held);
        throw failAs(caught, op);
      }
      if (entry.closed) {
        entry.holds.delete(held);
        continue;
      }
      return {
        accountId: id,
        purpose,
        capabilities,
        ended: entry.ended.signal,
        release: () => release(entry, held),
      };
    }
    throw fail('UNKNOWN', op);
  }

  return {
    hold,
    open,
    async drop(id) {
      const entry = entries.get(id);
      await (entry === undefined ? closing.get(id) : close(entry, 'dropped'));
    },
    async dropAll() {
      for (const entry of [...entries.values()]) void close(entry, 'dropped');
      await Promise.all([...closing.values()]);
    },
    refuse(ids) {
      for (const id of ids) refused.add(id);
      return () => {
        for (const id of ids) refused.delete(id);
      };
    },
    dispose() {
      disposed = true;
      for (const entry of entries.values()) {
        entry.timer?.();
        entry.timer = undefined;
      }
    },
  };
}
