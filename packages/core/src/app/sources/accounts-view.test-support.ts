// Helpers for the account chooser's view and AccountCatalogues specs (CORE-19e), imported by tests
// only. Placeholders only (AGENTS.md rule 2): provider.example, USER, PASS, "Example" nicknames.
// Saved accounts as SessionService shows them (each on its own host, or sharing one), a session
// whose switch the test watches, and a DataClient catalogue half whose repositories answer only
// while the account's session is open (as the worker does) and whose revalidations the test sends.
import { NOW, RecordingLogger, category } from '../../data/catalogue.test-support.ts';
import type { CatalogueRepository, DataClient, Revalidated } from '../../data/index.ts';
import {
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type Account,
  type AccountId,
  type AccountStatus,
  type ItemSummary,
  type OperationId,
} from '../../domain/index.ts';
import { writable, type WritableStore } from '../../ports/index.ts';
import { ACTIVE, DAY } from '../accounts/accounts.test-support.ts';
import { countdownOf } from '../accounts/countdown.ts';
import type { AccountView, SessionService } from '../accounts/types.ts';
import type { CatalogueService } from '../catalogue.ts';
import { accountOf, deferred, nameOf, type Deferred } from './sources.test-support.ts';

export { nameOf };

/** Expires in `ms` by the provider's clock (the device clock right). */
export const statusIn = (ms: number): AccountStatus => ({ ...ACTIVE, expiresAt: NOW + ms });
/** More than 7 days left: no header chip. */
export const LATER: AccountStatus = statusIn(30 * DAY);
export const NO_EXPIRY: AccountStatus = { ...ACTIVE, expiresAt: null };
export const UNKNOWN_STATUS: AccountStatus = { state: 'unknown', checkedAt: ACTIVE.checkedAt };
/** The provider says expired, whatever date it gave. */
export const EXPIRED: AccountStatus = { ...LATER, state: 'expired' };
export const BANNED: AccountStatus = { ...LATER, state: 'banned' };
export const DISABLED: AccountStatus = { ...LATER, state: 'disabled' };
/** The countdown ran out before any check said so (US-09 AC5). */
export const RAN_OUT: AccountStatus = statusIn(-1);

/**
 * Account `n`'s record on provider.example, on port `8080 + host`: accounts given one `host` share
 * a server, so a library (OD-11 item 3).
 */
export function recordOf(n: number, host = n): Account {
  const port = 8080 + host;
  const sourceKey = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port });
  return {
    ...accountOf(n),
    config: { baseUrl: `http://provider.example:${String(port)}` },
    sourceKey,
    libraryKey: libraryKeyOf(sourceKey),
    order: n,
  };
}

export interface Saved {
  readonly n: number;
  /** Default: its own server. */
  readonly host?: number;
  /** Default: Active with more than 7 days left. */
  readonly status?: AccountStatus;
}

/** The view of `account` as SessionService shows it, at NOW. */
export function viewOf(account: Account, status: AccountStatus, isActive: boolean): AccountView {
  return {
    id: account.id,
    sourceType: account.sourceType,
    nickname: account.nickname,
    maskedHost: 'http://pro•••:8080',
    order: account.order,
    isActive,
    status,
    countdown: countdownOf(status, NOW),
    checkError: null,
    checking: false,
  };
}

/** SessionService's half the view reads, its switch recorded as `activate:<n>`. */
export interface FakeSession extends Pick<SessionService, 'accounts' | 'activate'> {
  readonly accounts: WritableStore<readonly AccountView[]>;
  readonly records: Map<AccountId, Account>;
  readonly events: string[];
  /** The next switches reject with it. */
  failure: Error | null;
  /** Account `n`'s id. */
  id(n: number): AccountId;
  /** Saves the accounts in that order, the first one in use unless `inUse` says otherwise. */
  save(saved: readonly Saved[], inUse?: number | null): void;
  /** Gives account `n` another status (a check answered). */
  answer(n: number, status: AccountStatus): void;
}

export function fakeSession(): FakeSession {
  const accounts = writable<readonly AccountView[]>([]);
  const records = new Map<AccountId, Account>();
  const statuses = new Map<AccountId, AccountStatus>();
  const events: string[] = [];
  let inUse: AccountId | null = null;
  const publish = (): void => {
    accounts.set(
      [...records.values()]
        .sort((a, b) => a.order - b.order)
        .map((account) => viewOf(account, statuses.get(account.id) ?? LATER, account.id === inUse)),
    );
  };
  const session: FakeSession = {
    accounts,
    records,
    events,
    failure: null,
    id: (n) => accountOf(n).id,
    save(saved, first) {
      records.clear();
      statuses.clear();
      saved.forEach(({ n, host, status }, index) => {
        const account = { ...recordOf(n, host), order: index + 1 };
        records.set(account.id, account);
        statuses.set(account.id, status ?? LATER);
      });
      const chosen = first === undefined ? saved[0]?.n : first;
      inUse = chosen === undefined || chosen === null ? null : accountOf(chosen).id;
      publish();
    },
    answer(n, status) {
      statuses.set(accountOf(n).id, status);
      publish();
    },
    activate(id) {
      events.push(`activate:${nameOf(id)}`);
      if (session.failure !== null) return Promise.reject(session.failure);
      if (!records.has(id)) return Promise.reject(fail('UNKNOWN', 'switch-account'));
      inUse = id;
      publish();
      return Promise.resolve();
    },
  };
  return session;
}

/** The repository methods a test can tell apart, as written to `events`. */
type Method = 'categories' | 'items' | 'movieDetail' | 'seriesDetail' | 'nowNext';

/**
 * The DataClient's catalogue half: account `n`'s repository answers while `isOpen(n)` (its session
 * is open), else rejects with UNKNOWN, as the worker answers a closed session. Each call is written
 * to `events` as `call:<n>:<method>`; a category list holds one category named after the account.
 */
export class FakeCatalogues implements Pick<DataClient, 'catalogue'> {
  readonly listeners = new Map<AccountId, Set<(event: Revalidated) => void>>();
  /** The next answers wait for it. */
  gate: Promise<void> | null = null;
  /** The next calls reject with it (after the gate). */
  failure: Error | null = null;

  private readonly events: string[];
  private readonly isOpen: (id: AccountId) => boolean;

  constructor(events: string[], isOpen: (id: AccountId) => boolean) {
    this.events = events;
    this.isOpen = isOpen;
  }

  /** Holds the next answers back until the test settles it. */
  hold(): Deferred<void> {
    const held = deferred<void>();
    this.gate = held.promise;
    return held;
  }

  /** Sends a revalidation to account `id`'s listeners. */
  revalidate(id: AccountId, event: Revalidated = CHANGED): void {
    for (const listener of [...(this.listeners.get(id) ?? [])]) listener(event);
  }

  /** How many listeners account `id`'s repository has. */
  listening(id: AccountId): number {
    return this.listeners.get(id)?.size ?? 0;
  }

  catalogue(accountId: AccountId): CatalogueRepository {
    const answer = async <T>(method: Method, op: OperationId, value: T): Promise<T> => {
      this.events.push(`call:${nameOf(accountId)}:${method}`);
      if (this.gate !== null) await this.gate;
      if (!this.isOpen(accountId)) throw fail('UNKNOWN', op);
      if (this.failure !== null) throw this.failure;
      return value;
    };
    const cached = <T>(data: T) => ({
      data,
      fetchedAt: NOW,
      stale: false,
      origin: 'cache' as const,
    });
    const film: ItemSummary = {
      kind: 'movie',
      id: '1',
      name: 'Film',
      title: 'Film',
      categoryIds: [],
    };
    return {
      categories: (kind) =>
        answer('categories', 'load-categories', cached([category(kind, '1', nameOf(accountId))])),
      items: () => answer('items', 'load-category', cached([film])),
      movieDetail: (id) =>
        answer('movieDetail', 'load-detail', cached({ id, summary: film, tags: [] })),
      seriesDetail: (id) =>
        answer(
          'seriesDetail',
          'load-detail',
          cached({ id, seasons: [], episodes: [], fetchedAt: NOW }),
        ),
      nowNext: () => answer('nowNext', 'load-epg', new Map()),
      onRevalidated: (listener) => {
        const set = this.listeners.get(accountId) ?? new Set();
        set.add(listener);
        this.listeners.set(accountId, set);
        return () => {
          set.delete(listener);
        };
      },
      clear: () => Promise.reject(fail('UNKNOWN', 'clear-cache')),
    };
  }
}

/** A list changed behind the screen. */
export const CHANGED: Revalidated = { ref: { store: 'categories', kind: 'live' }, changed: true };

/**
 * The account in use's CatalogueService as AccountCatalogues sees it: each call written to `events`
 * as `service:<method>`, answered with a category named `in use`.
 */
export function fakeService(events: string[]): CatalogueService {
  const cached = <T>(data: T) => ({ data, fetchedAt: NOW, stale: false, origin: 'cache' as const });
  const record = <T>(method: Method, value: T): Promise<T> => {
    events.push(`service:${method}`);
    return Promise.resolve(value);
  };
  return {
    categories: (kind) => record('categories', cached([category(kind, '1', 'in use')])),
    items: () => record('items', cached([])),
    movieDetail: () => Promise.reject(fail('UNKNOWN', 'load-detail')),
    seriesDetail: () => Promise.reject(fail('UNKNOWN', 'load-detail')),
    nowNext: () => record('nowNext', new Map()),
    onRevalidated: () => {
      events.push('service:onRevalidated');
      return () => undefined;
    },
  };
}

/** Every line a logger wrote, as one string: what a log must never hold is looked for in it. */
export const logged = (log: RecordingLogger): string => JSON.stringify(log.lines);
