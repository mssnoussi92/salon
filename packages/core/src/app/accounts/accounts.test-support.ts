// Helpers for the account services' tests (CORE-11a), imported by tests only. Placeholders only
// (AGENTS.md rule 2). The services run over the real `salon-library` (CORE-08) on CORE-07b's
// in-memory StorageFactory, CORE-08's SecretStore, a DataClient the test answers, a playback
// that records its stops, and the test clock.
import { NOW, category } from '../../data/catalogue.test-support.ts';
import type { CatalogueRepository, DataClient, OpenSessionRequest } from '../../data/index.ts';
import {
  fail,
  type AccountId,
  type AccountStatus,
  type SourceSecrets,
} from '../../domain/index.ts';
import {
  writable,
  type Db,
  type PlaybackController,
  type PlaybackState,
  type ReleaseReason,
  type SourceCapabilities,
  type WritableStore,
} from '../../ports/index.ts';
import { openTestLibrary, type TestLibrary } from '../library/library.test-support.ts';
import { createLibrarySecretStore } from '../library/secret-store.ts';
// The service loads this part at the first change of an account, and a first `import()` needs real time.
// The tests wait in microtasks only, so it is loaded before they start (CHORE-BUDGET-3).
import './account-changes.ts';
import { createAccountServices, type AccountServices, type AccountServicesDeps } from './index.ts';
import type { AccountDraft, AccountService, SessionService } from './types.ts';

export { NOW };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const SERVER = 'http://provider.example:8080';
export const OTHER_SERVER = 'http://other.provider.example:8080';

/** What a check answers by default: active, three days left, the device clock right. */
export const ACTIVE: AccountStatus = {
  state: 'active',
  expiresAt: NOW + 3 * DAY,
  isTrial: true,
  maxConnections: 1,
  allowedFormats: ['m3u8', 'ts'],
  clockOffsetMs: 0,
  checkedAt: NOW,
};

export const CAPABILITIES: SourceCapabilities = {
  kinds: ['live', 'movie', 'series'],
  movieDetail: true,
  seriesDetail: true,
  nowNext: 'yes',
  fullEpg: 'none',
  catchup: false,
  accountStatus: true,
  liveFormats: ['m3u8', 'ts'],
  transport: 'browser',
  serverIndexable: true,
};

/** The form as typed, Xtream. */
export function form(server = SERVER, username = 'USER', password = 'PASS') {
  return { baseUrl: server, username, password };
}

/** A draft as `AccountService.draft` makes it. */
export function draftOf(service: AccountService, server = SERVER, password = 'PASS'): AccountDraft {
  const made = service.draft('xtream', form(server, 'USER', password));
  if (!made.ok) throw new Error('bad placeholder form');
  return made.value;
}

/** The last element (`Array.prototype.at` is ES2022, past the TS lib, 03 §1.3). */
export function lastOf<T>(list: readonly T[]): T | undefined {
  return list[list.length - 1];
}

/** A promise the test settles. */
export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** One account check as the fake DataClient received it. */
interface CheckCall {
  /** The account for `checkAccount`; undefined for `checkDraft`. */
  readonly id?: AccountId;
  readonly config?: unknown;
  readonly secrets?: SourceSecrets;
  readonly signal?: AbortSignal;
}

type Answer = (call: CheckCall) => Promise<AccountStatus>;

/** As the RPC does (data/api.ts): an aborted call rejects at once with AppFailure(UNKNOWN, op). */
function abortable(answer: Promise<AccountStatus>, signal?: AbortSignal): Promise<AccountStatus> {
  if (signal === undefined) return answer;
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(fail('UNKNOWN', 'check-account'));
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop);
    answer.then(resolve, reject);
  });
}

/**
 * The DataClient's session half: sessions by account, every call written to `events` in order
 * (`open:<id>`, `close:<id>`, `check:<id>`, `check:draft`, `clear:<id>:<scope>`).
 */
class FakeData implements Pick<
  DataClient,
  'openSession' | 'closeSession' | 'checkDraft' | 'checkAccount' | 'catalogue'
> {
  readonly open = new Map<AccountId, OpenSessionRequest>();
  readonly checks: CheckCall[] = [];
  /** What the next checks answer. */
  answer: Answer = () => Promise.resolve(ACTIVE);
  /** The next opens reject with it. */
  openFailure: Error | null = null;
  /** The next opens wait for it. */
  openGate: Promise<void> | null = null;
  /** The next clears reject with it. */
  clearFailure: Error | null = null;

  readonly events: string[];

  constructor(events: string[]) {
    this.events = events;
  }

  /** The next checks wait for the test. */
  hold(): Deferred<AccountStatus> {
    const held = deferred<AccountStatus>();
    this.answer = () => held.promise;
    return held;
  }

  async openSession(request: OpenSessionRequest): Promise<SourceCapabilities> {
    this.events.push(`open:${request.accountId}`);
    if (this.openGate !== null) await this.openGate;
    if (this.openFailure !== null) throw this.openFailure;
    this.open.set(request.accountId, request);
    return CAPABILITIES;
  }

  closeSession(accountId: AccountId): Promise<void> {
    this.events.push(`close:${accountId}`);
    this.open.delete(accountId);
    return Promise.resolve();
  }

  checkDraft(
    _type: string,
    config: unknown,
    secrets: SourceSecrets,
    signal?: AbortSignal,
  ): Promise<AccountStatus> {
    this.events.push('check:draft');
    const call: CheckCall = { config, secrets, ...(signal === undefined ? {} : { signal }) };
    this.checks.push(call);
    return abortable(this.answer(call), signal);
  }

  checkAccount(accountId: AccountId, signal?: AbortSignal): Promise<AccountStatus> {
    if (!this.open.has(accountId)) return Promise.reject(fail('UNKNOWN', 'check-account'));
    this.events.push(`check:${accountId}`);
    const call: CheckCall = { id: accountId, ...(signal === undefined ? {} : { signal }) };
    this.checks.push(call);
    return abortable(this.answer(call), signal);
  }

  catalogue(accountId: AccountId): CatalogueRepository {
    const closed = () => Promise.reject(fail('UNKNOWN', 'load-categories'));
    return {
      // The account's name as its only category: a screen can tell which account answered.
      categories: (kind) =>
        this.open.has(accountId)
          ? Promise.resolve({
              data: [category(kind, '1', accountId)],
              fetchedAt: NOW,
              stale: false,
              origin: 'cache',
            })
          : closed(),
      items: closed,
      movieDetail: closed,
      seriesDetail: closed,
      nowNext: closed,
      onRevalidated: () => () => undefined,
      clear: (scope) => {
        if (!this.open.has(accountId)) return Promise.reject(fail('UNKNOWN', 'clear-cache'));
        this.events.push(`clear:${accountId}:${scope}`);
        return this.clearFailure === null ? Promise.resolve() : Promise.reject(this.clearFailure);
      },
    };
  }
}

/** The PlaybackController's state and `stop`: a stop goes back to idle and is written to `events`. */
interface FakePlayback extends Pick<PlaybackController, 'state' | 'stop'> {
  readonly state: WritableStore<PlaybackState>;
}

function fakePlayback(events: string[]): FakePlayback {
  const state = writable<PlaybackState>({ s: 'idle' });
  return {
    state,
    stop(reason: ReleaseReason) {
      events.push(`stop:${reason}`);
      state.set({ s: 'idle' });
      return Promise.resolve();
    },
  };
}

/** A stream still held: the services pause their timer checks for it as for `playing` (OD-08). */
export const STREAMING: PlaybackState = { s: 'releasing', reason: 'zap' };

export interface TestAccounts extends TestLibrary {
  readonly data: FakeData;
  readonly playback: FakePlayback;
  readonly secretStore: ReturnType<typeof createLibrarySecretStore>;
  readonly session: SessionService;
  readonly accounts: AccountService;
  /** The services' session pool (CORE-19a) and the account its `active` hold opened. */
  readonly pool: AccountServices['pool'];
  readonly activeId: AccountServices['activeId'];
  /** The saved account records, as the pool reads them (CORE-19e's views read each library). */
  readonly account: AccountServices['account'];
  readonly replacedSince: AccountServices['replacedSince'];
  /** Loads the part with the account changes (CHORE-BUDGET-3). */
  readonly loadChanges: AccountServices['loadChanges'];
  /** What the companion said of an account's index (CORE-16). */
  readonly keepIndexRef: AccountServices['keepIndexRef'];
  readonly events: string[];
  /** Every `noteAccounts` call. */
  readonly noted: boolean[];
  /** Every list handed to the logger's `setSecrets`. */
  readonly redacted: (readonly string[])[];
}

/** Account services over a fresh library. `create` makes another pair over the same storage. */
export async function setupAccounts(
  library?: TestLibrary,
): Promise<TestAccounts & { readonly deps: AccountServicesDeps }> {
  const lib = library ?? (await openTestLibrary());
  const events: string[] = [];
  const data = new FakeData(events);
  const playback = fakePlayback(events);
  const secretStore = createLibrarySecretStore({ db: lib.db });
  const noted: boolean[] = [];
  const redacted: (readonly string[])[] = [];
  let next = 0;
  const deps: AccountServicesDeps = {
    data,
    db: lib.db,
    secrets: secretStore,
    playback,
    clock: lib.clock,
    log: lib.log,
    randomBytes: () => {
      next += 1;
      return Array.from({ length: 16 }, (_, i) => (i === 15 ? next : 0x0a));
    },
    canary: { noteAccounts: (present) => noted.push(present) },
    setSecrets: (values) => redacted.push(values),
  };
  const services = createAccountServices(deps);
  return {
    ...lib,
    data,
    playback,
    secretStore,
    ...services,
    events,
    noted,
    redacted,
    deps,
  };
}

/** Saves an account through the service (checked first, as the check card does) and returns its id. */
export async function saveAccount(
  t: TestAccounts,
  nickname = 'Example',
  server = SERVER,
): Promise<AccountId> {
  const draft = draftOf(t.accounts, server);
  const status = await t.accounts.validate(draft);
  return t.accounts.save(draft, status, nickname);
}

/** The Db with every write to `store` refused (a full disk, STORAGE_FULL); reads as they are. */
export function failingWrites(db: Db, store: string): Db {
  const refuse = (): Promise<never> => Promise.reject(fail('STORAGE_FULL', 'save-library'));
  return {
    get: (name, key) => db.get(name, key),
    query: (name, query) => db.query(name, query),
    put: (name, value) => (name === store ? refuse() : db.put(name, value)),
    delete: (name, key) => (name === store ? refuse() : db.delete(name, key)),
    clear: (name) => (name === store ? refuse() : db.clear(name)),
    tx: (stores, mode, fn) =>
      mode === 'readwrite' && stores.includes(store) ? refuse() : db.tx(stores, mode, fn),
    close: () => db.close(),
  };
}
