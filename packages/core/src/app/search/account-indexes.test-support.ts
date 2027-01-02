// The accounts' indexes over a companion the test drives (CORE-16), imported by tests only. Its
// states and its limits are those of the real one (server/companion/src/modules/search-index/rules.ts,
// builds.ts): one build at a time, `ready` within 6 h, five minutes of rest from the moment a build
// has ended badly. server/companion/dev/account-indexes.test.ts runs the same service on the real one.
import { NOW, RecordingLogger } from '../../data/catalogue.test-support.ts';
import {
  AppFailure,
  fail,
  parseIndexId,
  type Account,
  type AccountId,
  type AccountStatus,
  type AppError,
  type ErrorCode,
  type IndexId,
  type SourceSecrets,
} from '../../domain/index.ts';
import {
  writable,
  type CompanionClient,
  type IndexStatus,
  type PlaybackState,
  type ServerCapabilities,
} from '../../ports/index.ts';
import { ACTIVE, STREAMING } from '../accounts/accounts.test-support.ts';
import { createFakeClock, type FakeClock } from '../playback/testing/fake-clock.ts';
import { nameOf, recordOf, viewOf } from '../sources/accounts-view.test-support.ts';
import { createAccountIndexes } from './account-indexes.ts';
import type { AccountIndexesDeps, IndexRef, SearchLimits } from './types.ts';

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
/** The companion's own (rules.ts there). */
const [REST_MS, REUSE_MS] = [5 * MINUTE, 6 * HOUR];
const RETRY_AFTER_MS = 15 * SECOND;
/** `INDEX_CALL_TIMEOUT_MS` of index-calls.ts. */
const CALL_TIMEOUT_MS = 10 * SECOND;

export const PLAYING = STREAMING;
export const IDLE: PlaybackState = { s: 'idle' };

/** Account `n`'s index: the same login gives the same one. */
export const indexOf = (n: number): IndexId => parseIndexId(String(n).padStart(32, '0')) as IndexId;

const capabilitiesWith = (searchIndex: boolean): ServerCapabilities => ({
  apiVersion: 1,
  buildId: 'test',
  serverTime: NOW,
  features: {
    handoff: true,
    searchIndex,
    titles: false,
    salonTitles: false,
    titleOrigins: false,
    people: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: {},
});
/** What it says once it has the search (CMP-03b), and what it says today. */
export const SEARCHES = capabilitiesWith(true);
export const DOES_NOT_SEARCH = capabilitiesWith(false);

type Calls = Pick<CompanionClient['index'], 'ensure' | 'status' | 'cancel'>;

/** An answer of the companion, or its refusal. */
type Answer<T> =
  { readonly value: T } | { readonly status: number; readonly retryAfterMs?: number };

class FakeCompanion implements Calls {
  /** `ensure 1`, `status 1`, `cancel 1`, as they were sent. */
  readonly calls: { readonly what: string; readonly at: number }[] = [];
  /** The logins of the `ensure` calls. */
  readonly logins: SourceSecrets[] = [];
  /** Builds started, by account. */
  readonly started: number[] = [];
  /** A build's way there, and its answer's way back. */
  tripMs = 5;
  buildMs = MINUTE;
  /** A worker that is ended is gone this much later, and the rest begins. */
  stopMs = 40;
  /** Accounts whose provider refuses the build, after a second. */
  readonly refusals = new Map<number, ErrorCode>();
  /** Nobody is there: each call ends after 10 s. */
  isAway = false;
  /** It hears and does what it is asked, and its answers don't arrive. */
  losesAnswers = false;
  /** It isn't reached, and this is what the call ends with: a 502 of the server before it, offline. */
  notReached: AppError | undefined;
  readonly files = new Map<IndexId, number>();
  /** Files of format 1 (US-64): they answer the search and no filter, and are never fresh. */
  readonly withoutFilters = new Set<IndexId>();
  /**
   * It keeps each server's day (US-72 PR 6d): account to the account whose server it is on. Undefined: a
   * companion of before, which doesn't know `onceADay`.
   */
  serverOf: ((n: number) => number) | undefined;
  /** When each server's day was used, on the disk: a restart leaves it. */
  readonly days = new Map<number, number>();
  /** The accounts whose build nobody asked for. */
  readonly onceADay: number[] = [];
  running: { readonly indexId: IndexId; readonly end: (error?: ErrorCode) => void } | undefined;
  mostAtOnce = 0;
  private atOnce = 0;
  private readonly ends = new Map<IndexId, { readonly at: number; readonly error?: ErrorCode }>();
  private readonly time: FakeClock;

  constructor(time: FakeClock) {
    this.time = time;
  }

  /** What was called, without the questions how it goes. */
  get asked(): string[] {
    return this.calls.map(({ what }) => what).filter((what) => !what.startsWith('status'));
  }

  /** It starts again: only the files are left. */
  restart(): void {
    this.running?.end();
    this.running = undefined;
    this.ends.clear();
  }

  ensure({ secrets, onceADay }: Parameters<Calls['ensure']>[0]): Promise<IndexStatus> {
    this.logins.push(secrets);
    const n = Number(secrets.username?.slice('USER'.length));
    if (onceADay === true) this.onceADay.push(n);
    return this.call(`ensure ${String(n)}`, (): Answer<IndexStatus> => {
      const indexId = indexOf(n);
      const builtAt = this.files.get(indexId);
      const now = this.time.clock.now();
      const isFresh =
        builtAt !== undefined && now - builtAt < REUSE_MS && !this.withoutFilters.has(indexId);
      if (this.running?.indexId !== indexId && !isFresh && !this.rests(indexId)) {
        const server = this.serverOf?.(n);
        if (onceADay === true && server !== undefined) {
          const left = (this.days.get(server) ?? -Infinity) + 24 * HOUR - now;
          if (left > 0) return { status: 409, retryAfterMs: left };
        }
        if (this.running !== undefined) return { status: 503, retryAfterMs: RETRY_AFTER_MS };
        if (onceADay === true && server !== undefined) this.days.set(server, now);
        this.start(n);
      }
      return this.stateOf(indexId);
    });
  }

  status(indexId: IndexId): Promise<IndexStatus> {
    return this.call(`status ${numberOf(indexId)}`, () => this.stateOf(indexId));
  }

  cancel(indexId: IndexId): Promise<void> {
    return this.call(`cancel ${numberOf(indexId)}`, async (): Promise<Answer<void>> => {
      if (this.running?.indexId === indexId) {
        await this.wait(this.stopMs);
        this.running.end();
      }
      return { value: undefined };
    });
  }

  private start(n: number): void {
    const indexId = indexOf(n);
    this.started.push(n);
    const refusal = this.refusals.get(n);
    const done = this.time.clock.after(refusal === undefined ? this.buildMs : SECOND, () => {
      if (refusal !== undefined) {
        this.running?.end(refusal);
        return;
      }
      this.running = undefined;
      this.files.set(indexId, this.time.clock.now());
      const server = this.serverOf?.(n);
      if (server !== undefined) this.days.set(server, this.time.clock.now());
      this.withoutFilters.delete(indexId);
    });
    this.running = {
      indexId,
      end: (error) => {
        done();
        this.running = undefined;
        const at = this.time.clock.now();
        this.ends.set(indexId, { at, ...(error === undefined ? {} : { error }) });
      },
    };
  }

  private rests(indexId: IndexId): boolean {
    const end = this.ends.get(indexId);
    return end !== undefined && this.time.clock.now() - end.at < REST_MS;
  }

  private stateOf(indexId: IndexId): Answer<IndexStatus> {
    const builtAt = this.files.get(indexId);
    const last = builtAt === undefined ? {} : { builtAt };
    if (this.running?.indexId === indexId) {
      return { value: { indexId, state: 'building', step: 'movie', ...last } };
    }
    if (this.rests(indexId)) {
      const error = this.ends.get(indexId)?.error;
      const why = error === undefined ? {} : { error };
      return { value: { indexId, state: 'failed', ...why, ...last } };
    }
    return builtAt === undefined
      ? { status: 404 }
      : { value: { indexId, state: 'ready', builtAt } };
  }

  private wait(ms: number): Promise<void> {
    return new Promise((done) => {
      this.time.clock.after(ms, done);
    });
  }

  private async call<T>(what: string, work: () => Answer<T> | Promise<Answer<T>>): Promise<T> {
    this.calls.push({ what, at: this.time.time() });
    if (!what.startsWith('cancel')) {
      this.atOnce += 1;
      this.mostAtOnce = Math.max(this.mostAtOnce, this.atOnce);
    }
    try {
      await this.wait(this.tripMs);
      if (this.notReached !== undefined) throw new AppFailure(this.notReached);
      const answer = this.isAway ? undefined : await work();
      if (answer === undefined || this.losesAnswers) {
        await this.wait(CALL_TIMEOUT_MS - this.tripMs);
        throw fail('COMPANION_UNAVAILABLE', 'search', { details: 'timeout' });
      }
      await this.wait(this.tripMs);
      if ('value' in answer) return answer.value;
      const { status: httpStatus, retryAfterMs } = answer;
      const later = retryAfterMs === undefined ? {} : { retryAfterMs };
      throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus, ...later });
    } finally {
      if (!what.startsWith('cancel')) this.atOnce -= 1;
    }
  }
}

const numberOf = (indexId: IndexId): string => String(Number(indexId));

export const id = (n: number): AccountId => recordOf(n).id;

interface Options {
  /** 1 is in use. Each on its own server, with the login USER<n>. */
  readonly accounts?: readonly number[];
  readonly capabilities?: ServerCapabilities | null;
  readonly limits?: Partial<SearchLimits>;
  readonly keep?: AccountIndexesDeps['keep'];
}

/** The service over the fake companion, the saved accounts, a playback and a clock. */
export function setupIndexes(o: Options = {}) {
  const time = createFakeClock(NOW);
  const companion = new FakeCompanion(time);
  const log = new RecordingLogger();
  const records = new Map<AccountId, Account>();
  const statuses = new Map<AccountId, AccountStatus>();
  const secrets = new Map<AccountId, SourceSecrets>();
  const accounts = writable<ReturnType<typeof viewOf>[]>([]);
  const publish = (): void => {
    const saved = [...records.values()];
    accounts.set(
      saved.map((account, at) => viewOf(account, statuses.get(account.id) ?? ACTIVE, at === 0)),
    );
  };
  const save = (n: number): void => {
    records.set(id(n), recordOf(n));
    secrets.set(id(n), { username: `USER${String(n)}`, password: `PASS${String(n)}` });
  };
  for (const n of o.accounts ?? [1, 2, 3]) save(n);
  publish();
  const capabilities = writable<ServerCapabilities | null>(
    o.capabilities === undefined ? SEARCHES : o.capabilities,
  );
  /** When `/capabilities` was asked, and what the next answers are, 2 s later. */
  const whether: { readonly at: number[]; says: ServerCapabilities | null; atOnce: number } = {
    at: [],
    says: null,
    atOnce: 0,
  };
  const playback = writable<PlaybackState>(IDLE);
  /** Whose login was read. */
  const read: string[] = [];
  /** What was written, `null` for a reference taken away. */
  const kept: [string, IndexRef | null][] = [];
  /** The login's way from the store. */
  const store = { ms: 0 };
  const indexes = createAccountIndexes({
    index: companion,
    capabilities,
    askCapabilities: () => {
      whether.at.push(time.time());
      whether.atOnce += 1;
      return new Promise<void>((done) => {
        time.clock.after(2 * SECOND, () => {
          whether.atOnce -= 1;
          capabilities.set(whether.says);
          done();
        });
      });
    },
    accounts,
    account: (one) => records.get(one),
    keep:
      o.keep ??
      ((one, ref) => {
        kept.push([nameOf(one), ref]);
        const next: { -readonly [K in keyof Account]: Account[K] } = {
          ...(records.get(one) ?? recordOf(9)),
        };
        if (ref === null) delete next.indexRef;
        else next.indexRef = ref;
        records.set(one, next);
        return Promise.resolve();
      }),
    secrets: {
      async get(one) {
        read.push(nameOf(one));
        if (store.ms > 0) {
          await new Promise<void>((done) => {
            time.clock.after(store.ms, done);
          });
        }
        return secrets.get(one);
      },
    },
    playback,
    clock: time.clock,
    log,
    ...(o.limits === undefined ? {} : { limits: o.limits }),
  });
  return {
    accounts,
    account: (one: AccountId) => records.get(one),
    indexes,
    companion,
    time,
    log,
    playback,
    capabilities,
    whether,
    records,
    secrets,
    read,
    kept,
    store,
    /** Its index is there, built so long ago. */
    built(n: number, msAgo: number): void {
      const ref = { indexId: indexOf(n), builtAt: NOW - msAgo };
      records.set(id(n), { ...recordOf(n), indexRef: ref });
      companion.files.set(ref.indexId, ref.builtAt);
    },
    status(n: number, status: AccountStatus): void {
      statuses.set(id(n), status);
      publish();
    },
    add(n: number): void {
      save(n);
      publish();
    },
    remove(n: number): void {
      records.delete(id(n));
      secrets.delete(id(n));
      publish();
    },
    /** `waiting`, `running`, … of each account of the plan. */
    phases: (): string[] => indexes.plan.get().map(({ phase }) => phase.at),
  };
}
