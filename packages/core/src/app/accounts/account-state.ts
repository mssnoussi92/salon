// What the two account services share (CORE-11a): the saved accounts in memory, the active one and
// its open session, the view stores built from them, the minute tick of the countdowns, the
// secrets the logger redacts, and the queue that runs one account change at a time.
//
// Views are rebuilt on every change but a view equal to the previous one is kept as the same
// object, so a store notifies only when something it holds changed (a countdown minute, a status,
// a check starting). The countdowns are republished as their minute changes: one timer, set to
// the soonest minute change of any account with an expiry ahead.
//
// A view's nickname is shown masked (US-10, nickname.ts): the account's own host partly hidden and
// its own credentials masked wherever the stored nickname holds them. The record keeps it as typed.
import type { Account, AccountId, SourceSecrets } from '../../domain/index.ts';
import {
  writable,
  type Clock,
  type ReadableStore,
  type SourceCapabilities,
  type Unsubscribe,
} from '../../ports/index.ts';
import { countdownOf, maskHost, nextMinuteIn } from './countdown.ts';
import { maskNickname } from './nickname.ts';
import type { StatusPacer } from './status-pacer.ts';
import type { AccountView, ActiveSession } from './types.ts';

/** The account whose data session is open and active. */
interface Opened {
  readonly id: AccountId;
  readonly capabilities: SourceCapabilities;
}

export interface AccountState {
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly active: ReadableStore<ActiveSession | null>;
  /** In the user's order. */
  list(): readonly Account[];
  get(id: AccountId): Account | undefined;
  /** Adds or replaces the record in memory. */
  keep(account: Account): void;
  drop(id: AccountId): void;
  activeId(): AccountId | null;
  setActive(opened: Opened | null): void;
  /** The provider's time now for this account (US-09 AC3). */
  serverNow(account: Account): number;
  /** Rebuilds the views and notifies what changed. */
  publish(): void;
  /** Runs account changes one at a time, in call order; a failure doesn't stop the next one. */
  serial<T>(run: () => Promise<T>): Promise<T>;
  /** A saved account's secrets (undefined: gone) and the logger's list. */
  noteSaved(id: AccountId, secrets: SourceSecrets | undefined): void;
  /** Credentials typed in this page (drafts): masked in every log line until the page closes. */
  noteTyped(secrets: SourceSecrets): void;
  /** The account is another one now, with the same ID: its host or its user name was replaced. */
  noteReplaced(id: AccountId): void;
  /** Whether that has happened since this moment (`Clock.monotonic`). */
  replacedSince(id: AccountId, at: number): boolean;
  dispose(): void;
}

export interface AccountStateDeps {
  readonly clock: Clock;
  readonly pacer: StatusPacer;
  /** The logger's `setSecrets` (CORE-03): every saved account's and every typed credential. */
  readonly setSecrets?: (values: readonly string[]) => void;
}

/** A minute change closer than this waits for it: no tight loop around an edge. */
const MIN_TICK_MS = 1_000;

const byOrder = (a: Account, b: Account): number =>
  a.order - b.order || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);

function sameView(a: AccountView, b: AccountView): boolean {
  return (
    a.id === b.id &&
    a.sourceType === b.sourceType &&
    a.nickname === b.nickname &&
    a.maskedHost === b.maskedHost &&
    a.order === b.order &&
    a.isActive === b.isActive &&
    a.status === b.status &&
    a.countdown.band === b.countdown.band &&
    a.countdown.minutesLeft === b.countdown.minutesLeft &&
    a.checkError === b.checkError &&
    a.checking === b.checking
  );
}

const sameList = (a: readonly AccountView[], b: readonly AccountView[]): boolean =>
  a.length === b.length && a.every((view, i) => view === b[i]);

const valuesOf = (secrets: SourceSecrets): string[] =>
  [secrets.username, secrets.password, secrets.mac, secrets.token].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  );

export function createAccountState(deps: AccountStateDeps): AccountState {
  const { clock, pacer } = deps;
  const records = new Map<AccountId, Account>();
  let opened: Opened | null = null;
  const accounts = writable<readonly AccountView[]>([], sameList);
  const active = writable<ActiveSession | null>(null);
  /** The last views, kept while equal. */
  const views = new Map<AccountId, AccountView>();
  let tick: Unsubscribe | undefined;
  let disposed = false;
  let queue: Promise<unknown> = Promise.resolve();
  const saved = new Map<AccountId, readonly string[]>();
  const typed = new Set<string>();
  const replacedAt = new Map<AccountId, number>();

  function serverNow(account: Account): number {
    return pacer.serverNow(account.id) ?? clock.now() + (account.status.clockOffsetMs ?? 0);
  }

  function viewOf(account: Account): AccountView {
    const next: AccountView = {
      id: account.id,
      sourceType: account.sourceType,
      nickname: maskNickname(account.nickname, account.sourceKey, saved.get(account.id)),
      maskedHost: maskHost(account.sourceKey),
      order: account.order,
      isActive: opened?.id === account.id,
      status: account.status,
      countdown: countdownOf(account.status, serverNow(account)),
      checkError: pacer.error(account.id),
      checking: pacer.checking(account.id),
    };
    const previous = views.get(account.id);
    if (previous !== undefined && sameView(previous, next)) return previous;
    views.set(account.id, next);
    return next;
  }

  function activeOf(): ActiveSession | null {
    const account = opened === null ? undefined : records.get(opened.id);
    if (opened === null || account === undefined) return null;
    const view = viewOf(account);
    const previous = active.get();
    // The same view, library and source: the same object, so its listeners aren't called.
    if (
      previous !== null &&
      previous.id === view.id &&
      sameView(previous, view) &&
      previous.libraryKey === account.libraryKey &&
      previous.capabilities === opened.capabilities
    ) {
      return previous;
    }
    return { ...view, libraryKey: account.libraryKey, capabilities: opened.capabilities };
  }

  /** The timer for the soonest minute change of any countdown. */
  function armTick(): void {
    tick?.();
    tick = undefined;
    if (disposed) return;
    let soonest: number | null = null;
    for (const account of records.values()) {
      const wait = nextMinuteIn(account.status, serverNow(account));
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    tick = clock.after(Math.max(soonest, MIN_TICK_MS), () => {
      tick = undefined;
      publish();
    });
  }

  function publish(): void {
    const list = [...records.values()].sort(byOrder);
    for (const id of views.keys()) if (!records.has(id)) views.delete(id);
    accounts.set(list.map(viewOf));
    active.set(activeOf());
    armTick();
  }

  function pushSecrets(): void {
    if (deps.setSecrets === undefined) return;
    const all = new Set<string>(typed);
    for (const values of saved.values()) for (const value of values) all.add(value);
    deps.setSecrets([...all]);
  }

  return {
    accounts,
    active,
    list: () => [...records.values()].sort(byOrder),
    get: (id) => records.get(id),
    keep(account) {
      records.set(account.id, account);
    },
    drop(id) {
      records.delete(id);
      if (opened?.id === id) opened = null;
    },
    activeId: () => opened?.id ?? null,
    setActive(next) {
      opened = next;
    },
    serverNow,
    publish,
    serial<T>(run: () => Promise<T>): Promise<T> {
      const next = queue.then(() => run());
      queue = next.catch(() => undefined);
      return next;
    },
    noteSaved(id, secrets) {
      if (secrets === undefined) saved.delete(id);
      else saved.set(id, valuesOf(secrets));
      pushSecrets();
    },
    noteTyped(secrets) {
      const before = typed.size;
      for (const value of valuesOf(secrets)) typed.add(value);
      if (typed.size !== before) pushSecrets();
    },
    noteReplaced(id) {
      replacedAt.set(id, clock.monotonic());
    },
    replacedSince: (id, at) => (replacedAt.get(id) ?? -1) >= at,
    dispose() {
      disposed = true;
      tick?.();
      tick = undefined;
    },
  };
}
