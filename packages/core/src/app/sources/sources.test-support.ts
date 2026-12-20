// Helpers for the session pool's and the play holds' specs (CORE-19a), imported by tests only.
// Placeholders only (AGENTS.md rule 2): provider.example, USER, PASS, "Example" nicknames. A
// DataClient whose sessions the test watches (every call written to `events`), a SecretStore and
// the saved account records in memory, the test clock and a recording logger.
import { RecordingLogger, testClock, type TestClock } from '../../data/catalogue.test-support.ts';
import type { DataClient, OpenSessionRequest } from '../../data/index.ts';
import {
  accountIdFromBytes,
  fail,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type Account,
  type AccountId,
  type SourceSecrets,
} from '../../domain/index.ts';
import type {
  PlaybackPrefs,
  PlaybackSource,
  PlayContext,
  PlayTarget,
  SecretStore,
} from '../../ports/index.ts';
import {
  ACTIVE,
  CAPABILITIES,
  deferred,
  type Deferred,
} from '../accounts/accounts.test-support.ts';
import { createSourceSessionPool } from './pool.ts';
import type { PoolLimits, SourceSessionPool } from './types.ts';

export { CAPABILITIES, deferred, type Deferred };

export const MINUTE = 60_000;
export const IDLE = 10 * MINUTE;

const SOURCE_KEY = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 });

/** Account `n` (1 to 9): its id, and a record on provider.example named "Example <n>". */
export function accountOf(n: number): Account {
  return {
    id: accountIdFromBytes(Array.from({ length: 16 }, (_, i) => (i === 15 ? n : 0x0b))),
    sourceType: 'xtream',
    nickname: `Example ${String(n)}`,
    config: { baseUrl: 'http://provider.example:8080' },
    sourceKey: SOURCE_KEY,
    libraryKey: libraryKeyOf(SOURCE_KEY),
    order: n,
    isActive: false,
    status: ACTIVE,
    createdAt: 0,
    updatedAt: 0,
  };
}

export const TARGET: PlayTarget = { kind: 'live', id: '101' };
export const PREFS: PlaybackPrefs = { liveFormat: 'm3u8' };

/** A live context of `accountId` (Channel 1), for the controller's states. */
export function contextOf(accountId: AccountId): PlayContext {
  return {
    accountId,
    item: { kind: 'live', id: '101', name: 'Channel 1', title: 'Channel 1', categoryIds: ['1'] },
    itemKey: itemKeyOf(libraryKeyOf(SOURCE_KEY), 'live', '101'),
  };
}

/**
 * The data runtime's session half, as the worker answers it: sessions by account, and a resolve
 * for an account with no open session rejects with UNKNOWN (CORE-07c). Calls are written to
 * `events` as `open:<n>`, `close:<n>`, `resolve:<n>`, `n` being the account's number; with
 * `answers` on, an open and a close that answer also write `opened:<n>` and `closed:<n>`.
 */
class FakeSessions implements Pick<DataClient, 'openSession' | 'closeSession' | 'resolvePlayback'> {
  readonly events: string[] = [];
  readonly open = new Map<AccountId, OpenSessionRequest>();
  /** The next opens wait for it. */
  gate: Promise<void> | null = null;
  /** The next closes wait for it before they answer. */
  closeGate: Promise<void> | null = null;
  /** The next opens reject with it. */
  failure: Error | null = null;
  /** Also writes when an open or a close answers, for the order of calls and answers. */
  answers = false;

  async openSession(request: OpenSessionRequest): Promise<typeof CAPABILITIES> {
    this.events.push(`open:${nameOf(request.accountId)}`);
    if (this.gate !== null) await this.gate;
    if (this.failure !== null) throw this.failure;
    this.open.set(request.accountId, request);
    if (this.answers) this.events.push(`opened:${nameOf(request.accountId)}`);
    return CAPABILITIES;
  }

  async closeSession(accountId: AccountId): Promise<void> {
    this.events.push(`close:${nameOf(accountId)}`);
    this.open.delete(accountId);
    if (this.closeGate !== null) await this.closeGate;
    if (this.answers) this.events.push(`closed:${nameOf(accountId)}`);
  }

  resolvePlayback(accountId: AccountId, target: PlayTarget): Promise<PlaybackSource> {
    if (!this.open.has(accountId)) return Promise.reject(fail('UNKNOWN', 'play'));
    this.events.push(`resolve:${nameOf(accountId)}`);
    return Promise.resolve({
      url: `http://provider.example:8080/live/USER/PASS/${target.id}.m3u8`,
      mode: 'live',
      container: 'm3u8',
    });
  }
}

/** The account's number in placeholders and events (the last byte of its id). */
export function nameOf(id: AccountId): string {
  return String(parseInt(id.slice(-2), 16));
}

export interface TestPool {
  readonly pool: SourceSessionPool;
  readonly data: FakeSessions;
  readonly events: string[];
  /** The saved records, by account. */
  readonly accounts: Map<AccountId, Account>;
  /** The stored secrets, by account. */
  readonly secrets: Map<AccountId, SourceSecrets>;
  /** How many times the SecretStore was read. */
  readonly reads: () => number;
  readonly clock: TestClock;
  readonly log: RecordingLogger;
  /** Account `n`'s id; accounts 1 to 9 are saved, with USER and PASS. */
  readonly id: (n: number) => AccountId;
}

export function setupPool(limits?: Partial<PoolLimits>): TestPool {
  const data = new FakeSessions();
  const accounts = new Map<AccountId, Account>();
  const secrets = new Map<AccountId, SourceSecrets>();
  for (let n = 1; n <= 9; n += 1) {
    const account = accountOf(n);
    accounts.set(account.id, account);
    secrets.set(account.id, { username: 'USER', password: 'PASS' });
  }
  let reads = 0;
  const store: Pick<SecretStore, 'get'> = {
    get(id) {
      reads += 1;
      return Promise.resolve(secrets.get(id));
    },
  };
  const clock = testClock();
  const log = new RecordingLogger();
  const pool = createSourceSessionPool({
    data,
    secrets: store,
    account: (id) => accounts.get(id),
    clock,
    log,
    ...(limits === undefined ? {} : { limits }),
  });
  return {
    pool,
    data,
    events: data.events,
    accounts,
    secrets,
    reads: () => reads,
    clock,
    log,
    id: (n) => accountOf(n).id,
  };
}

/** A promise the test settles, for an open it holds back. */
export function holdOpens(t: TestPool): Deferred<void> {
  const gate = deferred<void>();
  t.data.gate = gate.promise;
  return gate;
}

/** A promise the test settles, for a close whose answer it holds back. */
export function holdCloses(t: TestPool): Deferred<void> {
  const gate = deferred<void>();
  t.data.closeGate = gate.promise;
  return gate;
}
