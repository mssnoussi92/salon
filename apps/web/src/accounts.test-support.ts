// Helpers for the root's account tests (WSK-02), imported by tests only. Placeholders only
// (AGENTS.md rule 2): provider.example, USER / PASS. The library is the real `salon-library` on
// CORE-07b's in-memory StorageFactory; the DataClient and the controller are stand-ins that write
// what they were asked to `events`, in order.
import { createLogger, type AppLogger, type BootStorage } from '@salon/core/app';
import type { CatalogueRepository, DataClient, OpenSessionRequest } from '@salon/core/data';
import { fail, type AccountId, type AccountStatus, type AppError } from '@salon/core/domain';
import {
  writable,
  type Clock,
  type PlaybackController,
  type PlaybackState,
  type SourceCapabilities,
  type WritableStore,
} from '@salon/core/ports';
import type { AccountSession, CheckResult, LoginFields } from '@salon/ui';
import {
  createMemoryStorage,
  type MemoryStorage,
} from '../../../packages/core/src/data/memory-storage.test-support.ts';
import {
  openAccountStorage,
  startAccounts,
  type AccountStorage,
  type StartedAccounts,
} from './accounts.ts';
import { createRedactor, createSavedSession, type Redactor } from './session.ts';

export { createMemoryStorage, type MemoryStorage };

export const SERVER = 'http://provider.example:8080';
export const FIELDS = { server: SERVER, username: 'USER', password: 'PASS' } as const;
/** 2026-12-10, noon UTC. */
export const NOW = Date.UTC(2026, 11, 10, 12);
export const DAY = 24 * 60 * 60 * 1000;

/** An active account with no expiry, as the check answers by default. */
export const ACTIVE: AccountStatus = { state: 'active', checkedAt: NOW, expiresAt: null };

const CAPABILITIES: SourceCapabilities = {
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

interface TestClock extends Clock {
  /** Moves both clocks and runs the timers that fall due. */
  advance(ms: number): void;
}

function testClock(start = NOW): TestClock {
  let wall = start;
  let mono = 0;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => wall,
    monotonic: () => mono,
    after(ms, fn) {
      const timer = { at: mono + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      wall += ms;
      mono += ms;
      const due = timers.filter((t) => t.at <= mono);
      timers = timers.filter((t) => t.at > mono);
      for (const timer of due) timer.fn();
    },
  };
}

type SessionHalf = Pick<
  DataClient,
  'openSession' | 'closeSession' | 'checkDraft' | 'checkAccount' | 'catalogue'
>;

/**
 * The DataClient's session half. `events`: `open:<id>`, `close:<id>`, `check:draft`,
 * `check:<id>`, `clear:<id>:<scope>`.
 */
export interface FakeData extends SessionHalf {
  readonly events: string[];
  /** The sessions open now, with what opened them. */
  readonly open: Map<AccountId, OpenSessionRequest>;
  /** What the next checks answer, or reject with. */
  answer: AccountStatus | Error;
  /** The next opens reject with it. */
  openFailure: Error | null;
}

function fakeData(events: string[] = []): FakeData {
  const open = new Map<AccountId, OpenSessionRequest>();
  const checked = (signal?: AbortSignal): Promise<AccountStatus> => {
    if (signal?.aborted === true) return Promise.reject(fail('UNKNOWN', 'check-account'));
    return data.answer instanceof Error
      ? Promise.reject(data.answer)
      : Promise.resolve(data.answer);
  };
  const data: FakeData = {
    events,
    open,
    answer: ACTIVE,
    openFailure: null,
    openSession(request) {
      events.push(`open:${request.accountId}`);
      if (data.openFailure !== null) return Promise.reject(data.openFailure);
      open.set(request.accountId, request);
      return Promise.resolve(CAPABILITIES);
    },
    closeSession(id) {
      events.push(`close:${id}`);
      open.delete(id);
      return Promise.resolve();
    },
    checkDraft(_type, _config, _secrets, signal) {
      events.push('check:draft');
      return checked(signal);
    },
    checkAccount(id, signal) {
      if (!open.has(id)) return Promise.reject(fail('UNKNOWN', 'check-account'));
      events.push(`check:${id}`);
      return checked(signal);
    },
    catalogue(id): CatalogueRepository {
      const closed = () => Promise.reject(fail('UNKNOWN', 'load-categories'));
      return {
        categories: closed,
        items: closed,
        movieDetail: closed,
        seriesDetail: closed,
        nowNext: closed,
        onRevalidated: () => () => undefined,
        clear(scope) {
          if (!open.has(id)) return Promise.reject(fail('UNKNOWN', 'clear-cache'));
          events.push(`clear:${id}:${scope}`);
          return Promise.resolve();
        },
      };
    },
  };
  return data;
}

/** The controller's state and `stop`, which goes back to idle and writes `stop:<reason>`. */
interface FakePlayback extends Pick<PlaybackController, 'state' | 'stop'> {
  readonly state: WritableStore<PlaybackState>;
}

function fakePlayback(events: string[]): FakePlayback {
  const state = writable<PlaybackState>({ s: 'idle' });
  return {
    state,
    stop(reason) {
      events.push(`stop:${reason}`);
      state.set({ s: 'idle' });
      return Promise.resolve();
    },
  };
}

/** `localStorage` as a Map; `broken` makes every call throw (storage switched off). */
interface MemoryBoot extends BootStorage {
  readonly items: Map<string, string>;
  broken: boolean;
}

function memoryBoot(): MemoryBoot {
  const items = new Map<string, string>();
  const boot: MemoryBoot = {
    items,
    broken: false,
    getItem(key) {
      if (boot.broken) throw new Error('storage switched off');
      return items.get(key) ?? null;
    },
    setItem(key, value) {
      if (boot.broken) throw new Error('storage switched off');
      items.set(key, value);
    },
    removeItem(key) {
      if (boot.broken) throw new Error('storage switched off');
      items.delete(key);
    },
  };
  return boot;
}

/** One device: its storage, its `localStorage` and its clock, kept across starts (reloads). */
export interface Device {
  readonly memory: MemoryStorage;
  readonly boot: MemoryBoot;
  readonly clock: TestClock;
}

export function device(): Device {
  return { memory: createMemoryStorage(), boot: memoryBoot(), clock: testClock() };
}

/** One start of the app's account half on `on`, as the root runs it. */
export interface Started {
  readonly data: FakeData;
  readonly playback: FakePlayback;
  readonly log: AppLogger;
  readonly events: string[];
  /** Undefined when `salon-library` didn't open; then `accounts` is too. */
  readonly stored: AccountStorage | undefined;
  readonly accounts: StartedAccounts | undefined;
  /** The root's one redactor: the services' list and what the login read. */
  readonly redactor: Redactor;
  /** Every list the logger was given to redact. */
  readonly secrets: (readonly string[])[];
}

let bytes = 0;

export async function startOn(
  on: Device,
  prepare: (data: FakeData) => void = () => undefined,
): Promise<Started> {
  const events: string[] = [];
  const data = fakeData(events);
  prepare(data);
  const playback = fakePlayback(events);
  const log = createLogger({ thread: 'main', clock: on.clock });
  const secrets: (readonly string[])[] = [];
  const redactor = createRedactor({
    setSecrets(values) {
      secrets.push(values);
      log.setSecrets(values);
    },
  });
  const randomBytes = (): Uint8Array => {
    bytes += 1;
    return new Uint8Array(16).fill(bytes % 256);
  };
  const stored = await openAccountStorage({
    storage: on.memory,
    boot: on.boot,
    clock: on.clock,
    log,
    randomBytes,
  });
  const accounts =
    stored === undefined
      ? undefined
      : await startAccounts(stored, {
          data,
          playback,
          clock: on.clock,
          log,
          randomBytes,
          setSecrets: (values) => redactor.accounts(values),
        });
  return { data, playback, log, events, stored, accounts, redactor, secrets };
}

/** The login's session over a start's services, as the root makes it. */
export function savedSession(started: Started, clock: Clock) {
  if (started.accounts === undefined) throw new Error('no library');
  return createSavedSession({
    session: started.accounts.services.session,
    accounts: started.accounts.services.accounts,
    clock,
    log: started.log,
    redactor: started.redactor,
    problem: started.accounts.problem,
    ...(started.stored === undefined
      ? {}
      : {
          settings: started.stored.db,
          details: { db: started.stored.db, secrets: started.stored.secrets },
        }),
  });
}

/** The form's login as its check card ends it, in one: signed in, or why not. */
export type SignedIn =
  | { readonly kind: 'signed-in' }
  | Extract<CheckResult, { kind: 'invalid' }>
  | { readonly kind: 'failed'; readonly error: AppError };

/**
 * The form's whole login (US-02, US-04): the check, then the card's Save account with the nickname
 * it offers. A refused check isn't saved, whatever it offers to Save anyway.
 */
export async function signIn(
  session: Pick<AccountSession, 'check'>,
  fields: LoginFields,
  signal: AbortSignal = new AbortController().signal,
): Promise<SignedIn> {
  const checked = await session.check(fields, signal);
  if (checked.kind === 'invalid') return checked;
  if (checked.kind === 'failed') return { kind: 'failed', error: checked.error };
  const saved = await checked.account.save(checked.account.nickname);
  return saved.kind === 'saved' ? { kind: 'signed-in' } : saved;
}

/** Every record of every `salon-library` store, by store. */
export function libraryRows(memory: MemoryStorage): Record<string, unknown[]> {
  const stores = [
    'meta',
    'accounts',
    'secrets',
    'favourites',
    'progress',
    'categoryPrefs',
    'sourcePrefs',
    'itemPrefs',
    'settings',
    'capabilityMemo',
  ];
  return Object.fromEntries(stores.map((store) => [store, memory.rows('salon-library', store)]));
}
