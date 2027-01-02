// Specifications of other sources in the player (ADR-0020 §3, §6; PLY-28). The design PR
// ADR-0020-SOURCES checked the setting, the trigger tables and the limits; PLY-28 turns every
// `it.todo` into a test, IDs kept, on the controller's spec harness (testing/spec.ts: fake engines,
// a fake clock, `maxOpen ≤ 1`, no URL or secret in a log line or a store value, no timer left after
// each spec), a fake finder (CORE-19c builds the real one), an in-memory Db and the accounts as a
// store. D2 and E5 run over the real `PlayHolds` and the pool's test support (CORE-19a); D3 and
// A9d over the real classifier. Placeholders only (AGENTS.md rule 2).
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import {
  ERROR_CODES,
  accountIdFromBytes,
  appError,
  fail,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  splitItemKey,
  type AccountId,
  type AppError,
  type Episode,
  type ErrorCode,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
  type Programme,
  type ProgressInput,
  type SeriesDetail,
} from '../../domain/index.ts';
import { RecordingLogger } from '../../data/catalogue.test-support.ts';
import type { MatchLevel } from '../../domain/matching/types.ts';
import {
  writable,
  type Db,
  type ExternalKind,
  type PlaybackController,
  type PlayContext,
  type ReadableStore,
  type WritableStore,
  type ZapEntry,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { itemSnapshotOf } from '../library/snapshot.ts';
import { copiesInOrder } from '../sources/cards/best.ts';
import { createCardCopies } from '../sources/cards/card-copies.ts';
import { createCardMemory } from '../sources/cards/card-memory.ts';
import { episodeOf, fakeSeriesLists } from '../sources/cards/cards.test-support.ts';
import { createCardEpisodes } from '../sources/cards/episodes.ts';
import type { CopyChoice, TitleCard } from '../sources/cards/types.ts';
import { episodeCopy } from '../sources/episode-item.ts';
import { createPlayHolds } from '../sources/play-holds.ts';
import { IDLE, setupPool, type TestPool } from '../sources/sources.test-support.ts';
import { createTurns } from '../sources/turns.ts';
import type {
  AccountItem,
  AccountSearch,
  FindOpts,
  FindOrigin,
  FindRun,
  SourceCandidate,
  SourceFinder,
} from '../sources/types.ts';
import { createFailureClassifier } from './classify.ts';
import { createNextEpisodes } from './next-episode.ts';
import {
  ACCOUNT_WIDE_FAILURES,
  DEFAULT_OTHER_SOURCES_MODE,
  FALLBACK_TRIGGERS,
  NEXT_COPY_TRIGGERS,
  OTHER_SOURCES_LIMITS,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  createOtherSources,
  lineOf,
  type FailedPlay,
  type OtherSources,
  type OtherSourcesDeps,
  type OtherSourcesHandle,
  type OtherSourcesMode,
  type OtherSourcesState,
  type RefuseStart,
} from './other-sources.ts';
import { createResumeSaver, progressInputOf } from './resume.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import {
  ACCOUNT,
  channel,
  channelList,
  episode,
  film,
  keyOf,
  liveContext,
  vodContext,
} from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { RECOVERY_WAITS_MS, type FailureClassifier } from './types.ts';
import { contextAt } from './zap.ts';

const specs = createSpecs();
const policies: OtherSourcesHandle[] = [];
afterEach(async () => {
  // The policies first: their timers run on the harness's clock, which the checks find empty.
  for (const policy of policies.splice(0)) policy.dispose();
  await specs.verify();
});

// ---------------------------------------------------------------------------------------------
// Placeholders: accounts, copies, the fake finder, the Db
// ---------------------------------------------------------------------------------------------

/** Account A is the harness's (its channels: fixtures.ts); B, C, D and E are other saved accounts. */
const A: AccountId = ACCOUNT;
const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const B = idOf(2);
const C = idOf(3);
const D = idOf(4);
const E = idOf(5);

/** Each account's library: a port of its own on provider.example, from its id's last byte. */
const libraryOfAccount = (id: AccountId): LibraryKey =>
  libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: 'provider.example',
      port: 9000 + parseInt(id.slice(-2), 16),
    }),
  );

const entries = channelList(4);
/** Account A's Channel `index + 1`, from its category of four (a fresh object each call). */
const ch = (index: number): PlayContext => liveContext(entries, index);

/** One account's view as SessionService gives it: Active, no expiry, in saved order `order`. */
function view(id: AccountId, order: number, extra: Partial<AccountView> = {}): AccountView {
  return {
    id,
    sourceType: 'xtream',
    nickname: `Example ${String(order)}`,
    maskedHost: 'http://pro•••:8080',
    order,
    isActive: order === 1,
    status: { state: 'active', checkedAt: 0 },
    countdown: { band: 'never', minutesLeft: null },
    checkError: null,
    checking: false,
    ...extra,
  };
}

const ABC = (): AccountView[] => [view(A, 1), view(B, 2), view(C, 3)];
const ABCD = (): AccountView[] => [...ABC(), view(D, 4)];

/** Account `account`'s copy number `n` of `item`, as the finder answers it. */
function copyOf(
  item: ItemSummary,
  account: AccountId,
  o: {
    readonly n?: number;
    readonly level?: MatchLevel;
    readonly langHint?: readonly LangTag[];
    readonly seriesId?: string;
  } = {},
): SourceCandidate {
  const id = `${item.id}-${account.slice(-1)}${String(o.n ?? 0)}`;
  const copy: ItemSummary = { ...item, id, name: `${item.name} HD`, title: `${item.title} HD` };
  return {
    accountId: account,
    item: copy,
    itemKey: itemKeyOf(libraryOfAccount(account), item.kind, id),
    level: o.level ?? 'exact',
    langHint: o.langHint ?? ['fr'],
    ...(o.seriesId === undefined ? {} : { seriesId: o.seriesId }),
  };
}

/** The candidate's item played from its own account, with no origin. */
const ownContext = (candidate: SourceCandidate): PlayContext => ({
  accountId: candidate.accountId,
  item: candidate.item,
  itemKey: candidate.itemKey,
  langHint: candidate.langHint,
});

/**
 * The finder as CORE-19c's interface answers: every saved account but the origin's and those in
 * `exclude`, in saved order; `first` stops at the first account with an exact candidate (the rest
 * `waiting`), `all` answers every account. Copies are given per origin item and account.
 */
class FakeFinder implements Pick<SourceFinder, 'find'> {
  readonly calls: { readonly origin: FindOrigin; readonly opts: FindOpts }[] = [];
  /** While true, each find's `done` waits for `releaseHeld()` (a slow lookup). */
  hold = false;
  private readonly copies = new Map<string, SourceCandidate[]>();
  private readonly rows = new Map<AccountId, AccountSearch>();
  private held: (() => void)[] = [];

  private readonly order: () => readonly AccountId[];

  constructor(order: () => readonly AccountId[]) {
    this.order = order;
  }

  /** Other accounts' copies of `origin`. */
  give(origin: ItemSummary, ...candidates: SourceCandidate[]): void {
    for (const candidate of candidates) {
      const key = `${origin.id}@${candidate.accountId}`;
      this.copies.set(key, [...(this.copies.get(key) ?? []), candidate]);
    }
  }

  /** An account's answer whatever is asked: too large, failed, skipped. */
  answer(row: AccountSearch): void {
    this.rows.set(row.accountId, row);
  }

  releaseHeld(): void {
    const held = this.held;
    this.held = [];
    for (const go of held) go();
  }

  find(origin: FindOrigin, opts: FindOpts): FindRun {
    this.calls.push({ origin, opts });
    const ids = this.order().filter(
      (id) => id !== origin.accountId && !(opts.exclude ?? []).includes(id),
    );
    const rows: AccountSearch[] = [];
    let stopped = false;
    for (const id of ids) {
      const row = this.rows.get(id);
      const found = this.copies.get(`${origin.item.id}@${id}`) ?? [];
      if (stopped) rows.push({ state: 'waiting', accountId: id });
      else if (row !== undefined) rows.push(row);
      else if (found.length === 0) rows.push({ state: 'not-found', accountId: id });
      else {
        rows.push({ state: 'found', accountId: id, candidates: found });
        if (opts.mode === 'first' && found.some((c) => c.level === 'exact')) stopped = true;
      }
    }
    const results = writable<readonly AccountSearch[]>(
      ids.map((id) => ({ state: 'looking', accountId: id })),
    );
    const answer = (): readonly AccountSearch[] => {
      results.set(rows);
      return rows;
    };
    const done = this.hold
      ? new Promise<readonly AccountSearch[]>((resolve) => {
          this.held.push(() => {
            resolve(answer());
          });
        })
      : Promise.resolve().then(answer);
    return { results, done };
  }
}

interface MemoryDb {
  readonly db: Db;
  readonly rows: Map<string, unknown>;
  /** Every write rejects with STORAGE_FULL while true. */
  failWrites: boolean;
}

/** `salon-library`'s settings store in memory, keyed `<store>/<key>`. */
function memoryDb(): MemoryDb {
  const rows = new Map<string, unknown>();
  const box = { rows, failWrites: false };
  const db: Pick<Db, 'get' | 'put'> = {
    get: <T>(store: string, key: unknown) =>
      Promise.resolve(rows.get(`${store}/${String(key)}`) as T | undefined),
    put: <T>(store: string, value: T) => {
      if (box.failWrites) return Promise.reject(fail('STORAGE_FULL', 'save-settings'));
      rows.set(`${store}/${(value as { readonly key: string }).key}`, value);
      return Promise.resolve();
    },
  };
  return Object.assign(box, { db: db as Db });
}

/** The classifier as the specs script it: a resolve failure keeps its code, else by account. */
function scripted(answers: ReadonlyMap<AccountId, ErrorCode>): FailureClassifier {
  return (failure, ctx) =>
    Promise.resolve(
      failure.error !== undefined
        ? { ...failure.error, op: 'play' as const }
        : appError(answers.get(ctx.accountId) ?? 'STREAM_FAILED', 'play'),
    );
}

interface Setup {
  readonly spec: Spec;
  readonly pc: Spec['pc'];
  readonly policy: OtherSourcesHandle;
  readonly finder: FakeFinder;
  readonly accounts: WritableStore<readonly AccountView[]>;
  readonly db: MemoryDb;
  /** The scripted classifier's answers by account (default STREAM_FAILED). */
  readonly answers: Map<AccountId, ErrorCode>;
  /** The live engine (hls.js) and the VOD one (html5), as the harness routes them. */
  readonly live: FakePlayerEngine;
  readonly vod: FakePlayerEngine;
  /** Every state of the policy, by name, from its first. */
  readonly seen: string[];
}

interface SetupOptions {
  /** Ask me unless the test says another; null leaves the app's default, as nothing chosen does. */
  readonly mode?: OtherSourcesMode | null;
  readonly accounts?: readonly AccountView[];
  readonly deps?: Partial<OtherSourcesDeps>;
  readonly spec?: SpecOptions;
}

/**
 * A controller on the harness, then the policy, whose `refuse` and `movesOn` the controller asks as
 * the root binds them (the policy is made after the controller).
 */
async function setup(o: SetupOptions = {}): Promise<Setup> {
  const answers = new Map<AccountId, ErrorCode>();
  const late: { policy: Pick<OtherSources, 'refuse' | 'movesOn'> | null } = { policy: null };
  const spec = specs.open({
    ...o.spec,
    timings: { watchdogMs: 0, ...o.spec?.timings },
    deps: {
      classify: scripted(answers),
      refuse: (ctx) => late.policy?.refuse(ctx) ?? null,
      movesOn: (ctx) => late.policy?.movesOn(ctx) === true,
      ...o.spec?.deps,
    },
  });
  const accounts = writable<readonly AccountView[]>(o.accounts ?? ABC());
  const finder = new FakeFinder(() =>
    [...accounts.get()].sort((a, b) => a.order - b.order).map((v) => v.id),
  );
  const db = memoryDb();
  const policy = createOtherSources({
    playback: spec.pc,
    intents: spec.pc.intents,
    finder,
    accounts,
    db: db.db,
    clock: spec.h.deps.clock,
    log: spec.h.deps.log,
    ...o.deps,
  });
  policies.push(policy);
  late.policy = policy;
  const seen: string[] = [policy.state.get().s];
  policy.state.subscribe((st) => seen.push(st.s));
  const mode = o.mode === undefined ? 'ask' : o.mode;
  if (mode !== null && mode !== policy.mode.get()) await policy.setMode(mode);
  return {
    spec,
    pc: spec.pc,
    policy,
    finder,
    accounts,
    db,
    answers,
    live: spec.h.hlsjs.engine,
    vod: spec.h.html5.engine,
    seen,
  };
}

/** Lets the policy and the controller settle: finds, resolves, lease grants, classifications. */
const settle = (): Promise<void> => flush(150);

const engineOf = (t: Setup, ctx: PlayContext): FakePlayerEngine =>
  ctx.item.kind === 'live' ? t.live : t.vod;

/** `ctx` plays: its first frame. */
async function playing(t: Setup, ctx: PlayContext): Promise<void> {
  const done = t.pc.play(ctx);
  await flush();
  engineOf(t, ctx).firstFrame();
  await done;
  expect(t.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ctx.itemKey } });
}

/** `ctx` fails before its first frame (a refused or a broken stream). */
async function failsToStart(t: Setup, ctx: PlayContext): Promise<void> {
  void t.pc.play(ctx);
  await flush();
  engineOf(t, ctx).failLoad({ kind: 'network' });
  await settle();
}

/** The stream playing breaks, then US-24's (or US-46's) three tries fail too. */
async function breaksAfterTries(
  t: Setup,
  engine = t.live,
  error: { readonly kind: 'network' } | { readonly kind: 'http'; readonly httpStatus: number } = {
    kind: 'network',
  },
): Promise<void> {
  engine.emit('error', error);
  for (const wait of RECOVERY_WAITS_MS) {
    await t.spec.h.time.run(wait);
    engine.failLoad(error);
    await flush();
  }
  await settle();
}

/** The try under way gets its first frame. */
async function copyPlays(t: Setup, engine = t.live): Promise<void> {
  expect(engine.loading).toBe(true);
  engine.firstFrame();
  await settle();
}

/** The try under way fails before its first frame. */
async function copyFails(t: Setup, engine = t.live): Promise<void> {
  expect(engine.loading).toBe(true);
  engine.failLoad({ kind: 'network' });
  await settle();
}

/** The last element (ES2020: no `Array.prototype.at`). */
const lastOf = <T>(items: readonly T[]): T | undefined => items[items.length - 1];

const stateOf = (t: Setup): OtherSourcesState => t.policy.state.get();
const resolvedAccounts = (t: Setup): AccountId[] => t.spec.h.accounts;
const resolvedIds = (t: Setup): string[] => t.spec.h.provider.calls.map((c) => c.target.id);
const controllerCtx = (t: Setup): PlayContext | null => {
  const st = t.pc.state.get();
  return st.s === 'idle' || st.s === 'releasing' ? null : st.ctx;
};
const lastLoad = (engine: FakePlayerEngine): string | undefined =>
  lastOf(engine.calls.filter((call) => call.startsWith('load ')));
/** A load's place as the fake engine logs it: ` at=600`, or ` at=-` from the start. */
const loadsAt = (sec: number | undefined): RegExp => new RegExp(` at=${String(sec ?? '-')}$`);
/** A film played earlier started again (A3b, B3b): Start over, or a Resume at another place. */
const STARTED_AGAIN: [string, number | undefined][] = [
  ['Start over (no startAtSec)', undefined],
  ['Resume from 10:00 (startAtSec 600)', 600],
];

/**
 * A pool with accounts 1 (active, held) and 2 of sources.test-support.ts, and PlayHolds over it:
 * its resolver is the controller's, as the root passes it (ADR-0020 §1.1).
 */
async function heldPool(): Promise<{
  readonly pool: TestPool;
  readonly a: AccountId;
  readonly b: AccountId;
  readonly holds: ReturnType<typeof createPlayHolds>;
  readonly done: () => void;
}> {
  const pool = setupPool();
  const a = pool.id(1);
  const b = pool.id(2);
  const active = await pool.pool.hold(a, 'active', 'switch-account');
  const holds = createPlayHolds({
    pool: pool.pool,
    data: pool.data,
    activeId: writable<AccountId | null>(a),
    log: pool.log,
  });
  return {
    pool,
    a,
    b,
    holds,
    done() {
      holds.dispose();
      active.release();
      pool.pool.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The design PR's checks
// ---------------------------------------------------------------------------------------------

describe('the setting (ADR-0020 §3.1)', () => {
  it('offers Switch automatically, Ask me and Do nothing; Switch automatically by default (J9)', () => {
    expect(OTHER_SOURCES_MODES).toEqual(['auto', 'ask', 'off']);
    expect(DEFAULT_OTHER_SOURCES_MODE).toBe('auto');
  });

  it('is the device setting playback.otherSources', () => {
    expect(OTHER_SOURCES_SETTING).toBe('playback.otherSources');
  });
});

describe('what starts it (ADR-0020 §3.2, §3.3 item 8)', () => {
  it('triggers on the failures another account may cure, each a known code, once', () => {
    expect([...FALLBACK_TRIGGERS].sort()).toEqual(
      [
        'ACCOUNT_BUSY',
        'ACCOUNT_DISABLED',
        'ACCOUNT_EXPIRED',
        'AUTH_REFUSED',
        'FORMAT_UNSUPPORTED',
        'PROVIDER_DOWN',
        'PROVIDER_UNREACHABLE',
        'STREAM_FAILED',
        'TITLE_REMOVED',
      ].sort(),
    );
    for (const code of FALLBACK_TRIGGERS) expect(ERROR_CODES).toContain(code);
  });

  it('never triggers when no account helps: offline, unknown, storage, catalogue', () => {
    for (const code of [
      'DEVICE_OFFLINE',
      'UNKNOWN',
      'STORAGE_FULL',
      'STORAGE_LOST',
      'CATEGORY_TOO_LARGE',
      'NOT_XTREAM',
      'COMPANION_UNAVAILABLE',
    ] as const) {
      expect(FALLBACK_TRIGGERS).not.toContain(code);
    }
  });

  it("counts four failures as the whole account's, each also a trigger; PROVIDER_DOWN is a trigger only", () => {
    expect(ACCOUNT_WIDE_FAILURES).toEqual([
      'ACCOUNT_EXPIRED',
      'ACCOUNT_DISABLED',
      'AUTH_REFUSED',
      'PROVIDER_UNREACHABLE',
    ]);
    for (const code of ACCOUNT_WIDE_FAILURES) expect(FALLBACK_TRIGGERS).toContain(code);
    expect(FALLBACK_TRIGGERS).toContain('PROVIDER_DOWN');
    expect(ACCOUNT_WIDE_FAILURES).not.toContain('PROVIDER_DOWN');
  });

  it("marks nothing out for one stream's own answer: after US-24's tries a 404 or a 5xx runs no account check and is no account-wide failure", async () => {
    const asked: AccountId[] = [];
    const classify = createFailureClassifier({
      online: writable(true),
      check: (accountId) => {
        asked.push(accountId);
        return Promise.resolve({ state: 'active' as const });
      },
    });
    const ctx = liveContext(channelList(3), 1);
    const answers = [
      [404, 'TITLE_REMOVED'],
      [500, 'PROVIDER_DOWN'],
      [502, 'PROVIDER_DOWN'],
      [503, 'PROVIDER_DOWN'],
      [520, 'PROVIDER_DOWN'],
      [599, 'PROVIDER_DOWN'],
    ] as const;
    for (const [httpStatus, code] of answers) {
      const error = await classify(
        { phase: 'playing', engine: { kind: 'http', httpStatus } },
        ctx,
        new AbortController().signal,
      );
      expect(error.code).toBe(code);
      expect(FALLBACK_TRIGGERS).toContain(code);
      expect(ACCOUNT_WIDE_FAILURES).not.toContain(code);
    }
    expect(asked).toEqual([]);
  });

  it('tries at most 3 copies, 2 per account; skips a busy account 5 min; an account is out 10 min', () => {
    expect(OTHER_SOURCES_LIMITS).toEqual({
      maxTries: 3,
      maxTriesPerAccount: 2,
      busySkipMs: 300_000,
      accountOutMs: 600_000,
      noticeMs: 4_000,
      maxOffers: 3,
    });
  });
});

describe('the shapes PLY-28 writes to (ADR-0020 §3)', () => {
  it('the state and the notice name accounts by id only; screens read nicknames themselves', () => {
    expectTypeOf<OtherSourcesState['s']>().toEqualTypeOf<
      'idle' | 'looking' | 'trying' | 'offers' | 'none'
    >();
    expectTypeOf<OtherSources['notice']>().toEqualTypeOf<
      ReadableStore<AccountId | 'version' | null>
    >();
    expect(true).toBe(true);
  });

  it('every try goes through PlaybackController.play: no engine, no secrets, no Data API, no pool', () => {
    expectTypeOf<OtherSourcesDeps['playback']>().toEqualTypeOf<
      Pick<PlaybackController, 'state' | 'position' | 'play'>
    >();
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('secrets');
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('data');
    // The copy's session is PlayHolds' (ADR-0020 §1.1), around the controller's resolver.
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('pool');
    expect(true).toBe(true);
  });

  it("every state but idle carries the run's failure: the failed state it started from (§3.3 item 6)", () => {
    expectTypeOf<FailedPlay['ctx']>().toEqualTypeOf<PlayContext>();
    expectTypeOf<FailedPlay['error']>().toEqualTypeOf<AppError>();
    expectTypeOf<FailedPlay['external']>().toEqualTypeOf<readonly ExternalKind[]>();
    expectTypeOf<FailedPlay>().not.toHaveProperty('s');
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'looking' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'trying' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'offers' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'none' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<Extract<OtherSourcesState, { s: 'idle' }>>().not.toHaveProperty('failure');
    expect(true).toBe(true);
  });

  it('the controller asks refuse before a start: an error or null, synchronously (§3.3 item 8)', () => {
    expectTypeOf<OtherSources['refuse']>().toEqualTypeOf<RefuseStart>();
    expectTypeOf<RefuseStart>().parameter(0).toEqualTypeOf<PlayContext>();
    expectTypeOf<RefuseStart>().returns.toEqualTypeOf<AppError | null>();
    expect(true).toBe(true);
  });

  it("the panel's line as a key for US-65's words (05 §4.11.7)", () => {
    const failure: FailedPlay = {
      ctx: ch(0),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    };
    const offer = copyOf(channel(1), B);
    expect(lineOf({ s: 'idle' })).toBeNull();
    expect(lineOf({ s: 'looking', failure })).toEqual({ line: 'looking', accounts: [] });
    expect(lineOf({ s: 'trying', failure, accountId: B, attempt: 1 })).toEqual({
      line: 'trying',
      accounts: [B],
    });
    expect(lineOf({ s: 'offers', failure, offers: [offer] })).toEqual({
      line: 'offers',
      accounts: [B],
    });
    expect(lineOf({ s: 'none', failure, tried: [] })).toEqual({ line: 'not-found', accounts: [] });
    expect(lineOf({ s: 'none', failure, tried: [B, C] })).toEqual({
      line: 'also-tried',
      accounts: [B, C],
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Switch automatically
// ---------------------------------------------------------------------------------------------

describe('Switch automatically (ADR-0020 §3.3; PLY-28)', () => {
  it("A1: a live channel fails after US-24's three tries (STREAM_FAILED): looking, then trying the first exact copy of the next account in saved order; it plays: the notice names that account for 4 s, state idle", async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(1), copyOf(channel(1), C), copyOf(channel(1), B));
    await playing(t, ch(0));
    await breaksAfterTries(t);
    expect(t.seen).toEqual(['idle', 'looking', 'trying']);
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 1 });
    expect(controllerCtx(t)).toMatchObject({ accountId: B });
    await copyPlays(t);
    expect(stateOf(t)).toEqual({ s: 'idle' });
    expect(t.policy.notice.get()).toBe(B);
    await t.spec.h.time.run(3_999);
    expect(t.policy.notice.get()).toBe(B);
    await t.spec.h.time.run(1);
    expect(t.policy.notice.get()).toBeNull();
    expect(resolvedAccounts(t)).toEqual([A, A, A, A, B]);
  });

  it("A2: the try is PlaybackController.play: accountId, item, itemKey, seriesId and langHint are the candidate's (the copy's series in its own account, the copy's category tags); zapList is the origin's (same entries and index); origin = the chosen item's accountId, itemKey, item, seriesId and langHint", async () => {
    const live = await setup({ mode: 'auto' });
    const copy = copyOf(channel(2), B, { langHint: ['ar'] });
    live.finder.give(channel(2), copy);
    const origin: PlayContext = { ...ch(1), langHint: ['fr'] };
    await failsToStart(live, origin);
    const tried = controllerCtx(live);
    expect(tried).toEqual({
      accountId: B,
      item: copy.item,
      itemKey: copy.itemKey,
      langHint: ['ar'],
      zapList: origin.zapList,
      origin: { accountId: A, itemKey: origin.itemKey, item: origin.item, langHint: ['fr'] },
    });
    expect(tried?.zapList?.entries).toBe(entries);
    expect(tried?.zapList?.index).toBe(1);
    await copyPlays(live);

    const ep = episode('301');
    const vod = await setup({
      mode: 'auto',
      deps: { episodePlace: () => Promise.resolve({ season: 1, number: 2 }) },
    });
    const epCopy = copyOf(ep, B, { seriesId: '90', langHint: ['en'] });
    vod.finder.give(ep, epCopy);
    const chosen: PlayContext = { ...vodContext(ep), seriesId: '50', langHint: ['ar'] };
    await failsToStart(vod, chosen);
    expect(vod.finder.calls[0]?.origin).toEqual({
      accountId: A,
      item: ep,
      episode: { seriesId: '50', season: 1, number: 2 },
    });
    expect(controllerCtx(vod)).toEqual({
      accountId: B,
      item: epCopy.item,
      itemKey: epCopy.itemKey,
      seriesId: '90',
      langHint: ['en'],
      origin: { accountId: A, itemKey: chosen.itemKey, item: ep, seriesId: '50', langHint: ['ar'] },
    });
    await copyPlays(vod, vod.vod);
  });

  it('A3: a film fails at 42:10: the copy starts at 42:10 (startAtSec), the origin’s resume point is saved first', async () => {
    const t = await setup({ mode: 'auto' });
    const item = film();
    t.finder.give(item, copyOf(item, B));
    const origin = vodContext(item, 2_530);
    await playing(t, origin);
    await breaksAfterTries(t, t.vod);
    const saved = t.spec.observed.positions.filter((p) => p.ctx === origin);
    expect(saved.map((p) => [p.moment, p.at.current])).toContainEqual(['recovering', 2_530]);
    expect(controllerCtx(t)).toMatchObject({ accountId: B, startAtSec: 2_530 });
    expect(lastLoad(t.vod)).toMatch(/ at=2530$/);
    await copyPlays(t, t.vod);
  });

  describe('A3b: the position is the failed play’s own (§3.3 item 3): a film watched to 42:10 and stopped, then started again, fails before its first frame; the copy and Try again (retryOrigin) start where this play started, never at the old 42:10', () => {
    it.each(STARTED_AGAIN)('%s', async (_, startAt) => {
      const t = await setup({ mode: 'auto' });
      const item = film();
      t.finder.give(item, copyOf(item, B));
      await playing(t, vodContext(item, 2_530));
      expect(t.pc.position.get().current).toBe(2_530);
      await t.pc.stop('back');
      await settle();

      const again = vodContext(item, startAt);
      await failsToStart(t, again);
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, failure: { ctx: again } });
      expect(controllerCtx(t)).toMatchObject({ accountId: B, origin: { accountId: A } });
      expect(controllerCtx(t)?.startAtSec).toBe(startAt);
      expect(lastLoad(t.vod)).toMatch(loadsAt(startAt));
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });

      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({
        accountId: A,
        item,
        itemKey: again.itemKey,
        ...(startAt === undefined ? {} : { startAtSec: startAt }),
      });
      expect(lastLoad(t.vod)).toMatch(loadsAt(startAt));
      await copyPlays(t, t.vod);
    });

    it('the very same context played again after a stop (Start over twice)', async () => {
      const t = await setup({ mode: 'auto' });
      const item = film();
      t.finder.give(item, copyOf(item, B));
      const startOver = vodContext(item);
      await playing(t, startOver);
      await t.spec.h.time.run(1_000);
      t.vod.emit('timeupdate', 2_530);
      await flush();
      expect(t.pc.position.get().current).toBe(2_530);
      await t.pc.stop('back');
      await settle();

      await failsToStart(t, startOver);
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
      expect(controllerCtx(t)?.startAtSec).toBeUndefined();
      expect(lastLoad(t.vod)).toMatch(/ at=-$/);
      await copyFails(t, t.vod);
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)?.startAtSec).toBeUndefined();
      await copyPlays(t, t.vod);
    });

    it('while one play lasts, its position carries: watched on to 45:00 after a Resume from 42:10, it breaks; the copy and Try again start at 45:00', async () => {
      const t = await setup({ mode: 'auto' });
      const item = film();
      t.finder.give(item, copyOf(item, B));
      const origin = vodContext(item, 2_530);
      await playing(t, origin);
      await t.spec.h.time.run(1_000);
      t.vod.emit('timeupdate', 2_700);
      await flush();
      await breaksAfterTries(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({ accountId: B, startAtSec: 2_700 });
      await copyFails(t, t.vod);
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({
        accountId: A,
        item,
        itemKey: origin.itemKey,
        startAtSec: 2_700,
      });
      await copyPlays(t, t.vod);
    });
  });

  it('A4:the copy answers ACCOUNT_BUSY: no busy retry (the context has an origin), the next candidate at once; that account is in `busy` for 5 min and left out of automatic tries', async () => {
    const t = await setup({ mode: 'auto' });
    t.answers.set(B, 'ACCOUNT_BUSY');
    t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), B, { n: 1 }));
    t.finder.give(channel(1), copyOf(channel(1), C));
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
    await copyFails(t);
    // No wait and no second copy of B: the next account's copy at once.
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C, attempt: 2 });
    expect(resolvedAccounts(t)).toEqual([A, B, C]);
    expect(t.policy.busy.get()).toEqual([B]);
    expect(lastOf(t.finder.calls)?.opts.exclude).toContain(B);
    await copyPlays(t);
    await t.spec.h.time.run(OTHER_SOURCES_LIMITS.busySkipMs - 1);
    expect(t.policy.busy.get()).toEqual([B]);
    await t.spec.h.time.run(1);
    expect(t.policy.busy.get()).toEqual([]);
  });

  it('A4b: a copy html5 can’t play says nothing of its account (BUG-PLY-13): never `busy`, no retry of its own, the next candidate at once', async () => {
    // The real classifier, every account Active: a film's failure has no status to read.
    const t = await setup({
      mode: 'auto',
      spec: {
        deps: {
          classify: createFailureClassifier({
            online: writable(true),
            check: () => Promise.resolve({ state: 'active' }),
          }),
        },
      },
    });
    const broken = { kind: 'network', mediaErrorCode: 4 } as const;
    t.finder.give(film(), copyOf(film(), B), copyOf(film(), C));
    void t.pc.play(vodContext(film()));
    await settle();
    t.vod.failLoad(broken);
    await settle();
    // The film's own start: one quiet retry (the slot may not be free yet), then its failure.
    expect(stateOf(t)).toEqual({ s: 'idle' });
    await t.spec.h.time.run(3_000);
    t.vod.failLoad(broken);
    await settle();
    expect(stateOf(t)).toMatchObject({
      s: 'trying',
      accountId: B,
      failure: { error: appError('STREAM_FAILED', 'play') },
    });
    t.vod.failLoad(broken);
    await settle();
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C, attempt: 2 });
    expect(resolvedAccounts(t)).toEqual([A, A, B, C]);
    expect(t.policy.busy.get()).toEqual([]);
    await copyPlays(t, t.vod);
  });

  it("A5: at most 2 tries per account and 3 per failure; then state none with the tried accounts and `failure` = the origin's failed state (ctx, error, external) recorded when the run started, while the controller's failed state holds the last copy's (account C's ACCOUNT_BUSY)", async () => {
    const t = await setup({ mode: 'auto', accounts: ABCD() });
    t.answers.set(A, 'TITLE_REMOVED');
    t.answers.set(C, 'ACCOUNT_BUSY');
    t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), B, { n: 1 }));
    t.finder.give(channel(1), copyOf(channel(1), B, { n: 2 }));
    t.finder.give(channel(1), copyOf(channel(1), C), copyOf(channel(1), C, { n: 1 }));
    t.finder.give(channel(1), copyOf(channel(1), D));
    await failsToStart(t, ch(0));
    await copyFails(t);
    await copyFails(t);
    await copyFails(t);
    expect(stateOf(t)).toEqual({
      s: 'none',
      failure: { ctx: ch(0), error: appError('TITLE_REMOVED', 'play'), external: ['copy-link'] },
      tried: [B, C],
    });
    expect(t.pc.state.get()).toMatchObject({
      s: 'failed',
      ctx: { accountId: C },
      error: { code: 'ACCOUNT_BUSY' },
    });
    expect(resolvedAccounts(t)).toEqual([A, B, B, C]);
    expect(t.live.loading).toBe(false);
  });

  it("A5b: looking, trying and offers carry the same `failure` from the run's start to its end; a copy's failure during the run never replaces it", async () => {
    const auto = await setup({ mode: 'auto' });
    const failures: FailedPlay[] = [];
    auto.policy.state.subscribe((st) => {
      if (st.s !== 'idle') failures.push(st.failure);
    });
    auto.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), C));
    await failsToStart(auto, ch(0));
    await copyFails(auto);
    await copyFails(auto);
    // looking, trying B, trying C, none.
    expect(auto.seen).toEqual(['idle', 'looking', 'trying', 'trying', 'none']);
    expect(failures).toHaveLength(4);
    expect(new Set(failures).size).toBe(1);
    expect(failures[0]?.ctx.itemKey).toBe(ch(0).itemKey);
    expect(auto.pc.state.get()).toMatchObject({ s: 'failed', ctx: { accountId: C } });

    const ask = await setup();
    const asked: FailedPlay[] = [];
    ask.policy.state.subscribe((st) => {
      if (st.s !== 'idle') asked.push(st.failure);
    });
    const fromB = copyOf(channel(1), B);
    const fromC = copyOf(channel(1), C);
    ask.finder.give(channel(1), fromB, fromC);
    await failsToStart(ask, ch(0));
    void ask.policy.choose(fromB);
    await settle();
    await copyFails(ask);
    expect(stateOf(ask)).toMatchObject({ s: 'offers', offers: [fromC] });
    // looking, offers, trying B, offers.
    expect(ask.seen).toEqual(['idle', 'looking', 'offers', 'trying', 'offers']);
    expect(asked).toHaveLength(4);
    expect(new Set(asked).size).toBe(1);
  });

  it('A6: only exact candidates are tried; likely and differs are left to the list', async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(
      channel(1),
      copyOf(channel(1), B, { level: 'likely' }),
      copyOf(channel(1), B, { n: 1, level: 'differs' }),
    );
    t.finder.give(channel(1), copyOf(channel(1), C));
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C, attempt: 1 });
    await copyFails(t);
    expect(stateOf(t)).toMatchObject({ s: 'none', tried: [C] });
    expect(resolvedAccounts(t)).toEqual([A, C]);
  });

  it('A7: accounts expired, banned or disabled by their last status are not tried; an unknown status is (OD-10)', async () => {
    const t = await setup({
      mode: 'auto',
      accounts: [
        view(A, 1),
        view(B, 2, { status: { state: 'expired', checkedAt: 0 } }),
        view(C, 3, { status: { state: 'banned', checkedAt: 0 } }),
        view(D, 4, { countdown: { band: 'expired', minutesLeft: 0 } }),
      ],
    });
    for (const id of [B, C, D]) t.finder.give(channel(1), copyOf(channel(1), id));
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'none', tried: [] });
    expect(resolvedAccounts(t)).toEqual([A]);

    const u = await setup({
      mode: 'auto',
      accounts: [
        view(A, 1),
        view(B, 2, { status: { state: 'disabled', checkedAt: 0 } }),
        view(C, 3, { status: { state: 'unknown', checkedAt: 0 } }),
      ],
    });
    for (const id of [B, C]) u.finder.give(channel(1), copyOf(channel(1), id));
    await failsToStart(u, ch(0));
    expect(stateOf(u)).toMatchObject({ s: 'trying', accountId: C });
    expect(u.finder.calls[0]?.opts.exclude).toContain(B);
    await copyPlays(u);
  });

  describe('A8: a zap, Back, a newer play or stop during looking or a try cancels the run: no request and no play follow, state idle', () => {
    it('a zap press while it looks', async () => {
      const t = await setup({ mode: 'auto' });
      t.finder.give(channel(1), copyOf(channel(1), B));
      t.finder.hold = true;
      await failsToStart(t, ch(0));
      expect(stateOf(t).s).toBe('looking');
      t.pc.zap(1);
      expect(stateOf(t)).toEqual({ s: 'idle' });
      expect(t.finder.calls[0]?.opts.signal?.aborted).toBe(true);
      t.finder.releaseHeld();
      await settle();
      expect(resolvedAccounts(t)).toEqual([A]);
      await t.spec.h.time.run(400);
      expect(resolvedIds(t)).toEqual(['101', '102']);
      expect(resolvedAccounts(t)).toEqual([A, A]);
      expect(stateOf(t)).toEqual({ s: 'idle' });
    });

    it('Back while it looks', async () => {
      const t = await setup({ mode: 'auto' });
      t.finder.give(channel(1), copyOf(channel(1), B));
      t.finder.hold = true;
      await failsToStart(t, ch(0));
      expect(stateOf(t).s).toBe('looking');
      await t.pc.stop('back');
      expect(stateOf(t)).toEqual({ s: 'idle' });
      t.finder.releaseHeld();
      await settle();
      expect(resolvedAccounts(t)).toEqual([A]);
      expect(t.pc.state.get()).toEqual({ s: 'idle' });
    });

    it('a newer play during a try', async () => {
      const t = await setup({ mode: 'auto' });
      t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), C));
      await failsToStart(t, ch(0));
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
      void t.pc.play(ch(2));
      expect(stateOf(t)).toEqual({ s: 'idle' });
      await settle();
      expect(controllerCtx(t)).toMatchObject({ accountId: A, itemKey: ch(2).itemKey });
      t.live.failLoad({ kind: 'network' });
      await settle();
      // Its own failure runs on its own; the old run's next copy (C's) was never tried.
      expect(resolvedAccounts(t)).toEqual([A, B, A]);
      expect(stateOf(t)).toMatchObject({ s: 'none', failure: { ctx: { itemKey: ch(2).itemKey } } });
    });

    it('a stop during a try', async () => {
      const t = await setup({ mode: 'auto' });
      t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), C));
      await failsToStart(t, ch(0));
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
      await t.pc.stop('back');
      await settle();
      expect(stateOf(t)).toEqual({ s: 'idle' });
      expect(resolvedAccounts(t)).toEqual([A, B]);
      expect(t.spec.h.meter.openCount).toBe(0);
    });
  });

  it("A9: ACCOUNT_EXPIRED on the origin marks its account out for 10 min: refuse(ctx) of that account answers ACCOUNT_EXPIRED, so the next zap from it requests nothing from its provider (E6) and the run starts on that failed state at once; an out account is left out of other runs' tries", async () => {
    const t = await setup({ mode: 'auto' });
    t.answers.set(A, 'ACCOUNT_EXPIRED');
    t.finder.give(channel(1), copyOf(channel(1), B));
    t.finder.give(channel(2), copyOf(channel(2), B));
    await failsToStart(t, ch(0));
    await copyPlays(t);
    expect(t.policy.refuse(ch(1))).toEqual(appError('ACCOUNT_EXPIRED', 'play'));
    expect(t.policy.refuse(ownContext(copyOf(channel(1), B)))).toBeNull();

    // CH+ from the copy: Channel 2 of account A (the list's), refused, so nothing is asked of A.
    t.pc.zap(1);
    await t.spec.h.time.run(400);
    await settle();
    expect(resolvedIds(t)).not.toContain('102');
    expect(stateOf(t)).toMatchObject({
      s: 'trying',
      accountId: B,
      failure: {
        ctx: { accountId: A, itemKey: ch(1).itemKey },
        error: { code: 'ACCOUNT_EXPIRED' },
      },
    });
    await copyPlays(t);
    expect(resolvedAccounts(t)).toEqual([A, B, B]);

    // A run on another account's failure leaves the out account out.
    const bChannel = copyOf(channel(3), B);
    t.finder.give(bChannel.item, copyOf(channel(3), A), copyOf(channel(3), C));
    await failsToStart(t, ownContext(bChannel));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C });
    expect(lastOf(t.finder.calls)?.opts.exclude).toContain(A);
    await copyPlays(t);
    expect(resolvedAccounts(t)).toEqual([A, B, B, B, C]);
  });

  describe('A9b: the out mark ends after 10 min, when a check answers Active, on retryOrigin() for that account, or on choose() of one of its candidates; refuse then answers null', () => {
    /** Account A out: its channel failed ACCOUNT_EXPIRED, and no other account has it. */
    async function outA(): Promise<Setup> {
      const t = await setup({ mode: 'auto' });
      t.answers.set(A, 'ACCOUNT_EXPIRED');
      await failsToStart(t, ch(0));
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [] });
      expect(t.policy.refuse(ch(1))?.code).toBe('ACCOUNT_EXPIRED');
      return t;
    }

    it('after 10 min', async () => {
      const t = await outA();
      await t.spec.h.time.run(OTHER_SOURCES_LIMITS.accountOutMs - 1);
      expect(t.policy.refuse(ch(1))?.code).toBe('ACCOUNT_EXPIRED');
      await t.spec.h.time.run(1);
      expect(t.policy.refuse(ch(1))).toBeNull();
    });

    it('a newer check answering Active (any refresh: start, timer, play-refused, Check now)', async () => {
      const t = await outA();
      // A newer check answering expired: still out.
      t.accounts.set([
        view(A, 1, { status: { state: 'expired', checkedAt: 5 } }),
        view(B, 2),
        view(C, 3),
      ]);
      expect(t.policy.refuse(ch(1))?.code).toBe('ACCOUNT_EXPIRED');
      t.accounts.set([
        view(A, 1, { status: { state: 'active', checkedAt: 9 } }),
        view(B, 2),
        view(C, 3),
      ]);
      expect(t.policy.refuse(ch(1))).toBeNull();
    });

    it('Try again (retryOrigin) of that account', async () => {
      const t = await outA();
      t.answers.delete(A);
      void t.policy.retryOrigin();
      expect(t.policy.refuse(ch(1))).toBeNull();
      await settle();
      expect(controllerCtx(t)).toMatchObject({ accountId: A, itemKey: ch(0).itemKey });
      expect(resolvedAccounts(t)).toEqual([A, A]);
      await copyPlays(t);
    });

    it('a choice of one of its candidates', async () => {
      const t = await outA();
      const bChannel = copyOf(channel(3), B);
      const aCopy = copyOf(channel(3), A);
      t.finder.give(bChannel.item, aCopy);
      await failsToStart(t, ownContext(bChannel));
      // A is out: the run leaves its copy to the person.
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [] });
      void t.policy.choose(aCopy);
      expect(t.policy.refuse(ch(1))).toBeNull();
      await settle();
      expect(controllerCtx(t)).toMatchObject({ accountId: A, itemKey: aCopy.itemKey });
      await copyPlays(t);
      expect(t.policy.notice.get()).toBe(A);
    });
  });

  it('A9c: ask and off modes mark nothing out: refuse always answers null', async () => {
    const t = await setup({ mode: 'ask' });
    t.answers.set(A, 'ACCOUNT_EXPIRED');
    await failsToStart(t, ch(0));
    expect(t.policy.refuse(ch(1))).toBeNull();
    await t.policy.setMode('off');
    await failsToStart(t, ch(1));
    expect(t.policy.refuse(ch(2))).toBeNull();
    // Back to auto: nothing was marked meanwhile.
    await t.policy.setMode('auto');
    expect(t.policy.refuse(ch(2))).toBeNull();
    expect(resolvedAccounts(t)).toEqual([A, A]);
  });

  it("A9d: a live channel answering 503 to US-24's three tries (hls.js: PROVIDER_DOWN from the stream's status, no account check): its account is not out, refuse answers null; the run for that failure goes on as for any trigger; then CH+ requests the next channel from that account", async () => {
    const asked: AccountId[] = [];
    const classify = createFailureClassifier({
      online: writable(true),
      check: (id) => {
        asked.push(id);
        return Promise.resolve({ state: 'active' as const });
      },
    });
    const t = await setup({ mode: 'auto', spec: { deps: { classify } } });
    t.finder.give(channel(1), copyOf(channel(1), B));
    await playing(t, ch(0));
    await breaksAfterTries(t, t.live, { kind: 'http', httpStatus: 503 });
    expect(stateOf(t)).toMatchObject({
      s: 'trying',
      accountId: B,
      failure: { error: { code: 'PROVIDER_DOWN' } },
    });
    expect(asked).toEqual([]);
    expect(t.policy.refuse(ch(1))).toBeNull();
    await copyPlays(t);
    t.pc.zap(1);
    await t.spec.h.time.run(400);
    expect(lastOf(resolvedAccounts(t))).toBe(A);
    expect(lastOf(resolvedIds(t))).toBe('102');
    await copyPlays(t);
  });

  it('A10: DEVICE_OFFLINE, UNKNOWN or a failure of another app (VLC, Copy link) start nothing', async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(1), copyOf(channel(1), B));
    for (const code of ['DEVICE_OFFLINE', 'UNKNOWN'] as const) {
      t.answers.set(A, code);
      await failsToStart(t, ch(0));
      expect(t.pc.state.get()).toMatchObject({ s: 'failed', error: { code } });
      expect(stateOf(t)).toEqual({ s: 'idle' });
    }
    await t.pc.stop('back');
    t.spec.h.provider.failNext(appError('STREAM_FAILED', 'open-external'));
    await expect(t.pc.openExternally('copy-link', ch(0))).resolves.toEqual({ result: 'failed' });
    await settle();
    expect(stateOf(t)).toEqual({ s: 'idle' });
    expect(t.finder.calls).toEqual([]);
    expect(resolvedAccounts(t)).not.toContain(B);
  });

  it('A11: a failure during US-24 or US-46 recovery tries starts nothing; only the failed state after them does', async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(1), copyOf(channel(1), B));
    await playing(t, ch(0));
    t.live.emit('error', { kind: 'network' });
    for (const wait of RECOVERY_WAITS_MS.slice(0, 2)) {
      await t.spec.h.time.run(wait);
      t.live.failLoad({ kind: 'network' });
      await settle();
      expect(t.pc.state.get().s).toBe('recovering');
      expect(stateOf(t)).toEqual({ s: 'idle' });
    }
    expect(t.finder.calls).toEqual([]);
    await t.spec.h.time.run(RECOVERY_WAITS_MS[2] ?? 0);
    t.live.failLoad({ kind: 'network' });
    await settle();
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
    await copyPlays(t);
  });

  it("A12: a grouped Live TV row: its other sources (sourcesOf) are tried at once, in the row's order, and nobody is asked while one is left", async () => {
    const own: SourceCandidate = {
      ...copyOf(channel(1), A),
      item: channel(1),
      itemKey: ch(0).itemKey,
    };
    const sources = [own, copyOf(channel(1), C), copyOf(channel(1), B)];
    const t = await setup({ mode: 'auto', deps: { sourcesOf: () => sources } });
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C });
    await copyFails(t);
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 2 });
    await copyPlays(t);
    expect(t.finder.calls).toEqual([]);
    expect(resolvedAccounts(t)).toEqual([A, C, B]);
  });

  it('A12b: then the accounts that the row is without are looked in (CORE-21c)', async () => {
    const inRow = copyOf(channel(1), B);
    const t = await setup({
      mode: 'auto',
      accounts: ABCD(),
      deps: { sourcesOf: () => [inRow] },
    });
    t.finder.give(channel(1), copyOf(channel(1), C, { level: 'likely' }), copyOf(channel(1), D));
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
    expect(t.finder.calls).toEqual([]);
    await copyFails(t);
    expect(t.finder.calls.map(({ opts }) => [opts.mode, opts.exclude])).toEqual([['first', [B]]]);
    // C's may be another country's channel: the list has it, and it doesn't play by itself.
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: D, attempt: 2 });
    await copyPlays(t);
    expect(resolvedAccounts(t)).toEqual([A, B, D]);
  });

  it('A12c: a row with no other source is looked for like any channel (CORE-21c)', async () => {
    const own = copyOf(channel(1), A);
    for (const sources of [[], [own]]) {
      const t = await setup({ mode: 'auto', deps: { sourcesOf: () => sources } });
      t.finder.give(channel(1), copyOf(channel(1), B));
      await failsToStart(t, ch(0));
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
      await copyPlays(t);
    }
  });

  it('A13: one account saved: the policy does nothing, whatever the mode', async () => {
    for (const mode of OTHER_SOURCES_MODES) {
      const t = await setup({ mode, accounts: [view(A, 1)] });
      t.answers.set(A, 'ACCOUNT_EXPIRED');
      await failsToStart(t, ch(0));
      expect(t.seen).toEqual(['idle']);
      expect(t.policy.refuse(ch(1))).toBeNull();
      expect(t.policy.busy.get()).toEqual([]);
      expect(t.policy.list(new AbortController().signal)).toBeNull();
      expect(t.finder.calls).toEqual([]);
    }
  });

  it('A14: Try again (retryOrigin) after state none plays the origin (failure.ctx.origin, else failure.ctx) from its own account without an origin; if it fails again, a new run starts as for any failure', async () => {
    const t = await setup({ mode: 'auto' });
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'none', tried: [] });
    void t.policy.retryOrigin();
    expect(stateOf(t)).toEqual({ s: 'idle' });
    await settle();
    const again = controllerCtx(t);
    expect(again).toEqual({
      accountId: A,
      item: ch(0).item,
      itemKey: ch(0).itemKey,
      zapList: ch(0).zapList,
    });
    expect(again?.origin).toBeUndefined();
    t.live.failLoad({ kind: 'network' });
    await settle();
    expect(t.finder.calls).toHaveLength(2);
    expect(stateOf(t)).toMatchObject({ s: 'none', failure: { ctx: again } });
  });

  it("A15: a copy that played fails later (after US-24's tries, or replayed by previous channel): failure.ctx is the copy's; the find goes from ctx.origin, which leaves out the origin's account, with the copy's account in `exclude`; Try again plays the origin (A14)", async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(1), copyOf(channel(1), B));
    await failsToStart(t, ch(0));
    await copyPlays(t);
    const copy = controllerCtx(t);
    await breaksAfterTries(t);
    expect(stateOf(t)).toMatchObject({ s: 'none', failure: { ctx: copy } });
    expect(lastOf(t.finder.calls)?.origin).toEqual({ accountId: A, item: channel(1) });
    expect(lastOf(t.finder.calls)?.opts.exclude).toContain(B);
    void t.policy.retryOrigin();
    await settle();
    expect(controllerCtx(t)).toEqual({
      accountId: A,
      item: channel(1),
      itemKey: ch(0).itemKey,
      zapList: ch(0).zapList,
    });
    await copyPlays(t);
  });
});

// ---------------------------------------------------------------------------------------------
// Ask me and Do nothing
// ---------------------------------------------------------------------------------------------

describe('Ask me and Do nothing (ADR-0020 §3.4, §3.5)', () => {
  it('B1: ask: on a trigger, looking, then offers with up to 3 candidates (exact first, then likely, then differs); nothing plays by itself', async () => {
    const t = await setup({ accounts: [...ABCD(), view(E, 5)] });
    expect(t.policy.mode.get()).toBe('ask');
    const likely = copyOf(channel(1), B, { level: 'likely' });
    const exact = copyOf(channel(1), C);
    const second = copyOf(channel(1), C, { n: 1 });
    const differs = copyOf(channel(1), D, { level: 'differs' });
    const last = copyOf(channel(1), E, { level: 'differs' });
    t.finder.give(channel(1), likely, exact, second, differs, last);
    await failsToStart(t, ch(0));
    expect(t.seen).toEqual(['idle', 'looking', 'offers']);
    expect(t.finder.calls[0]?.opts.mode).toBe('all');
    // One "Play from" per account, its best copy.
    expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [exact, likely, differs] });
    await t.spec.h.time.run(60_000);
    expect(resolvedAccounts(t)).toEqual([A]);
    expect(t.pc.state.get().s).toBe('failed');
  });

  it('B2: ask: nothing found: state none with no tried account', async () => {
    const t = await setup();
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toEqual({
      s: 'none',
      failure: { ctx: ch(0), error: appError('STREAM_FAILED', 'play'), external: ['copy-link'] },
      tried: [],
    });
    expect(lineOf(stateOf(t))).toEqual({ line: 'not-found', accounts: [] });
  });

  it('B3: ask: choose(offer) plays it like an automatic try (lease, origin, position)', async () => {
    const t = await setup();
    const item = film();
    const offer = copyOf(item, B);
    t.finder.give(item, offer);
    const origin = vodContext(item, 2_530);
    await playing(t, origin);
    await breaksAfterTries(t, t.vod);
    expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [offer] });
    const chosen = t.policy.choose(offer);
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 1 });
    await settle();
    expect(controllerCtx(t)).toEqual({
      accountId: B,
      item: offer.item,
      itemKey: offer.itemKey,
      langHint: offer.langHint,
      startAtSec: 2_530,
      origin: { accountId: A, itemKey: origin.itemKey, item },
    });
    expect(t.spec.h.meter.maxOpen).toBe(1);
    await copyPlays(t, t.vod);
    await chosen;
    expect(stateOf(t)).toEqual({ s: 'idle' });
    expect(t.policy.notice.get()).toBe(B);
  });

  describe('B3b: ask: the chosen offer and Try again start where the failed play started (§3.3 item 3), not where an earlier play of the same film was (A3b)', () => {
    it.each(STARTED_AGAIN)('%s', async (_, startAt) => {
      const t = await setup();
      const item = film();
      const offer = copyOf(item, B);
      t.finder.give(item, offer);
      await playing(t, vodContext(item, 2_530));
      await t.pc.stop('back');
      await settle();

      const again = vodContext(item, startAt);
      await failsToStart(t, again);
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [offer] });
      void t.policy.choose(offer);
      await settle();
      expect(controllerCtx(t)).toEqual({
        accountId: B,
        item: offer.item,
        itemKey: offer.itemKey,
        langHint: offer.langHint,
        ...(startAt === undefined ? {} : { startAtSec: startAt }),
        origin: { accountId: A, itemKey: again.itemKey, item },
      });
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });

      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({
        accountId: A,
        item,
        itemKey: again.itemKey,
        ...(startAt === undefined ? {} : { startAtSec: startAt }),
      });
      expect(lastLoad(t.vod)).toMatch(loadsAt(startAt));
      await copyPlays(t, t.vod);
    });
  });

  it('B4: off: no find on a failure, so no request to another account; state stays idle', async () => {
    const t = await setup({ mode: 'off' });
    t.finder.give(channel(1), copyOf(channel(1), B));
    await failsToStart(t, ch(0));
    expect(t.seen).toEqual(['idle']);
    expect(t.finder.calls).toEqual([]);
    expect(resolvedAccounts(t)).toEqual([A]);
  });

  it('B5: setMode applies at once and stores the Setting; a failed write restores and rejects', async () => {
    const t = await setup();
    const saving = t.policy.setMode('auto');
    expect(t.policy.mode.get()).toBe('auto');
    await saving;
    expect(t.db.rows.get(`${LIBRARY_STORES.settings}/${OTHER_SOURCES_SETTING}`)).toEqual({
      key: OTHER_SOURCES_SETTING,
      value: 'auto',
      updatedAt: t.spec.h.deps.clock.now(),
    });
    t.db.failWrites = true;
    const failing = t.policy.setMode('off');
    expect(t.policy.mode.get()).toBe('off');
    await expect(failing).rejects.toMatchObject({ error: { code: 'STORAGE_FULL' } });
    expect(t.policy.mode.get()).toBe('auto');
  });

  it("B6: a stored value that isn't a mode is ignored: Switch automatically; a stored choice is kept", async () => {
    const key = `${LIBRARY_STORES.settings}/${OTHER_SOURCES_SETTING}`;
    const t = await setup({ mode: null });
    t.db.rows.set(key, { key: OTHER_SOURCES_SETTING, value: 'sometimes', updatedAt: 0 });
    await t.policy.load();
    expect(t.policy.mode.get()).toBe('auto');
    // Chosen before J9 made the default "Switch automatically": this device keeps it.
    t.db.rows.set(key, { key: OTHER_SOURCES_SETTING, value: 'ask', updatedAt: 0 });
    await t.policy.load();
    expect(t.policy.mode.get()).toBe('ask');
    t.db.rows.set(key, { key: OTHER_SOURCES_SETTING, value: 'off', updatedAt: 0 });
    await t.policy.load();
    expect(t.policy.mode.get()).toBe('off');

    // A choice made before the read ends wins over it.
    const u = await setup({ mode: null });
    u.db.rows.set(key, { key: OTHER_SOURCES_SETTING, value: 'off', updatedAt: 0 });
    const reading = u.policy.load();
    await u.policy.setMode('ask');
    await reading;
    expect(u.policy.mode.get()).toBe('ask');
  });

  it("B7: ask: a chosen offer that fails brings state offers back without it, with the run's `failure` unchanged; no new find starts", async () => {
    const t = await setup();
    const fromB = copyOf(channel(1), B);
    const secondB = copyOf(channel(1), B, { n: 1, level: 'likely' });
    const fromC = copyOf(channel(1), C);
    t.finder.give(channel(1), fromB, secondB, fromC);
    await failsToStart(t, ch(0));
    const before = stateOf(t);
    expect(before).toMatchObject({ s: 'offers', offers: [fromB, fromC] });
    const failure = before.s === 'offers' ? before.failure : null;
    void t.policy.choose(fromB);
    await settle();
    await copyFails(t);
    expect(stateOf(t)).toEqual({ s: 'offers', failure, offers: [fromC, secondB] });
    expect(t.finder.calls).toHaveLength(1);
    void t.policy.choose(fromC);
    await settle();
    await copyFails(t);
    void t.policy.choose(secondB);
    await settle();
    await copyFails(t);
    expect(stateOf(t)).toEqual({ s: 'none', failure, tried: [B, C] });
    expect(t.finder.calls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// The manual list
// ---------------------------------------------------------------------------------------------

describe('the manual list (ADR-0020 §3.7)', () => {
  it("C1: list(signal) while a copy or the origin plays runs an `all` find for the origin; the sheet's close aborts it", async () => {
    const t = await setup({ mode: 'auto' });
    const copy = copyOf(channel(1), B);
    t.finder.give(channel(1), copy);
    t.finder.answer({ state: 'too-large', accountId: C });
    await playing(t, ch(0));
    const sheet = new AbortController();
    const list = t.policy.list(sheet.signal);
    expect(list?.origin).toEqual({ accountId: A, itemKey: ch(0).itemKey, item: channel(1) });
    expect(list?.playing).toEqual({ accountId: A, itemKey: ch(0).itemKey });
    expect(list?.rows.get().map((row) => row.word)).toEqual(['looking', 'looking']);
    await expect(list?.done).resolves.toEqual([
      { accountId: B, copies: [copy], word: null, busy: false },
      { accountId: C, copies: [], word: 'too-large', busy: false },
    ]);
    expect(t.finder.calls[0]?.origin).toEqual({ accountId: A, item: channel(1) });
    expect(t.finder.calls[0]?.opts).toEqual({ mode: 'all', exclude: [], signal: sheet.signal });
    sheet.abort();
    expect(t.finder.calls[0]?.opts.signal?.aborted).toBe(true);

    // A copy playing: the same origin, the copy marked as the one playing.
    await breaksAfterTries(t);
    await copyPlays(t);
    const again = t.policy.list(new AbortController().signal);
    expect(again?.origin.accountId).toBe(A);
    expect(again?.playing).toEqual({ accountId: B, itemKey: copy.itemKey });
    await again?.done;
    expect(lastOf(t.finder.calls)?.origin).toEqual({ accountId: A, item: channel(1) });
    expect(lastOf(t.finder.calls)?.opts.mode).toBe('all');
  });

  it('C2: list() is null while nothing plays or failed', async () => {
    const t = await setup();
    expect(t.policy.list(new AbortController().signal)).toBeNull();
    await playing(t, ch(0));
    expect(t.policy.list(new AbortController().signal)).not.toBeNull();
    await t.pc.stop('back');
    expect(t.policy.list(new AbortController().signal)).toBeNull();
    await settle();
  });

  it("C3: choose(row) plays the copy from where the film is and ends its account's out mark; choosing the origin's own account is retryOrigin(): the origin without an origin", async () => {
    const t = await setup({ mode: 'auto' });
    // B out: one of its own channels failed ACCOUNT_EXPIRED.
    t.answers.set(B, 'ACCOUNT_EXPIRED');
    await failsToStart(t, ownContext(copyOf(channel(4), B)));
    const item = film();
    const row = copyOf(item, B);
    expect(t.policy.refuse(ownContext(row))?.code).toBe('ACCOUNT_EXPIRED');
    t.answers.delete(B);
    t.finder.give(item, row);
    const origin = vodContext(item, 2_530);
    await playing(t, origin);
    await t.policy.list(new AbortController().signal)?.done;
    void t.policy.choose(row);
    expect(t.policy.refuse(ownContext(row))).toBeNull();
    await settle();
    expect(controllerCtx(t)).toMatchObject({
      accountId: B,
      startAtSec: 2_530,
      origin: { accountId: A, itemKey: origin.itemKey },
    });
    expect(lastLoad(t.vod)).toMatch(/ at=2530$/);
    await copyPlays(t, t.vod);
    expect(t.policy.notice.get()).toBe(B);

    // The origin's own row: Try again, the origin itself.
    void t.policy.choose({ ...row, accountId: A, itemKey: origin.itemKey, item });
    await settle();
    expect(controllerCtx(t)).toEqual({
      accountId: A,
      item,
      itemKey: origin.itemKey,
      startAtSec: 2_530,
    });
    expect(t.policy.notice.get()).toBeNull();
    await copyPlays(t, t.vod);
  });

  it('C4: a busy account is still offered (try first); its row says In use elsewhere', async () => {
    const t = await setup();
    t.answers.set(B, 'ACCOUNT_BUSY');
    // One of B's own channels: refused, then refused again by the busy retry (03 §6.1).
    void t.pc.play(ownContext(copyOf(channel(4), B)));
    await flush();
    t.live.failLoad({ kind: 'network' });
    await settle();
    await t.spec.h.time.run(3_000);
    t.live.failLoad({ kind: 'network' });
    await settle();
    expect(t.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_BUSY' } });
    expect(t.policy.busy.get()).toEqual([B]);
    const copy = copyOf(channel(1), B);
    t.finder.give(channel(1), copy);
    await playing(t, ch(0));
    const list = t.policy.list(new AbortController().signal);
    await expect(list?.done).resolves.toEqual([
      { accountId: B, copies: [copy], word: null, busy: true },
      { accountId: C, copies: [], word: 'not-found', busy: false },
    ]);
    await t.spec.h.time.run(OTHER_SOURCES_LIMITS.busySkipMs);
    expect(list?.rows.get()[0]).toMatchObject({ accountId: B, busy: false });
  });

  it("C5: list() on a grouped Live TV row: the row's sources stand first, at once, and the others are looked for under them (CORE-21c)", async () => {
    const fromC = copyOf(channel(1), C);
    const fromD = copyOf(channel(1), D, { level: 'likely' });
    const t = await setup({
      accounts: [...ABCD(), view(E, 5, { status: { state: 'expired', checkedAt: 0 } })],
      deps: { sourcesOf: () => [fromC] },
    });
    t.finder.give(channel(1), fromD);
    t.finder.answer({ state: 'skipped', accountId: E, why: 'expired' });
    await playing(t, ch(0));
    const list = t.policy.list(new AbortController().signal);
    const first = { accountId: C, copies: [fromC], word: null, busy: false };
    const seen: unknown[] = [];
    list?.rows.subscribe((rows) => seen.push(rows[0]));
    expect(list?.rows.get().map(({ accountId }) => accountId)).toEqual([C, B, D, E]);
    expect(list?.rows.get()[0]).toEqual(first);
    await expect(list?.done).resolves.toEqual([
      first,
      { accountId: B, copies: [], word: 'not-found', busy: false },
      { accountId: D, copies: [fromD], word: null, busy: false },
      { accountId: E, copies: [], word: 'expired', busy: false },
    ]);
    expect(list?.rows.get()).toHaveLength(4);
    // Whatever came, the row that was there first hasn't moved.
    for (const row of seen) expect(row).toEqual(first);
    expect(t.finder.calls.map(({ opts }) => [opts.mode, opts.exclude])).toEqual([['all', [C]]]);
  });

  it("the sheet's words: Didn't answer, Disabled, Login missing; an episode with no known place is looked for nowhere, with no find", async () => {
    const t = await setup({
      accounts: ABCD(),
      deps: { episodePlace: () => Promise.resolve(null) },
    });
    t.finder.answer({
      state: 'failed',
      accountId: B,
      error: appError('PROVIDER_DOWN', 'load-category'),
    });
    t.finder.answer({ state: 'skipped', accountId: C, why: 'disabled' });
    t.finder.answer({ state: 'skipped', accountId: D, why: 'no-secrets' });
    await playing(t, ch(0));
    const words = await t.policy.list(new AbortController().signal)?.done;
    expect(words?.map((row) => row.word)).toEqual(['no-answer', 'disabled', 'login-missing']);
    await playing(t, { ...vodContext(episode('301')), seriesId: '50' });
    const none = await t.policy.list(new AbortController().signal)?.done;
    expect(none?.map((row) => row.word)).toEqual(['partly', 'partly', 'partly']);
    expect(t.finder.calls).toHaveLength(1);
  });

  it('an account that was looked at in part says so, not "Not found" (CORE-21)', async () => {
    const t = await setup();
    t.finder.answer({ state: 'not-found', accountId: B, partly: true });
    await playing(t, vodContext(film()));
    const rows = await t.policy.list(new AbortController().signal)?.done;
    expect(rows?.map((row) => row.word)).toEqual(['partly', 'not-found']);
  });
});

// ---------------------------------------------------------------------------------------------
// Several providers (CORE-21)
// ---------------------------------------------------------------------------------------------

describe('what "Not in your other accounts" may not hide (CORE-21)', () => {
  const partly: AccountSearch = { state: 'not-found', accountId: B, partly: true };
  const tooLarge: AccountSearch = { state: 'too-large', accountId: B };
  const failed: AccountSearch = {
    ...{ state: 'failed', accountId: B },
    error: appError('PROVIDER_DOWN', 'load-categories'),
  };
  const noLogin: AccountSearch = { state: 'skipped', accountId: B, why: 'no-secrets' };
  const expired = { state: 'expired', checkedAt: 0 } as const;
  const disabled = { state: 'disabled', checkedAt: 0 } as const;

  describe.each(['ask', 'auto'] as const)('%s', (mode) => {
    it.each([
      ['looked at in part', partly],
      ['too big', tooLarge],
      ['no answer', failed],
      ['login missing', noLogin],
    ])('one account couldn’t be searched whole (%s): it says so', async (_, row) => {
      const t = await setup({ mode });
      t.finder.answer(row);
      await failsToStart(t, vodContext(film()));
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [], doubt: 'partly' });
      expect(lineOf(stateOf(t))).toEqual({ line: 'partly', accounts: [] });
    });

    it.each([
      ['expired', expired],
      ['disabled', disabled],
    ])('one account is %s, so left out: it says so, for a channel too', async (why, status) => {
      const left = [view(A, 1), view(B, 2, { status }), view(C, 3)];
      const t = await setup({ mode, accounts: left });
      // As the finder answers: `auto` leaves it out itself.
      const out: AccountSearch = {
        state: 'skipped',
        accountId: B,
        why: why as 'expired' | 'disabled',
      };
      t.finder.answer(out);
      await failsToStart(t, vodContext(film()));
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [], doubt: 'partly' });

      const grouped = await setup({ mode, accounts: left, deps: { sourcesOf: () => [] } });
      grouped.finder.answer(out);
      await failsToStart(grouped, ch(0));
      expect(stateOf(grouped)).toMatchObject({ s: 'none', tried: [], doubt: 'partly' });
    });

    it('all of them searched whole: nothing is added', async () => {
      const t = await setup({ mode });
      await failsToStart(t, vodContext(film()));
      expect(stateOf(t)).not.toHaveProperty('doubt');
      expect(lineOf(stateOf(t))?.line).toBe('not-found');
    });

    it.each([
      ['by the finder', {}],
      ['from a row of Live TV', { deps: { sourcesOf: () => [] } }],
    ])('a channel, looked for %s: in none of them, or in part (CORE-21c)', async (_, more) => {
      const t = await setup({ mode, ...more });
      await failsToStart(t, ch(0));
      expect(lineOf(stateOf(t))).toEqual({ line: 'not-found', accounts: [] });
      t.finder.answer(partly);
      await failsToStart(t, ch(1));
      expect(lineOf(stateOf(t))).toEqual({ line: 'partly', accounts: [] });
    });
  });

  it.each(['ACCOUNT_BUSY', 'PROVIDER_UNREACHABLE'] as const)(
    'auto: an account that answered %s for one film isn’t asked for the next one, and it says so',
    async (code) => {
      const t = await setup({ mode: 'auto' });
      const [first, second] = [film('501'), film('502')];
      t.finder.give(first, copyOf(first, B));
      t.finder.give(second, copyOf(second, B));
      t.answers.set(B, code);
      await failsToStart(t, vodContext(first));
      await copyFails(t, t.vod);
      expect(lineOf(stateOf(t))).toEqual({ line: 'also-tried', accounts: [B] });
      await failsToStart(t, vodContext(second));
      expect(lastOf(t.finder.calls)?.opts.exclude).toEqual([B]);
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [], doubt: 'partly' });
    },
  );

  it('an account that doesn’t answer isn’t asked at each failure; the list asks it', async () => {
    const t = await setup({ mode: 'auto' });
    await failsToStart(t, vodContext(film()));
    await t.policy.list(new AbortController().signal)?.done;
    await t.policy.setMode('ask');
    await failsToStart(t, vodContext(film()));
    expect(t.finder.calls.map(({ opts }) => [opts.mode, opts.skipSilent])).toEqual([
      ['first', true],
      ['all', undefined],
      ['all', true],
    ]);
  });

  it('auto: a copy that isn’t sure isn’t played, and the words lead to the list', async () => {
    const t = await setup({ mode: 'auto' });
    const item = film();
    t.finder.answer(partly);
    t.finder.give(item, copyOf(item, C, { level: 'likely' }));
    await failsToStart(t, vodContext(item));
    expect(resolvedAccounts(t)).toEqual([A]);
    expect(stateOf(t)).toMatchObject({ s: 'none', tried: [], doubt: 'unsure' });
    expect(lineOf(stateOf(t))).toEqual({ line: 'unsure', accounts: [] });
  });

  it('auto: after a try, the words are those of the tries', async () => {
    const t = await setup({ mode: 'auto' });
    const item = film();
    t.finder.answer({ ...partly, accountId: C });
    t.finder.give(item, copyOf(item, B));
    await failsToStart(t, vodContext(item));
    await copyFails(t, t.vod);
    expect(lineOf(stateOf(t))).toEqual({ line: 'also-tried', accounts: [B] });
  });
});

describe('another server first (CORE-21)', () => {
  const item = film();
  const mine = vodContext(item);
  /** Account `id`'s copy, on account A's own server. */
  const besideMine = (id: AccountId, of: ItemSummary = item): SourceCandidate => {
    const copy = copyOf(of, id);
    const library = splitItemKey(mine.itemKey)?.libraryKey as LibraryKey;
    return { ...copy, itemKey: itemKeyOf(library, of.kind, copy.item.id) };
  };

  it('auto: each find is told whose stream or server has failed so far', async () => {
    const t = await setup({ mode: 'auto', accounts: ABCD() });
    t.finder.give(item, copyOf(item, B), copyOf(item, C));
    await failsToStart(t, mine);
    await copyFails(t, t.vod);
    expect(t.finder.calls.map(({ opts }) => opts.refused)).toEqual([[A], [A, B]]);
  });

  it('auto: a server that nobody reaches is one of them', async () => {
    const t = await setup({ mode: 'auto' });
    t.answers.set(A, 'PROVIDER_UNREACHABLE');
    await failsToStart(t, mine);
    expect(t.finder.calls.map(({ opts }) => opts.refused)).toEqual([[A]]);
  });

  it.each(['ACCOUNT_BUSY', 'ACCOUNT_EXPIRED', 'AUTH_REFUSED'] as const)(
    'auto: %s says nothing of the server: its other accounts keep their place',
    async (code) => {
      const t = await setup({ mode: 'auto' });
      t.answers.set(A, code);
      await failsToStart(t, mine);
      if (code === 'ACCOUNT_BUSY') {
        // The busy retry.
        await t.spec.h.time.run(3_000);
        await copyFails(t, t.vod);
      }
      expect(t.finder.calls.map(({ opts }) => opts.refused)).toEqual([[]]);
    },
  );

  it('ask: the three offers begin with the other servers’, within a level', async () => {
    const t = await setup({ accounts: [...ABCD(), view(E, 5)] });
    const [inB, inC, inD, inE] = [besideMine(B), besideMine(C), copyOf(item, D), copyOf(item, E)];
    t.finder.give(item, inB, inC, inD, { ...inE, level: 'likely' });
    await failsToStart(t, mine);
    expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [inD, inB, inC] });
  });

  describe('offers, as they are found (CORE-21b)', () => {
    /** The finder's rows, told by the test; one account is looked in until `end`. */
    async function telling() {
      const last: AccountSearch = { state: 'looking', accountId: idOf(7) };
      const results = writable<readonly AccountSearch[]>([last]);
      let end = (): void => undefined;
      const signals: (AbortSignal | undefined)[] = [];
      const find = (_: FindOrigin, { signal }: FindOpts): FindRun => {
        signals.push(signal);
        return {
          results,
          done: new Promise((resolve) => {
            end = () => {
              results.set(results.get().filter((row) => row !== last));
              resolve(results.get());
            };
          }),
        };
      };
      const t = await setup({
        accounts: [...ABCD(), view(E, 5), view(idOf(6), 6)],
        deps: { finder: { find } },
      });
      await failsToStart(t, mine);
      const tell = async (...copies: SourceCandidate[]): Promise<void> => {
        const rows = copies.map((copy): AccountSearch => {
          return { state: 'found', accountId: copy.accountId, candidates: [copy] };
        });
        results.set([...rows, ...results.get()]);
        await settle();
      };
      const shown = () => {
        const st = stateOf(t);
        return st.s === 'offers' ? [st.offers, st.looking === true] : st.s;
      };
      return { t, tell, shown, signals, end: () => (end(), settle()) };
    }
    const at = (id: AccountId, level: MatchLevel = 'exact') => copyOf(item, id, { level });

    it('one keeps its place whatever comes; the last place waits for a sure copy, which ends the look', async () => {
      const { t, tell, shown, signals } = await telling();
      expect(stateOf(t)).toMatchObject({ s: 'looking', offering: true });
      await tell(at(E, 'likely'));
      expect(shown()).toEqual([[at(E, 'likely')], true]);
      await tell(at(D, 'differs'));
      await tell(at(C, 'likely'));
      expect(shown()).toEqual([[at(E, 'likely'), at(D, 'differs')], true]);
      await tell(at(B));
      const offers = [at(E, 'likely'), at(D, 'differs'), at(B)];
      expect(shown()).toEqual([offers, false]);
      expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
      const states = t.seen.length;
      // A fourth: nothing changes on the screen.
      await tell(at(idOf(6)));
      expect(t.seen).toHaveLength(states);
    });

    it('only Ask me’s look brings offers one by one', async () => {
      const t = await setup({ mode: 'auto' });
      const offering: unknown[] = [];
      t.policy.state.subscribe((st) => {
        if (st.s === 'looking') offering.push(st.offering);
      });
      await failsToStart(t, mine);
      expect(offering).toEqual([undefined]);
    });

    it('a grouped channel’s row gives the first ones at once, and the look goes on for the others (CORE-21c)', async () => {
      const [inB, inC] = [copyOf(channel(1), B), copyOf(channel(1), C, { level: 'likely' })];
      const t = await setup({ accounts: ABCD(), deps: { sourcesOf: () => [inB] } });
      t.finder.give(channel(1), inC);
      t.finder.hold = true;
      await failsToStart(t, ch(0));
      expect(t.seen).toEqual(['idle', 'looking', 'offers']);
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [inB], looking: true });
      expect(t.finder.calls.map(({ opts }) => [opts.mode, opts.exclude])).toEqual([['all', [B]]]);
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [inB, inC] });
      expect(stateOf(t)).not.toHaveProperty('looking');
    });

    it('a row that fills the three places ends the look: nobody is asked (CORE-21c)', async () => {
      const sources = [B, C, D].map((id) => copyOf(channel(1), id));
      const t = await setup({
        accounts: [...ABCD(), view(E, 5)],
        deps: { sourcesOf: () => sources },
      });
      await failsToStart(t, ch(0));
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: sources });
      expect(t.finder.calls).toEqual([]);
    });

    it('three of them: the look ends; it goes on when the one chosen doesn’t play', async () => {
      const { t, tell, shown, signals } = await telling();
      await tell(at(B), at(C), at(D));
      expect(shown()).toEqual([[at(B), at(C), at(D)], false]);
      expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
      void t.policy.choose(at(C));
      await settle();
      await copyFails(t, t.vod);
      expect(shown()).toEqual([[at(B), at(D)], true]);
      await tell(at(E));
      expect(shown()).toEqual([[at(B), at(D), at(E)], false]);
      expect(signals.map((signal) => signal?.aborted)).toEqual([true, true]);
    });

    it('once every account has answered, the places left go to the best', async () => {
      const { tell, shown, end } = await telling();
      await tell(at(B, 'differs'));
      await tell(at(C, 'differs'));
      await tell(at(D, 'differs'));
      await tell(at(E, 'likely'));
      expect(shown()).toEqual([[at(B, 'differs'), at(C, 'differs')], true]);
      await end();
      const offers = [at(B, 'differs'), at(C, 'differs'), at(E, 'likely')];
      expect(shown()).toEqual([offers, false]);
    });
  });

  it.each([
    ['the one named 4K first', film('501'), 'C'],
    ['but not after a 4K one that failed', { ...film('501'), name: 'Film 501 UHD' }, 'B'],
  ])('auto: of two sure copies on other servers, %s', async (_, failing, best) => {
    const t = await setup({ mode: 'auto', accounts: ABCD() });
    const in4K = copyOf(failing, C);
    const plain = copyOf({ ...failing, name: 'Film 501' }, B);
    t.finder.answer({ state: 'found', accountId: B, candidates: [plain] });
    const named = { ...in4K, item: { ...in4K.item, name: 'Film 501 4K' } };
    t.finder.answer({ state: 'found', accountId: C, candidates: [named] });
    await failsToStart(t, vodContext(failing));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: best === 'C' ? C : B });
  });

  it('auto, a grouped channel: its row’s source on another server is tried first', async () => {
    const [near, far] = [besideMine(B, channel(1)), copyOf(channel(1), C)];
    const t = await setup({ mode: 'auto', deps: { sourcesOf: () => [near, far] } });
    await failsToStart(t, ch(0));
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C, attempt: 1 });
    await copyFails(t);
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 2 });
    await copyPlays(t);
  });
});

// ---------------------------------------------------------------------------------------------
// One stream and the library
// ---------------------------------------------------------------------------------------------

describe('one stream and the library (ADR-0020 §3.8, §3.9)', () => {
  it("D1: after every scenario maxOpen ≤ 1: the failed or playing stream is detached before the copy's first request (G1)", async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), B, { n: 1 }));
    t.finder.give(channel(1), copyOf(channel(1), C));
    await playing(t, ch(0));
    await breaksAfterTries(t);
    await copyFails(t);
    await copyFails(t);
    await copyPlays(t);
    const log = t.spec.h.meter.events;
    // Every request after the first comes right after the detach of the stream before it.
    const before = log.flatMap((e, i) => (e.type === 'request' && i > 0 ? [log[i - 1]?.type] : []));
    expect(before).toEqual(new Array<string>(6).fill('detached'));
    expect(log.filter((e) => e.type === 'request')).toHaveLength(7);
    expect(t.spec.h.meter.maxOpen).toBe(1);
    expect(t.spec.h.meter.openCount).toBe(1);
  });

  it("D2: the policy takes no hold: a copy's session is held by PlayHolds at each resolve (sources.test.ts H1-H4), released when playback leaves that account", async () => {
    const p = await heldPool();
    const t = await setup({
      mode: 'auto',
      accounts: [view(p.a, 1), view(p.b, 2)],
      spec: { deps: { resolver: p.holds.resolver } },
    });
    const stop = p.holds.follow(t.pc.state);
    t.finder.give(channel(1), copyOf(channel(1), p.b));
    await failsToStart(t, { ...ch(0), accountId: p.a });
    // Account 2's session opened before its copy's resolve.
    expect(p.pool.events).toEqual(['open:1', 'resolve:1', 'open:2', 'resolve:2']);
    await copyPlays(t);
    expect(p.pool.pool.open.get()).toContain(p.b);
    await t.pc.stop('back');
    await settle();
    p.pool.clock.advance(IDLE);
    await settle();
    expect(p.pool.events).toEqual(['open:1', 'resolve:1', 'open:2', 'resolve:2', 'close:2']);
    stop();
    p.done();
  });

  it("D3: the classifier checks the copy's account (ctx.accountId) through SessionService.refreshStatus(id, 'play-refused')", async () => {
    const asked: AccountId[] = [];
    // The root's check is SessionService.refreshStatus(id, 'play-refused'); this one records it.
    const refreshStatus = (id: AccountId, reason: 'play-refused') => {
      asked.push(id);
      expect(reason).toBe('play-refused');
      return Promise.resolve({ state: id === B ? ('expired' as const) : ('active' as const) });
    };
    const classify = createFailureClassifier({
      online: writable(true),
      check: (id) => refreshStatus(id, 'play-refused'),
    });
    const t = await setup({ mode: 'auto', spec: { deps: { classify } } });
    t.finder.give(channel(1), copyOf(channel(1), B));
    void t.pc.play(ch(0));
    await flush();
    t.live.failLoad({ kind: 'http', httpStatus: 404 });
    await settle();
    expect(stateOf(t)).toMatchObject({
      s: 'trying',
      failure: { error: { code: 'TITLE_REMOVED' } },
    });
    expect(asked).toEqual([]);
    await copyFails(t);
    expect(asked).toEqual([B]);
    expect(t.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_EXPIRED' } });
    expect(t.policy.refuse(ownContext(copyOf(channel(2), B)))?.code).toBe('ACCOUNT_EXPIRED');
  });

  it('D4: logs carry tries and codes only: no nickname, host, title, AccountId, provider.example, USER or PASS', async () => {
    const t = await setup({ mode: 'auto' });
    t.answers.set(B, 'ACCOUNT_BUSY');
    t.finder.give(channel(1), copyOf(channel(1), B), copyOf(channel(1), C));
    await playing(t, ch(0));
    await breaksAfterTries(t);
    await copyFails(t);
    await copyPlays(t);
    await t.policy.setMode('ask');
    const text = t.spec.h.logger.text();
    expect(text).toContain('other sources: trying');
    expect(text).toContain('other sources: switched');
    for (const leak of [
      'Example',
      'provider.example',
      'pro•••',
      'Channel',
      'USER',
      'PASS',
      A,
      B,
      C,
    ]) {
      expect(text).not.toContain(leak);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The controller with an origin
// ---------------------------------------------------------------------------------------------

describe('the controller with an origin (ADR-0020 §6; PLY-28, after CORE-01b)', () => {
  it('E1: a start whose context has an origin gets no busy retry (DESIGN.md §6.5)', async () => {
    const t = await setup({ mode: 'off' });
    t.answers.set(B, 'ACCOUNT_BUSY');
    const copy = copyOf(channel(1), B);
    const withOrigin: PlayContext = {
      ...ownContext(copy),
      origin: { accountId: A, itemKey: ch(0).itemKey, item: channel(1) },
    };
    await failsToStart(t, withOrigin);
    expect(t.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_BUSY' } });
    expect(resolvedAccounts(t)).toEqual([B]);
    // Without an origin: one retry, 3 s later (03 §6.1).
    await failsToStart(t, ownContext(copy));
    expect(t.pc.state.get().s).not.toBe('failed');
    await t.spec.h.time.run(3_000);
    expect(resolvedAccounts(t)).toEqual([B, B, B]);
    t.live.failLoad({ kind: 'network' });
    await settle();
    expect(t.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_BUSY' } });
  });

  it("E2: while a copy plays the resume saver writes under origin.itemKey (its libraryKey, origin.item.kind), seriesId = origin.seriesId, snapshot of origin.item with origin.langHint and origin.seriesId; never the copy's series ID or tags", () => {
    const chosen = episode('301');
    const copy = copyOf(chosen, B, { seriesId: '90', langHint: ['en'] });
    const ctx: PlayContext = {
      ...ownContext(copy),
      seriesId: '90',
      origin: {
        accountId: A,
        itemKey: keyOf(chosen),
        item: chosen,
        seriesId: '50',
        langHint: ['ar'],
      },
    };
    const at = { current: 600, duration: 2_400 };
    const expected = {
      itemKey: keyOf(chosen),
      libraryKey: progressInputOf(vodContext(chosen), at)?.libraryKey,
      kind: 'episode',
      positionSec: 600,
      durationSec: 2_400,
      seriesId: '50',
      snapshot: itemSnapshotOf(chosen, { langTags: ['ar'], seriesId: '50', durationSec: 2_400 }),
    };
    expect(progressInputOf(ctx, at)).toEqual(expected);
    const recorded: unknown[] = [];
    const saver = createResumeSaver({
      library: () => ({
        recordProgress: (input) => {
          recorded.push(input);
        },
        flush: () => Promise.resolve(),
      }),
      catalogueOf: () => null,
    });
    saver.position?.(ctx, at, 'pause');
    expect(recorded).toEqual([expected]);
    expect(JSON.stringify(recorded)).not.toContain('"90"');
    expect(JSON.stringify(recorded)).not.toContain('"en"');
  });

  it("E3: the next episode of a copy is read from origin.seriesId through CatalogueService (an episode's origin is the account in use's) and plays from the origin's account with origin.langHint and no origin; an origin of another account gives no next episode; its own failure goes through the policy again", async () => {
    const ep = (id: string, number: number): Episode => ({
      id,
      seriesId: '50',
      season: 1,
      number,
      container: 'mkv',
    });
    const detail: SeriesDetail = {
      id: '50',
      seasons: [{ number: 1 }],
      episodes: [ep('511', 1), ep('512', 2)],
      fetchedAt: 1,
    };
    const reads: string[] = [];
    const catalogue = {
      seriesDetail(id: string) {
        reads.push(id);
        return Promise.resolve({
          data: detail,
          fetchedAt: 1,
          stale: false,
          origin: 'cache' as const,
        });
      },
    };
    const itemOf = (e: Episode, _d: SeriesDetail, current: PlayContext): ItemSummary => ({
      kind: 'episode',
      id: e.id,
      name: `Episode ${String(e.number)}`,
      title: `Episode ${String(e.number)}`,
      categoryIds: current.item.categoryIds,
      container: e.container,
    });
    const chosen = episode('511');
    const copy = copyOf(chosen, B, { seriesId: '90', langHint: ['en'] });
    const current: PlayContext = {
      ...ownContext(copy),
      seriesId: '90',
      origin: {
        accountId: A,
        itemKey: keyOf(chosen),
        item: chosen,
        seriesId: '50',
        langHint: ['ar'],
      },
    };
    const here = createNextEpisodes({ catalogue, itemOf, catalogueAccount: () => A });
    const next = await here.resolve(current);
    expect(reads).toEqual(['50']);
    expect(next?.ctx).toEqual({
      accountId: A,
      item: itemOf(ep('512', 2), detail, vodContext(chosen)),
      itemKey: keyOf(episode('512')),
      seriesId: '50',
      langHint: ['ar'],
    });
    // An origin of another account than the catalogue's: no next episode, nothing read.
    const elsewhere = createNextEpisodes({ catalogue, itemOf, catalogueAccount: () => C });
    await expect(elsewhere.peek(current)).resolves.toBeNull();
    expect(reads).toEqual(['50']);

    // Its own failure: a run as for any failure.
    const t = await setup();
    const nextCtx = next?.ctx ?? vodContext(chosen);
    await failsToStart(t, nextCtx);
    expect(stateOf(t)).toMatchObject({ s: 'none', failure: { ctx: nextCtx } });
  });

  it('E4: a zap from a copy builds the next context from the zap list with no origin, from entry.accountId ?? the list’s account (ctx.origin?.accountId ?? ctx.accountId); CH+ then CH- after the settle delay comes back to the origin’s own account (previous channel is no zap: E7)', async () => {
    const copy = copyOf(channel(2), B);
    const base: PlayContext = {
      ...ownContext(copy),
      zapList: { listId: 'live:1', entries, index: 1 },
      origin: { accountId: A, itemKey: ch(1).itemKey, item: channel(2) },
    };
    expect(contextAt(base, 2)).toEqual({
      accountId: A,
      item: channel(3),
      itemKey: ch(2).itemKey,
      zapList: { listId: 'live:1', entries, index: 2 },
    });
    const named: readonly ZapEntry[] = entries.map((entry, i) =>
      i === 2 ? { ...entry, accountId: C } : entry,
    );
    const fromNamed: PlayContext = {
      ...base,
      zapList: { listId: 'live:1', entries: named, index: 1 },
    };
    expect(contextAt(fromNamed, 2)?.accountId).toBe(C);

    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(2), copy);
    await failsToStart(t, ch(1));
    await copyPlays(t);
    t.pc.zap(1);
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toEqual({
      accountId: A,
      item: channel(3),
      itemKey: ch(2).itemKey,
      zapList: { listId: 'live:1', entries, index: 2 },
    });
    await copyPlays(t);
    t.pc.zap(-1);
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toEqual({
      accountId: A,
      item: channel(2),
      itemKey: ch(1).itemKey,
      zapList: { listId: 'live:1', entries, index: 1 },
    });
    await copyPlays(t);
    expect(resolvedAccounts(t)).toEqual([A, B, A, A]);
  });

  it('E5: a grouped zap list whose entries name other accounts plays each from its own account, each resolve through PlayHolds: a CH+ to a row of account B 15 min after the list was read resolves (H2); previous channel crosses accounts', async () => {
    const p = await heldPool();
    const t = await setup({
      accounts: [view(p.a, 1), view(p.b, 2)],
      spec: { deps: { resolver: p.holds.resolver } },
    });
    const stop = p.holds.follow(t.pc.state);
    const bRow = copyOf(channel(2), p.b);
    const grouped: readonly ZapEntry[] = [
      { itemKey: ch(0).itemKey, item: channel(1) },
      { itemKey: bRow.itemKey, item: bRow.item, accountId: p.b },
    ];
    // Grouped Live TV read account 2's list under a lookup hold, then let it go; 15 min pass.
    (await p.pool.pool.hold(p.b, 'lookup', 'load-category')).release();
    p.pool.clock.advance(15 * 60_000);
    await settle();
    expect(p.pool.events).toEqual(['open:1', 'open:2', 'close:2']);
    const start: PlayContext = {
      accountId: p.a,
      item: channel(1),
      itemKey: ch(0).itemKey,
      zapList: { listId: 'grouped:1', entries: grouped, index: 0 },
    };
    await playing(t, start);
    t.pc.zap(1);
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toMatchObject({ accountId: p.b, itemKey: bRow.itemKey });
    await copyPlays(t);
    t.pc.previousChannel();
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toBe(start);
    await copyPlays(t);
    t.pc.previousChannel();
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toMatchObject({ accountId: p.b, itemKey: bRow.itemKey });
    await copyPlays(t);
    expect(p.pool.events).toEqual([
      'open:1',
      'open:2',
      'close:2',
      'resolve:1',
      'open:2',
      'resolve:2',
      'resolve:1',
      'resolve:2',
    ]);
    await t.pc.stop('back');
    stop();
    p.done();
  });

  it('E6: refuse(ctx) answering an error makes a start (play(), a settled zap, previous channel) request nothing (no resolve, no lease, no engine): failed with that error as a resolve failure (T2, T17 or T19), no busy retry; recovery tries, reopens and the busy retry never ask refuse', async () => {
    const asked: string[] = [];
    let out: AccountId | null = null;
    const refuse: RefuseStart = (ctx) => {
      asked.push(ctx.item.id);
      return ctx.accountId === out ? appError('ACCOUNT_DISABLED', 'play') : null;
    };
    const answers = new Map<AccountId, ErrorCode>();
    const spec = specs.open({
      timings: { watchdogMs: 0 },
      deps: { refuse, classify: scripted(answers) },
    });
    const trace: string[] = [];
    spec.pc.state.subscribe((st) => {
      trace.push(st.s === 'releasing' ? `releasing(${st.reason})` : st.s);
    });
    const live = spec.h.hlsjs.engine;
    const vod = spec.h.html5.engine;
    // T2: idle → failed, by play().
    out = A;
    await spec.pc.play(ch(0));
    expect(spec.pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'ACCOUNT_DISABLED', op: 'play' },
    });
    // T19: failed → failed, by a settled zap.
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', ctx: { itemKey: ch(1).itemKey } });
    expect(spec.h.provider.calls).toEqual([]);
    expect(spec.h.meter.events).toEqual([]);
    expect(spec.h.hlsjs.created).toBe(0);
    expect(trace).toEqual(['failed', 'failed']);
    // T17: playing → releasing → failed, by previous channel.
    out = null;
    for (const ctx of [ch(0), ch(3)]) {
      const done = spec.pc.play(ctx);
      await flush();
      live.firstFrame();
      await done;
    }
    out = A;
    spec.pc.previousChannel();
    await spec.h.time.run(400);
    expect(trace.slice(-3)).toEqual(['playing', 'releasing(zap)', 'failed']);
    expect(spec.pc.state.get()).toMatchObject({
      s: 'failed',
      ctx: { itemKey: ch(0).itemKey },
      error: { code: 'ACCOUNT_DISABLED' },
    });
    expect(spec.h.provider.calls.map((c) => c.target.id)).toEqual(['101', '104']);
    expect(spec.h.meter.openCount).toBe(0);

    // Recovery's tries, a reopen and the busy retry never ask it.
    out = null;
    asked.length = 0;
    const started = spec.pc.play(vodContext(film()));
    await flush();
    vod.firstFrame();
    await started;
    vod.emit('error', { kind: 'network' });
    await spec.h.time.run(RECOVERY_WAITS_MS[0] ?? 0);
    vod.firstFrame();
    await flush();
    expect(spec.pc.state.get().s).toBe('playing');
    vod.held = [[0, 10]];
    spec.pc.seekTo(1_000);
    await flush();
    expect(vod.loading).toBe(true);
    vod.firstFrame();
    await flush();
    expect(spec.pc.state.get().s).toBe('playing');
    answers.set(A, 'ACCOUNT_BUSY');
    void spec.pc.play(ch(2));
    await flush();
    live.failLoad({ kind: 'network' });
    await flush(100);
    await spec.h.time.run(3_000);
    live.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(2).itemKey } });
    expect(asked).toEqual([film().id, '103']);
  });

  it('a refuse hook that throws refuses nothing: the start goes on, and the throw is logged', async () => {
    const spec = specs.open({
      timings: { watchdogMs: 0 },
      deps: {
        refuse: () => {
          throw new Error('hook broke');
        },
      },
    });
    const done = spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.firstFrame();
    await done;
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(0).itemKey } });
    expect(spec.h.logger.text()).toContain('playback: refuse hook failed');
  });

  it("E7: the previous-channel history keeps each live context that reached starting whole, and compares (origin?.accountId ?? accountId, origin?.itemKey ?? itemKey): a copy that starts takes its failed origin's place, so previous channel goes to the channel before the failed one; previous channel back to the copy's channel replays the copy's context whole (its account, its origin), never the failed origin; a burst of presses back to the channel a copy plays requests nothing", async () => {
    const t = await setup({ mode: 'auto' });
    t.finder.give(channel(2), copyOf(channel(2), B));
    const first = ch(0);
    await playing(t, first);
    await failsToStart(t, ch(1));
    await copyPlays(t);
    const copy = controllerCtx(t);
    expect(copy).toMatchObject({ accountId: B, origin: { itemKey: ch(1).itemKey } });
    // Back goes to Channel 1, the channel before the failed one.
    t.pc.previousChannel();
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toBe(first);
    await copyPlays(t);
    // Back again: the copy's context whole, from B, with its origin.
    t.pc.previousChannel();
    await t.spec.h.time.run(400);
    expect(controllerCtx(t)).toBe(copy);
    await copyPlays(t);
    // A burst that comes back to the copy's channel (from the list: account A, no origin).
    const calls = resolvedIds(t).length;
    t.pc.zap(1);
    t.pc.zap(-1);
    await t.spec.h.time.run(400);
    expect(resolvedIds(t)).toHaveLength(calls);
    expect(controllerCtx(t)).toBe(copy);
    expect(t.pc.state.get().s).toBe('playing');
    expect(resolvedAccounts(t)).toEqual([A, A, B, A, B]);
  });

  it("E8: the banner's now/next for an entry or a copy of another account is asked with that account (NowNextLookup gets the account; GroupedLive.nowNext, also with grouped Live TV off), never from the account in use's catalogue", async () => {
    const asked: { readonly id: string; readonly accountId: AccountId | undefined }[] = [];
    const programmes: readonly Programme[] = [];
    const t = await setup({
      mode: 'auto',
      spec: {
        deps: {
          nowNext: (item, _signal, accountId) => {
            asked.push({ id: item.id, accountId });
            return Promise.resolve(programmes);
          },
        },
      },
    });
    const copy = copyOf(channel(1), B);
    t.finder.give(channel(1), copy);
    await failsToStart(t, ch(0));
    await copyPlays(t);
    expect(asked).toEqual([
      { id: '101', accountId: A },
      { id: copy.item.id, accountId: B },
    ]);
    const named: readonly ZapEntry[] = entries.map((entry, i) =>
      i === 1 ? { ...entry, accountId: C } : entry,
    );
    void t.pc.play({ ...ch(0), zapList: { listId: 'favourites', entries: named, index: 0 } });
    await flush();
    t.pc.zap(1);
    expect(asked.slice(2)).toEqual([
      { id: '101', accountId: A },
      { id: '102', accountId: C },
    ]);
    await t.spec.h.time.run(400);
    expect(lastOf(resolvedAccounts(t))).toBe(C);
    await copyPlays(t);
  });
});

// ---------------------------------------------------------------------------------------------
// The copies of a card (CORE-20; core/app/sources/cards/DESIGN.md §7): the names are the design's
// ---------------------------------------------------------------------------------------------

describe('the copies of a card (CORE-20)', () => {
  const named = (id: string, name: string): ItemSummary => ({
    ...film(id),
    name,
    title: 'Larkhollow',
    year: 2021,
  });
  const LARKHOLLOW = named('201', 'Larkhollow (2021)');
  /** Account `account`'s copy of a film or a series, as its list gives it. */
  const onCard = (account: AccountId, item: ItemSummary): AccountItem => {
    const libraryKey =
      account === A
        ? (splitItemKey(keyOf(item))?.libraryKey as LibraryKey)
        : libraryOfAccount(account);
    return {
      accountId: account,
      libraryKey,
      item,
      itemKey: itemKeyOf(libraryKey, item.kind, item.id),
      langHint: ['fr'],
    };
  };
  const mine = onCard(A, LARKHOLLOW);
  const mineIn4K = onCard(A, named('202', 'Larkhollow 4K (2021)'));
  const inB = onCard(B, named('801', 'FR - Larkhollow (2021)'));
  const inC = onCard(C, named('901', 'Larkhollow [FR] (2021)'));
  const CARD: TitleCard = { key: 'movie|larkhollow|2021', sources: [mine, mineIn4K, inB, inC] };
  /** `of` as the finder and the list give it. */
  const chosen = ({ accountId, item, itemKey, langHint }: AccountItem): SourceCandidate => ({
    accountId,
    item,
    itemKey,
    langHint,
    level: 'exact',
  });
  const ownOf = (copy: AccountItem): PlayContext => ownContext(chosen(copy));

  /** A policy that knows `cards`, with every minute recorded by the real saver. */
  async function carded(
    cards: readonly TitleCard[] | null,
    o: SetupOptions & {
      readonly cannotPlay?: CopyChoice['cannotPlay'];
      /** The copy begun in an earlier session: a film's, or the series of the episode seen last. */
      readonly begun?: AccountItem;
      /** What the accounts' series list (E9 to E11). */
      readonly lists?: ReturnType<typeof fakeSeriesLists>;
    } = {},
    byTitle = true,
  ): Promise<Setup & { readonly recorded: ProgressInput[]; opens(card: TitleCard): AccountItem }> {
    const memory = createCardMemory({ byTitle: () => byTitle });
    for (const card of cards ?? []) memory.note(card);
    const late: { t?: Setup } = {};
    const episodes = createCardEpisodes({
      catalogues: (o.lists ?? fakeSeriesLists()).catalogues,
      turns: createTurns(3, () => false),
      playback: writable({ s: 'idle' }),
      memory,
      clock: {
        monotonic: () => 0,
        after: (ms, fn) => late.t?.spec.h.deps.clock.after(ms, fn) ?? (() => undefined),
      },
      log: new RecordingLogger(),
    });
    const same: NonNullable<OtherSourcesDeps['cards']>['same'] = (episode, series, signal) =>
      episodes.same(episode, series, 'user', signal);
    const recorded: ProgressInput[] = [];
    const observer = createResumeSaver({
      library: () => ({
        recordProgress: (input) => {
          recorded.push(input);
        },
        flush: () => Promise.resolve(),
      }),
      catalogueOf: () => null,
    });
    /** The card's copy recorded last is the one begun (`CardLibrary.begun`). */
    const begunOf = (card: TitleCard): AccountItem | undefined => {
      const last = lastOf(recorded);
      if (last === undefined) return o.begun;
      const { itemKey, libraryKey, seriesId } = last;
      return card.sources.find((copy) =>
        seriesId === undefined
          ? copy.itemKey === itemKey
          : copy.libraryKey === libraryKey && copy.item.id === seriesId,
      );
    };
    const choice = (card: TitleCard): CopyChoice => {
      const begun = begunOf(card);
      return {
        accounts: [A, B, C],
        languages: ['fr'],
        ...(o.cannotPlay === undefined ? {} : { cannotPlay: o.cannotPlay }),
        ...(begun === undefined ? {} : { begun }),
      };
    };
    const t = await setup({
      ...o,
      deps: {
        ...(cards === null ? {} : { cards: { of: (itemKey) => memory.of(itemKey), choice, same } }),
        ...o.deps,
      },
      spec: { ...o.spec, deps: { observer, ...o.spec?.deps } },
    });
    late.t = t;
    return {
      ...t,
      recorded,
      /** What the card opens now. */
      opens: (card) => copiesInOrder(card, choice(card))[0],
    };
  }
  /** The film watched to `sec`. */
  const watched = async (t: Setup, sec: number): Promise<void> => {
    // The controller says a position at most four times a second.
    await t.spec.h.time.run(1_000);
    t.vod.emit('timeupdate', sec);
    await flush();
  };

  it('C6 the player’s list of a film opened from a card has the same rows, in the same order', async () => {
    const t = await carded([CARD]);
    await playing(t, vodContext(LARKHOLLOW));
    const sheet = new AbortController();
    const list = t.policy.list(sheet.signal);
    const page = createCardCopies({ accounts: t.accounts, finder: t.finder }, CARD, mine, {
      accounts: [A, B, C],
      languages: ['fr'],
    });
    const rows = await list?.done;
    expect(rows?.map(({ accountId, copies }) => [accountId, copies.map((c) => c.item.id)])).toEqual(
      [
        [A, ['202']],
        [B, ['801']],
        [C, ['901']],
      ],
    );
    expect(rows?.map(({ copies }) => copies)).toEqual(
      page.known.map(({ candidates }) => candidates),
    );
    // There at once, and no account of the card is looked in.
    expect(list?.rows.get()).toEqual(rows);
    expect(t.finder.calls[0]?.opts.exclude).toEqual([A, B, C]);
  });

  it('C9 a copy chosen in Sources and left is the one the card opens next, from the page and from the player', async () => {
    const t = await carded([CARD]);
    expect(t.opens(CARD)).toBe(mineIn4K);
    await playing(t, vodContext(LARKHOLLOW));
    await watched(t, 600);
    void t.policy.choose(chosen(inB));
    await settle();
    // What the page would play too: the copy itself, from the minute reached.
    expect(controllerCtx(t)).toEqual({ ...ownOf(inB), startAtSec: 600 });
    await copyPlays(t, t.vod);
    expect(t.policy.notice.get()).toBe(B);
    await watched(t, 900);
    await t.pc.stop('back');
    expect(lastOf(t.recorded)).toMatchObject({ itemKey: inB.itemKey, positionSec: 900 });
    expect(t.opens(CARD)).toBe(inB);
  });

  it('C10 the same for an episode: the series opens in that account next, and goes on with its next episode', async () => {
    const seriesOf = (id: string): ItemSummary => ({ ...LARKHOLLOW, kind: 'series', id });
    const series = [onCard(A, seriesOf('50')), onCard(B, seriesOf('90'))] as const;
    const card: TitleCard = { key: 'series|larkhollow|2021', sources: series };
    const t = await carded([card], {
      deps: { episodePlace: () => Promise.resolve({ season: 1, number: 1 }) },
    });
    const origin: PlayContext = { ...vodContext(episode('301')), seriesId: '50' };
    const copy = copyOf(origin.item, B, { seriesId: '90' });
    t.finder.give(origin.item, copy);
    await playing(t, origin);
    // Its copies are looked for in each account, as before.
    expect((await t.policy.list(new AbortController().signal)?.done)?.[0]?.copies).toEqual([copy]);
    void t.policy.choose(copy);
    await settle();
    await copyPlays(t, t.vod);
    expect(controllerCtx(t)).toEqual({ ...ownContext(copy), seriesId: '90' });
    await watched(t, 300);
    await t.pc.stop('back');
    expect(lastOf(t.recorded)).toMatchObject({ itemKey: copy.itemKey, seriesId: '90' });
    expect(t.opens(card)).toBe(series[1]);

    // Another account's series of that name that isn't on the card: recorded for the first, as today.
    await playing(t, origin);
    const stranger = copyOf(origin.item, B, { n: 1, seriesId: '91' });
    void t.policy.choose(stranger);
    await settle();
    expect(controllerCtx(t)).toMatchObject({ seriesId: '91', origin: { seriesId: '50' } });
    await copyPlays(t, t.vod);
  });

  it('C11 so is one chosen among the offers after a failure', async () => {
    const t = await carded([CARD]);
    t.finder.give(LARKHOLLOW, chosen(inB), chosen(inC));
    await failsToStart(t, vodContext(LARKHOLLOW, 600));
    expect(stateOf(t)).toMatchObject({
      s: 'offers',
      offers: [chosen(mineIn4K), chosen(inB), chosen(inC)],
    });
    void t.policy.choose(chosen(inC));
    await settle();
    expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: C });
    expect(controllerCtx(t)).toEqual({ ...ownOf(inC), startAtSec: 600 });
    await copyPlays(t, t.vod);
    expect(stateOf(t)).toEqual({ s: 'idle' });
    await watched(t, 660);
    await t.pc.stop('back');
    expect(t.opens(CARD)).toBe(inC);
  });

  it('C12 a copy of another account that Switch automatically plays is recorded for the one that failed', async () => {
    const t = await carded([{ ...CARD, sources: [mine, inB, inC] }], { mode: 'auto' });
    t.finder.give(LARKHOLLOW, chosen(inB));
    await failsToStart(t, vodContext(LARKHOLLOW));
    expect(controllerCtx(t)).toMatchObject({ accountId: B, origin: { itemKey: mine.itemKey } });
    await copyPlays(t, t.vod);
    await watched(t, 120);
    await t.pc.stop('back');
    expect(lastOf(t.recorded)?.itemKey).toBe(mine.itemKey);
  });

  describe('C13 so is one that isn’t on the card, and any with one account chosen, as today', () => {
    it.each<[string, readonly TitleCard[] | null, boolean]>([
      ['it isn’t on the card', [{ ...CARD, sources: [mine, inC] }], true],
      ['no card was met', [], true],
      ['one account chosen: the memory keeps none', [CARD], false],
      ['a root without the cards', null, true],
    ])('%s', async (_what, cards, byTitle) => {
      const t = await carded(cards, {}, byTitle);
      const entries: readonly ZapEntry[] = [mine, onCard(A, named('203', 'Harrowmere (2019)'))];
      const zapList = { listId: 'movie:2', entries, index: 0 };
      await playing(t, { ...vodContext(LARKHOLLOW), zapList });
      void t.policy.choose(chosen(inB));
      await settle();
      expect(controllerCtx(t)).toEqual({
        ...ownOf(inB),
        zapList,
        origin: { accountId: A, itemKey: mine.itemKey, item: LARKHOLLOW },
      });
      expect(controllerCtx(t)?.zapList?.entries).toBe(entries);
      await copyPlays(t, t.vod);
      await watched(t, 60);
      await t.pc.stop('back');
      expect(lastOf(t.recorded)?.itemKey).toBe(mine.itemKey);
    });

    it('a channel too: it is on no card', async () => {
      const t = await carded([CARD]);
      const copy = copyOf(channel(1), B);
      await playing(t, ch(0));
      void t.policy.choose(copy);
      await settle();
      expect(controllerCtx(t)?.origin?.itemKey).toBe(ch(0).itemKey);
      await copyPlays(t);
    });
  });

  describe('C14 a copy chosen that shows no picture writes nothing: the other offers come back, and Try again plays the source from before it', () => {
    it('chosen among the offers', async () => {
      const t = await carded([CARD]);
      t.finder.give(LARKHOLLOW, chosen(inB), chosen(inC));
      await failsToStart(t, vodContext(LARKHOLLOW, 600));
      void t.policy.choose(chosen(inB));
      await settle();
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [chosen(mineIn4K), chosen(inC)] });
      expect(t.recorded).toEqual([]);
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual(vodContext(LARKHOLLOW, 600));
      await copyPlays(t, t.vod);
    });

    // The run is the film's, as for any copy; its account isn't looked in again.
    const ofTheFilm = {
      s: 'offers',
      offers: [chosen(inC)],
      failure: { ctx: { accountId: B, origin: { itemKey: mine.itemKey } } },
    };
    it.each([
      ['ask', ofTheFilm],
      ['off', { s: 'idle' }],
    ] as const)('chosen in Sources while the film plays (%s)', async (mode, after) => {
      const t = await carded([CARD], { mode });
      t.finder.give(LARKHOLLOW, chosen(inB), chosen(inC));
      await playing(t, vodContext(LARKHOLLOW));
      await watched(t, 600);
      void t.policy.choose(chosen(inB));
      await settle();
      const before = t.recorded.length;
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject(after);
      expect(t.recorded.slice(before)).toEqual([]);
      const list = t.policy.list(new AbortController().signal);
      expect([list?.origin.itemKey, list?.playing]).toEqual([mine.itemKey, null]);
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toMatchObject({ ...vodContext(LARKHOLLOW, 600) });
      await copyPlays(t, t.vod);
    });

    it('a busy account gets the one retry of any film that a person opens', async () => {
      const t = await carded([CARD]);
      await playing(t, vodContext(LARKHOLLOW));
      t.answers.set(B, 'ACCOUNT_BUSY');
      void t.policy.choose(chosen(inB));
      await settle();
      await copyFails(t, t.vod);
      expect(t.pc.state.get()).toMatchObject({ s: 'releasing' });
      await t.spec.h.time.run(3_000);
      await copyPlays(t, t.vod);
      expect(controllerCtx(t)).toEqual(ownOf(inB));
    });
  });

  it('C15 once it plays, Try again and the list are the chosen copy’s', async () => {
    const t = await carded([CARD]);
    t.finder.give(inB.item, chosen(mine));
    await playing(t, vodContext(LARKHOLLOW));
    void t.policy.choose(chosen(inB));
    await settle();
    await copyPlays(t, t.vod);
    const list = t.policy.list(new AbortController().signal);
    expect(list?.origin).toMatchObject({ accountId: B, itemKey: inB.itemKey });
    expect(list?.playing).toEqual({ accountId: B, itemKey: inB.itemKey });
    expect((await list?.done)?.map(({ accountId }) => accountId)).toEqual([A, C]);
    // It stops in the middle: a run of its own, and Try again plays it from there.
    await watched(t, 1_200);
    await breaksAfterTries(t, t.vod);
    expect(stateOf(t)).toMatchObject({ failure: { ctx: { accountId: B } } });
    void t.policy.retryOrigin();
    await settle();
    expect(controllerCtx(t)).toEqual({ ...ownOf(inB), startAtSec: 1_200 });
    await copyPlays(t, t.vod);
  });

  it('C16 Next film then goes on in the same list, each film from its own account', async () => {
    const t = await carded([CARD]);
    const next = onCard(A, named('203', 'Harrowmere (2019)'));
    const theirs = onCard(C, named('905', 'Ambleforth (2008)'));
    const entries: readonly ZapEntry[] = [
      { item: next.item, itemKey: next.itemKey },
      { item: LARKHOLLOW, itemKey: mine.itemKey },
      theirs,
    ];
    await playing(t, {
      ...vodContext(LARKHOLLOW),
      zapList: { listId: 'movie:2', entries, index: 1 },
    });
    void t.policy.choose(chosen(inB));
    await settle();
    await copyPlays(t, t.vod);
    const ctx = controllerCtx(t);
    if (ctx === null) throw new Error('nothing plays');
    expect(ctx.zapList?.entries[1]).toMatchObject({ accountId: B, itemKey: inB.itemKey });
    expect([0, 1, 2].map((at) => contextAt(ctx, at)?.accountId)).toEqual([A, B, C]);
  });

  describe('one that doesn’t start: its account’s next copy follows (DESIGN.md §7; OD-26)', () => {
    const IN_4K = vodContext(mineIn4K.item);
    const inSd = onCard(A, named('203', 'Larkhollow SD (2021)'));
    const in4KThere = onCard(B, named('802', 'FR - Larkhollow (2021) UHD'));
    /** The card, with these copies. */
    const cardOf = (...sources: [AccountItem, ...AccountItem[]]): TitleCard => ({
      ...CARD,
      sources,
    });
    /** A start that may have been refused: every one that failed with no status to read. */
    const maybeBusy: FailureClassifier = () =>
      Promise.resolve({ ...appError('STREAM_FAILED', 'play'), maybeRefused: true });
    /** When each stream was asked for, in s. */
    const askedAt = (t: Setup): [string, number][] =>
      t.spec.h.meter.requestsSince(0).map(({ target, at }) => [target.slice(0, 3), at / 1000]);
    const offersOf = (t: Setup): readonly SourceCandidate[] => {
      const s = stateOf(t);
      return s.s === 'offers' ? s.offers : [];
    };
    /** What comes next: the copy that starts by itself, or those offered, in their order. */
    const nextIds = (t: Setup, mode: OtherSourcesMode): (string | undefined)[] =>
      mode === 'auto' ? [controllerCtx(t)?.item.id] : offersOf(t).map(({ item }) => item.id);

    it('C17 4K doesn’t start, Switch automatically: its account’s next copy in that language plays, with no lookup, before any other account', async () => {
      const english = onCard(A, named('204', 'EN: Larkhollow 4K (2021)'));
      const t = await carded([cardOf(mineIn4K, { ...english, langHint: ['en'] }, mine, inB)], {
        mode: 'auto',
      });
      t.finder.give(mineIn4K.item, chosen(inB));
      await failsToStart(t, IN_4K);
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: A, attempt: 1 });
      await copyPlays(t, t.vod);
      expect(resolvedIds(t)).toEqual(['202', '201']);
      expect(t.finder.calls).toEqual([]);
      expect(stateOf(t)).toEqual({ s: 'idle' });
      // The first one was let go before the next was asked for (`maxOpen`, checked after each test).
      expect(t.spec.h.meter.maxOpen).toBe(1);
    });

    it('C18 it plays without an origin, as the 4K one did: the card opens it the next time, not the 4K one', async () => {
      const t = await carded([CARD], { mode: 'auto' });
      const entries: readonly ZapEntry[] = [mineIn4K, onCard(A, named('205', 'Ambleforth (2008)'))];
      await failsToStart(t, { ...IN_4K, zapList: { listId: 'movie:2', entries, index: 0 } });
      const ctx = controllerCtx(t);
      expect(ctx).toMatchObject({ accountId: A, itemKey: mine.itemKey });
      expect(ctx?.origin).toBeUndefined();
      // Next film goes on in the list, from its place.
      expect(ctx?.zapList).toMatchObject({ index: 0, entries: [{ itemKey: mine.itemKey }, {}] });
      await copyPlays(t, t.vod);
      await watched(t, 120);
      await t.pc.stop('back');
      expect(new Set(t.recorded.map(({ itemKey }) => itemKey))).toEqual(new Set([mine.itemKey]));
      expect(t.opens(CARD)).toBe(mine);
    });

    it('C18 one that follows another account’s copy keeps the origin of that one', async () => {
      const t = await carded([cardOf(mine, inB, in4KThere)], { mode: 'auto' });
      t.finder.give(LARKHOLLOW, chosen(inB), chosen(in4KThere));
      await failsToStart(t, vodContext(LARKHOLLOW));
      // The card's order in that account too: its 4K one first.
      expect(controllerCtx(t)?.itemKey).toBe(in4KThere.itemKey);
      await copyPlays(t, t.vod);
      await watched(t, 300);
      await breaksAfterTries(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({
        itemKey: inB.itemKey,
        startAtSec: 300,
        origin: { itemKey: mine.itemKey },
      });
      await copyPlays(t, t.vod);
      expect(t.policy.notice.get()).toBe('version');
    });

    it('C19 4K stops in the middle: the next copy goes on at that minute, in its own record', async () => {
      const t = await carded([CARD], { mode: 'auto' });
      await playing(t, IN_4K);
      await watched(t, 1_200);
      await breaksAfterTries(t, t.vod);
      expect(controllerCtx(t)).toEqual({ ...ownOf(mine), startAtSec: 1_200 });
      expect(lastLoad(t.vod)).toMatch(loadsAt(1_200));
      await copyPlays(t, t.vod);
      await watched(t, 1_260);
      await t.pc.stop('back');
      expect(lastOf(t.recorded)).toMatchObject({ itemKey: mine.itemKey, positionSec: 1_260 });
      expect(t.opens(CARD)).toBe(mine);
    });

    it('C20 that one fails too: its words are on the screen, Try again plays it, and another account’s copy is recorded for it, not for the 4K one', async () => {
      const t = await carded([CARD], { mode: 'auto' });
      t.finder.give(LARKHOLLOW, chosen(inB));
      void t.pc.play({ ...IN_4K, startAtSec: 600 });
      await flush();
      // A start may say its place before any picture (the seek to it): it hasn't played for that.
      await watched(t, 600);
      expect(t.pc.state.get().s).toBe('starting');
      t.vod.failLoad({ kind: 'network' });
      await settle();
      t.answers.set(A, 'TITLE_REMOVED');
      await copyFails(t, t.vod);
      const itsOwn = { ctx: { itemKey: mine.itemKey }, error: { code: 'TITLE_REMOVED' } };
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 2, failure: itsOwn });
      expect(controllerCtx(t)).toMatchObject({
        accountId: B,
        startAtSec: 600,
        origin: { itemKey: mine.itemKey },
      });
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'none', failure: itsOwn, tried: [B] });
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({ ...ownOf(mine), startAtSec: 600 });
      await copyPlays(t, t.vod);
    });

    it('C20 the first one had played: it keeps its place when the next one doesn’t start, its words, Try again and the record', async () => {
      const t = await carded([cardOf(mineIn4K, mine, inSd, inB, inC)], { mode: 'auto' });
      t.finder.give(LARKHOLLOW, chosen(inB));
      await playing(t, vodContext(LARKHOLLOW));
      await watched(t, 2_400);
      await breaksAfterTries(t, t.vod);
      const toIt = { ctx: { itemKey: mine.itemKey }, error: { code: 'STREAM_FAILED' } };
      expect(stateOf(t)).toMatchObject({ s: 'trying', version: true, failure: toIt });
      expect(controllerCtx(t)).toEqual({ ...ownOf(mineIn4K), startAtSec: 2_400 });
      t.answers.set(A, 'TITLE_REMOVED');
      await copyFails(t, t.vod);
      const forIt = { startAtSec: 2_400, origin: { itemKey: mine.itemKey } };
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, failure: toIt });
      expect(controllerCtx(t)).toMatchObject({ ...forIt, accountId: B });
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'none', failure: toIt, tried: [B] });
      // Try again plays it. It doesn't start now, nor does its third: it is still the one that played.
      t.answers.delete(A);
      t.finder.give(LARKHOLLOW, chosen(inC));
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({ ...vodContext(LARKHOLLOW), startAtSec: 2_400 });
      await copyFails(t, t.vod);
      expect(controllerCtx(t)?.itemKey).toBe(inSd.itemKey);
      await copyFails(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({ ...forIt, accountId: C });
      await copyPlays(t, t.vod);
      await watched(t, 2_460);
      await t.pc.stop('back');
      expect(new Set(t.recorded.map(({ itemKey }) => itemKey))).toEqual(new Set([mine.itemKey]));
      expect(t.opens(CARD)).toBe(mine);
    });

    it('the one begun in an earlier session doesn’t start, nor does the next one: the title keeps to it, its words, Try again and the record (CHORE-CARDS-18)', async () => {
      const t = await carded([CARD], { mode: 'auto', begun: mine });
      t.finder.give(LARKHOLLOW, chosen(inB));
      expect(t.opens(CARD)).toBe(mine);
      await failsToStart(t, vodContext(LARKHOLLOW, 2_400));
      expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
      t.answers.set(A, 'TITLE_REMOVED');
      await copyFails(t, t.vod);
      const itsOwn = { ctx: { itemKey: mine.itemKey }, error: { code: 'STREAM_FAILED' } };
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, failure: itsOwn });
      expect(controllerCtx(t)).toMatchObject({
        accountId: B,
        startAtSec: 2_400,
        origin: { itemKey: mine.itemKey },
      });
      await copyPlays(t, t.vod);
      await watched(t, 2_460);
      await t.pc.stop('back');
      expect(new Set(t.recorded.map(({ itemKey }) => itemKey))).toEqual(new Set([mine.itemKey]));
      expect(t.opens(CARD)).toBe(mine);
    });

    describe('none that failed starts by itself again until the person leaves the player (CHORE-CARDS-18)', () => {
      it('the 4K one didn’t start, the next one played and stops: another account’s at once, recorded for the one that played', async () => {
        const t = await carded([CARD], { mode: 'auto' });
        t.finder.give(LARKHOLLOW, chosen(inB));
        await failsToStart(t, IN_4K);
        await copyPlays(t, t.vod);
        await watched(t, 2_400);
        await breaksAfterTries(t, t.vod);
        expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 1 });
        expect(controllerCtx(t)).toMatchObject({
          accountId: B,
          startAtSec: 2_400,
          origin: { itemKey: mine.itemKey },
        });
        await copyPlays(t, t.vod);
        expect(resolvedIds(t).filter((id) => id === mineIn4K.item.id)).toHaveLength(1);
      });

      it('two that both stop after their first picture don’t follow each other in turn: the panel says that none is left', async () => {
        const t = await carded([CARD], { mode: 'auto' });
        await playing(t, IN_4K);
        await breaksAfterTries(t, t.vod);
        await copyPlays(t, t.vod);
        expect(controllerCtx(t)?.itemKey).toBe(mine.itemKey);
        await breaksAfterTries(t, t.vod);
        expect(t.vod.loading).toBe(false);
        expect(stateOf(t)).toMatchObject({ s: 'none', failure: { ctx: ownOf(mine) }, tried: [] });
      });

      it('one that the person chooses starts, and so does Try again', async () => {
        const t = await carded([CARD], { mode: 'auto' });
        await failsToStart(t, IN_4K);
        await copyFails(t, t.vod);
        expect(stateOf(t).s).toBe('none');
        void t.policy.retryOrigin();
        await settle();
        expect(controllerCtx(t)?.itemKey).toBe(mine.itemKey);
        await copyFails(t, t.vod);
        expect(stateOf(t).s).toBe('none');
        void t.policy.choose(chosen(mineIn4K));
        await settle();
        expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
        await copyPlays(t, t.vod);
      });

      it('Ask me offers it still, when the next one stops (CHORE-CARDS-19)', async () => {
        const t = await carded([CARD]);
        await failsToStart(t, IN_4K);
        void t.policy.choose(chosen(mine));
        await settle();
        await copyPlays(t, t.vod);
        await breaksAfterTries(t, t.vod);
        expect(stateOf(t)).toMatchObject({
          s: 'offers',
          failure: { ctx: { itemKey: mine.itemKey } },
          offers: [chosen(mineIn4K)],
        });
        void t.policy.choose(chosen(mineIn4K));
        await settle();
        await copyPlays(t, t.vod);
        expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
      });

      it('once the person has left the player it may again', async () => {
        const t = await carded([CARD], { mode: 'auto' });
        await failsToStart(t, IN_4K);
        await copyFails(t, t.vod);
        t.policy.leave();
        await t.pc.stop('back');
        await failsToStart(t, IN_4K);
        expect(controllerCtx(t)?.itemKey).toBe(mine.itemKey);
        await copyPlays(t, t.vod);
      });

      it('in another account too, card or not: the next account is looked in, and the panel names both', async () => {
        const t = await carded([], { mode: 'auto' });
        t.finder.give(LARKHOLLOW, chosen(inB));
        await failsToStart(t, vodContext(LARKHOLLOW));
        await copyFails(t, t.vod);
        expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });
        t.finder.give(LARKHOLLOW, chosen(inC));
        void t.policy.retryOrigin();
        await settle();
        await copyFails(t, t.vod);
        expect(controllerCtx(t)?.accountId).toBe(C);
        await copyFails(t, t.vod);
        expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B, C] });
        expect(resolvedIds(t)).toEqual(['201', '801', '201', '901']);
      });

      it('two accounts on one server give their copies the same key: one still takes over from the other (CHORE-CARDS-19)', async () => {
        const t = await carded([], { mode: 'auto' });
        const sameKey = { ...chosen(inB), item: LARKHOLLOW, itemKey: mine.itemKey };
        t.finder.give(LARKHOLLOW, sameKey);
        await playing(t, vodContext(LARKHOLLOW));
        await breaksAfterTries(t, t.vod);
        expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B });
        await copyPlays(t, t.vod);
        expect(controllerCtx(t)).toMatchObject({ accountId: B, itemKey: mine.itemKey });
      });

      it('a failure of the device’s network says nothing of the copy: it may start by itself', async () => {
        const t = await carded([CARD], { mode: 'auto' });
        t.answers.set(A, 'DEVICE_OFFLINE');
        await failsToStart(t, IN_4K);
        expect(stateOf(t)).toEqual({ s: 'idle' });
        t.answers.delete(A);
        await failsToStart(t, vodContext(LARKHOLLOW));
        expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
        await copyPlays(t, t.vod);
      });

      describe('an account that was only in use elsewhere isn’t left out until then: its five minutes say when it may be tried again (CHORE-CARDS-19)', () => {
        const HOUR_MS = 3_600_000;
        /** The film fails in A, B is busy, C plays it for `ms` and then breaks. */
        const busyThenPlays = async (ms: number): Promise<Setup> => {
          const t = await carded([], { mode: 'auto' });
          t.answers.set(B, 'ACCOUNT_BUSY');
          t.finder.give(LARKHOLLOW, chosen(inB), chosen(inC));
          await failsToStart(t, vodContext(LARKHOLLOW));
          expect(controllerCtx(t)?.accountId).toBe(B);
          await copyFails(t, t.vod);
          expect(controllerCtx(t)?.accountId).toBe(C);
          await copyPlays(t, t.vod);
          await t.spec.h.time.run(ms);
          await breaksAfterTries(t, t.vod);
          return t;
        };
        const askedOfB = (t: Setup): number => resolvedAccounts(t).filter((id) => id === B).length;

        it('tried when the next one stops an hour later, and it plays', async () => {
          const t = await busyThenPlays(HOUR_MS);
          expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: B, attempt: 1 });
          await copyPlays(t, t.vod);
          expect(controllerCtx(t)?.itemKey).toBe(inB.itemKey);
          expect(askedOfB(t)).toBe(2);
        });

        it('still busy then: tried once, and the run ends; nothing starts when its five minutes are over', async () => {
          const t = await busyThenPlays(HOUR_MS);
          await copyFails(t, t.vod);
          expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });
          await t.spec.h.time.run(3 * OTHER_SOURCES_LIMITS.busySkipMs);
          await settle();
          expect(stateOf(t).s).toBe('none');
          expect(askedOfB(t)).toBe(2);
        });

        it('the next one stops within its five minutes: it isn’t asked again', async () => {
          const t = await busyThenPlays(60_000);
          expect(stateOf(t).s).toBe('none');
          // Two looks for the first failure, one for this one: B isn't even looked in.
          expect(t.finder.calls).toHaveLength(3);
          expect(t.finder.calls[2]?.opts.exclude).toContain(B);
          expect(askedOfB(t)).toBe(1);
        });

        it('the same account’s next copy too: Try again doesn’t bring it back before then', async () => {
          const t = await carded([CARD], { mode: 'auto' });
          const triedNext = (): number =>
            resolvedIds(t).filter((id) => id === mineIn4K.item.id).length;
          await playing(t, vodContext(LARKHOLLOW));
          await breaksAfterTries(t, t.vod);
          expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
          t.answers.set(A, 'ACCOUNT_BUSY');
          await copyFails(t, t.vod);
          // As any start without an origin, it waits once for a busy account.
          await t.spec.h.time.run(3_000);
          await copyFails(t, t.vod);
          expect(stateOf(t)).toMatchObject({
            s: 'none',
            failure: { ctx: { itemKey: mine.itemKey } },
          });
          const asked = triedNext();
          t.answers.delete(A);
          void t.policy.retryOrigin();
          await settle();
          await copyFails(t, t.vod);
          expect(stateOf(t).s).toBe('none');
          expect(triedNext()).toBe(asked);
          await t.spec.h.time.run(OTHER_SOURCES_LIMITS.busySkipMs);
          void t.policy.retryOrigin();
          await settle();
          await copyFails(t, t.vod);
          expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
          await copyPlays(t, t.vod);
        });
      });

      it('a channel’s copy isn’t left out: the evening goes on in the player', async () => {
        const t = await carded([], { mode: 'auto' });
        t.finder.give(ch(0).item, copyOf(channel(1), B));
        for (let n = 0; n < 2; n += 1) {
          await failsToStart(t, ch(0));
          expect(controllerCtx(t)?.accountId).toBe(B);
          await copyFails(t);
        }
        expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });
      });

      it('one that hangs and has none left after it is tried a second time, as one without a card', async () => {
        const t = await carded([CARD], { mode: 'auto', spec: { deps: { classify: maybeBusy } } });
        void t.pc.play(IN_4K);
        await t.spec.h.time.run(15_000);
        await settle();
        await copyPlays(t, t.vod);
        void t.pc.play(vodContext(LARKHOLLOW));
        await t.spec.h.time.run(33_000);
        await settle();
        expect(askedAt(t)).toEqual([
          ['202', 0],
          ['201', 15],
          ['201', 15],
          ['201', 33],
        ]);
      });
    });

    it('C20 it follows a copy that a person chose and that showed no picture: Try again plays the source from before the choice, and another account’s copy is recorded for that one', async () => {
      const t = await carded([cardOf(mine, inB, in4KThere, inC)], { mode: 'auto' });
      t.finder.give(LARKHOLLOW, chosen(inC));
      await playing(t, vodContext(LARKHOLLOW));
      await watched(t, 600);
      void t.policy.choose(chosen(in4KThere));
      await settle();
      await copyFails(t, t.vod);
      // What the person chose doesn't start, so its next one is what they get: its record is its own.
      expect(controllerCtx(t)).toEqual({ ...ownOf(inB), startAtSec: 600 });
      await copyFails(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({
        accountId: C,
        origin: { accountId: A, itemKey: mine.itemKey },
      });
      expect(stateOf(t)).toMatchObject({ failure: { ctx: { itemKey: inB.itemKey } } });
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)).toEqual({ ...ownOf(mine), langHint: undefined, startAtSec: 600 });
      await copyPlays(t, t.vod);
    });

    it('C21 it is its account’s second copy of two and the first try of three: two are left for the other accounts', async () => {
      const t = await carded([cardOf(mineIn4K, mine, inSd, inB, in4KThere, inC)], { mode: 'auto' });
      t.finder.give(LARKHOLLOW, chosen(inB), chosen(in4KThere), chosen(inC));
      await failsToStart(t, IN_4K);
      for (let n = 0; n < 3; n += 1) await copyFails(t, t.vod);
      expect(resolvedIds(t)).toEqual(['202', '201', '802', '801']);
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [B] });
    });

    it('C22 the failures of one stream lead to it, on any copy, 4K or not', async () => {
      expect(NEXT_COPY_TRIGGERS).toEqual([
        'STREAM_FAILED',
        'TITLE_REMOVED',
        'FORMAT_UNSUPPORTED',
        'PROVIDER_DOWN',
      ]);
      for (const code of NEXT_COPY_TRIGGERS) {
        const t = await carded([CARD], { mode: 'auto' });
        t.answers.set(A, code);
        await failsToStart(t, vodContext(LARKHOLLOW));
        expect(controllerCtx(t)?.itemKey, code).toBe(mineIn4K.itemKey);
        t.policy.dispose();
        await t.pc.stop('back');
      }
    });

    it.each(['ACCOUNT_BUSY', ...ACCOUNT_WIDE_FAILURES] as const)(
      'C23 %s doesn’t: the other accounts at once, as today',
      async (code) => {
        for (const mode of ['auto', 'ask'] as const) {
          const t = await carded([CARD], { mode });
          t.finder.give(mineIn4K.item, chosen(inB));
          t.answers.set(A, code);
          await failsToStart(t, IN_4K);
          if (code === 'ACCOUNT_BUSY') {
            await t.spec.h.time.run(3_000);
            await copyFails(t, t.vod);
          }
          expect(nextIds(t, mode)).toEqual([inB.item.id]);
          t.policy.dispose();
          await t.pc.stop('back');
        }
      },
    );

    it('C24 Ask me: "Play another version" is the first offer, there while the other accounts are looked in; nothing plays by itself', async () => {
      const t = await carded([cardOf(mineIn4K, mine, inSd, inB, inC)]);
      t.finder.give(mineIn4K.item, chosen(inB), chosen(inC));
      t.finder.hold = true;
      await failsToStart(t, IN_4K);
      // One for each account.
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [chosen(mine)], looking: true });
      expect(lineOf(stateOf(t))).toEqual({ line: 'looking', accounts: [A] });
      t.finder.releaseHeld();
      await settle();
      const offers = [chosen(mine), chosen(inB), chosen(inC)];
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers });
      expect(stateOf(t)).not.toHaveProperty('looking');
      expect(lineOf(stateOf(t))?.line).toBe('offers');
      expect(resolvedIds(t)).toEqual(['202']);
      expect(t.vod.loading).toBe(false);
    });

    it.each(['the 4K one says its language', 'the other one says it'])(
      'C24 %s and the next doesn’t: offered with "Language not stated", never played by itself',
      async (which) => {
        const none = { ...mine, langHint: [] };
        const [failed, next] = which.startsWith('the 4K')
          ? [mineIn4K, none]
          : [{ ...mineIn4K, langHint: [] }, mine];
        for (const mode of ['ask', 'auto'] as const) {
          const t = await carded([cardOf(failed, next, inB)], { mode });
          t.finder.give(mineIn4K.item, chosen(inB));
          await failsToStart(t, IN_4K);
          const ask = mode === 'ask';
          expect(nextIds(t, mode)).toEqual([...(ask ? [mine.item.id] : []), inB.item.id]);
          expect(offersOf(t).map(({ level }) => level)).toEqual(ask ? ['likely', 'exact'] : []);
          t.policy.dispose();
          await t.pc.stop('back');
        }
      },
    );

    it('C24 Next film pressed while they are looked in: the lookup and the offers end at once', async () => {
      const t = await carded([CARD]);
      t.finder.hold = true;
      const next = onCard(A, named('205', 'Ambleforth (2008)'));
      const entries: readonly ZapEntry[] = [mineIn4K, next];
      await failsToStart(t, { ...IN_4K, zapList: { listId: 'movie:2', entries, index: 0 } });
      expect(stateOf(t)).toMatchObject({ s: 'offers', looking: true });
      t.pc.zap(1);
      // Before it settles: the controller is still on the film that failed.
      expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
      expect(stateOf(t)).toEqual({ s: 'idle' });
      expect(t.finder.calls[0]?.opts.signal?.aborted).toBe(true);
      await t.spec.h.time.run(400);
      expect(controllerCtx(t)?.itemKey).toBe(next.itemKey);
      await copyPlays(t, t.vod);
    });

    it('C24 chosen while they are looked in: it plays, and the lookup ends; Back ends it too', async () => {
      const t = await carded([CARD]);
      t.finder.give(mineIn4K.item, chosen(inB));
      t.finder.hold = true;
      await failsToStart(t, IN_4K);
      void t.policy.choose(chosen(mine));
      await settle();
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: A });
      await copyPlays(t, t.vod);
      const signalOf = (at: number) =>
        (t.finder.calls[at]?.opts as { readonly signal?: AbortSignal } | undefined)?.signal;
      expect(signalOf(0)?.aborted).toBe(true);
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toEqual({ s: 'idle' });
      await failsToStart(t, IN_4K);
      expect(stateOf(t)).toMatchObject({ s: 'offers', looking: true });
      await t.pc.stop('back');
      expect([stateOf(t), signalOf(1)?.aborted]).toEqual([{ s: 'idle' }, true]);
    });

    it('C25 Ask me: the one chosen doesn’t start either: the offers come back without it, its account’s next one first', async () => {
      const t = await carded([cardOf(mineIn4K, mine, inSd, inB)]);
      t.finder.give(mineIn4K.item, chosen(inB));
      t.finder.hold = true;
      await failsToStart(t, IN_4K);
      void t.policy.choose(chosen(mine));
      await settle();
      await copyFails(t, t.vod);
      const failure = { ctx: { itemKey: mineIn4K.itemKey } };
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [chosen(inSd)], failure });
      // Nothing is asked beside a start (CORE-21b): the look stops, and goes on when it fails.
      void t.policy.choose(chosen(inSd));
      await settle();
      expect(lastOf(t.finder.calls)?.opts.signal?.aborted).toBe(true);
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: A });
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'looking', failure });
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [chosen(inB)], failure });
      // Nobody's place was taken: the first copy is the one that Try again plays.
      void t.policy.retryOrigin();
      await settle();
      expect(controllerCtx(t)?.itemKey).toBe(mineIn4K.itemKey);
      await copyPlays(t, t.vod);
    });

    it('C25 none left while the others are looked in: "Looking…" again, then "Not in your other accounts"', async () => {
      const t = await carded([CARD]);
      t.finder.hold = true;
      await failsToStart(t, IN_4K);
      void t.policy.choose(chosen(mine));
      await settle();
      await copyFails(t, t.vod);
      expect(stateOf(t)).toMatchObject({ s: 'looking' });
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toMatchObject({ s: 'none', tried: [] });
    });

    it('C26 Do nothing: nothing follows, and the card opens the same copy the next time', async () => {
      const t = await carded([CARD], { mode: 'off' });
      await failsToStart(t, IN_4K);
      expect(t.pc.state.get()).toMatchObject({ s: 'failed', ctx: { itemKey: mineIn4K.itemKey } });
      expect(stateOf(t)).toEqual({ s: 'idle' });
      expect(resolvedIds(t)).toEqual(['202']);
      expect(t.opens(CARD)).toBe(mineIn4K);
    });

    it('C27 one known not to play here is neither tried nor offered; a learned failure of its container, the 4K copy’s own, doesn’t count', async () => {
      const inside = (copy: AccountItem, container: string): AccountItem => ({
        ...copy,
        item: { ...copy.item, container },
      });
      const failed = inside(mineIn4K, 'mkv');
      const card = cardOf(failed, inside(mine, 'avi'), inside(inSd, 'mkv'), inB);
      const cannotPlay = ({ container }: ItemSummary): boolean => container === 'avi';
      for (const mode of ['auto', 'ask'] as const) {
        const t = await carded([card], { mode, cannotPlay });
        void t.pc.play(vodContext(failed.item));
        await flush();
        // The route's memo of a format error is for MKV as a whole (US-28 AC3).
        t.answers.set(A, 'FORMAT_UNSUPPORTED');
        t.vod.failLoad({ kind: 'format', mediaErrorCode: 4 });
        await settle();
        expect(nextIds(t, mode)).toEqual([inSd.item.id]);
        // It stays in Sources, last.
        const list = t.policy.list(new AbortController().signal);
        const own = list?.rows.get()[0]?.copies.map(({ item }) => item.id);
        expect(own).toEqual(['203', '201']);
        t.policy.dispose();
        await t.pc.stop('back');
      }
    });

    it('C28 it waits once for a busy account, as any item without an origin', async () => {
      const t = await carded([CARD], { mode: 'auto' });
      await failsToStart(t, IN_4K);
      t.answers.set(A, 'ACCOUNT_BUSY');
      await copyFails(t, t.vod);
      expect(t.pc.state.get()).toMatchObject({ s: 'releasing' });
      await t.spec.h.time.run(3_000);
      await copyPlays(t, t.vod);
      expect(controllerCtx(t)).toEqual(ownOf(mine));
    });

    it('C29 the notice and the source line: "Now playing another version", the same account', async () => {
      const t = await carded([CARD], { mode: 'auto' });
      await failsToStart(t, IN_4K);
      await copyPlays(t, t.vod);
      expect(t.policy.notice.get()).toBe('version');
      expect(controllerCtx(t)?.accountId).toBe(A);
      await t.spec.h.time.run(4_000);
      expect(t.policy.notice.get()).toBeNull();
      // One chosen in Sources too; another account's names it.
      void t.policy.choose(chosen(mineIn4K));
      await settle();
      await copyPlays(t, t.vod);
      expect(t.policy.notice.get()).toBe('version');
      void t.policy.choose(chosen(inB));
      await settle();
      await copyPlays(t, t.vod);
      expect(t.policy.notice.get()).toBe(B);
    });

    describe('how long one waits for a copy that hangs', () => {
      it.each(['auto', 'ask'] as const)(
        '%s, with a next copy in its account: 15 s, and it isn’t tried again',
        async (mode) => {
          const t = await carded([CARD], { mode, spec: { deps: { classify: maybeBusy } } });
          void t.pc.play(IN_4K);
          await t.spec.h.time.run(15_000);
          await settle();
          expect(nextIds(t, mode)).toEqual([mine.item.id]);
          if (mode === 'ask') void t.policy.choose(chosen(mine));
          await settle();
          expect(askedAt(t)).toEqual([
            ['202', 0],
            ['201', 15],
          ]);
          // The next one has no other after it: tried twice, as today.
          await t.spec.h.time.run(33_000);
          await settle();
          expect(askedAt(t).slice(1)).toEqual([
            ['201', 15],
            ['201', 33],
          ]);
          expect(stateOf(t)).toMatchObject({ s: 'none' });
        },
      );

      it('ask, the one chosen hangs too and its account has a third: 15 s again, then that one is offered', async () => {
        const t = await carded([cardOf(mineIn4K, mine, inSd)], {
          spec: { deps: { classify: maybeBusy } },
        });
        void t.pc.play(IN_4K);
        await t.spec.h.time.run(15_000);
        await settle();
        void t.policy.choose(chosen(mine));
        await settle();
        await t.spec.h.time.run(15_000);
        await settle();
        expect(nextIds(t, 'ask')).toEqual([inSd.item.id]);
        await t.spec.h.time.run(18_000);
        expect(askedAt(t)).toEqual([
          ['202', 0],
          ['201', 15],
        ]);
      });

      it('ask, the one chosen hangs too and only another account has one left: it is tried a second time (CHORE-CARDS-18)', async () => {
        const t = await carded([cardOf(mineIn4K, mine, inB)], {
          spec: { deps: { classify: maybeBusy } },
        });
        t.finder.give(mineIn4K.item, chosen(inB));
        void t.pc.play(IN_4K);
        await t.spec.h.time.run(15_000);
        await settle();
        expect(nextIds(t, 'ask')).toEqual([mine.item.id, inB.item.id]);
        void t.policy.choose(chosen(mine));
        await settle();
        await t.spec.h.time.run(33_000);
        await settle();
        expect(askedAt(t)).toEqual([
          ['202', 0],
          ['201', 15],
          ['201', 33],
        ]);
        expect(nextIds(t, 'ask')).toEqual([inB.item.id]);
      });

      it.each<[string, readonly TitleCard[], OtherSourcesMode]>([
        ['no card', [], 'auto'],
        ['no next copy', [cardOf(mineIn4K, inB)], 'auto'],
        ['Do nothing', [CARD], 'off'],
      ])('%s: 15 s, 3 s, and 15 s again, as today', async (_what, cards, mode) => {
        const t = await carded(cards, { mode, spec: { deps: { classify: maybeBusy } } });
        void t.pc.play(IN_4K);
        await t.spec.h.time.run(32_999);
        expect(t.pc.state.get().s).not.toBe('failed');
        await t.spec.h.time.run(1);
        await settle();
        expect(t.pc.state.get().s).toBe('failed');
        expect(askedAt(t)).toEqual([
          ['202', 0],
          ['202', 18],
        ]);
      });

      it('one that fails at once is still tried again after 3 s: its account may have been busy', async () => {
        const t = await carded([CARD], {
          mode: 'auto',
          spec: { deps: { classify: maybeBusy } },
        });
        await failsToStart(t, IN_4K);
        await t.spec.h.time.run(3_000);
        await copyFails(t, t.vod);
        expect(askedAt(t)).toEqual([
          ['202', 0],
          ['202', 3],
          ['201', 3],
        ]);
        await copyPlays(t, t.vod);
      });
    });
  });

  describe('an episode: the same one in its account’s next series (DESIGN.md §7, §9)', () => {
    const seriesOf = (account: AccountId, id: string, name: string): AccountItem =>
      onCard(account, { ...named(id, name), kind: 'series' });
    const uhd = seriesOf(A, '50', 'Larkhollow 4K (2021)');
    const hd = seriesOf(A, '51', 'Larkhollow (2021)');
    const theirs = seriesOf(B, '90', 'Larkhollow (2021)');
    const SERIES: TitleCard = { key: 'series|larkhollow|2021', sources: [uhd, hd, theirs] };
    /** Season 2's episode `number` of a series, as its page hands it over. */
    const contextIn = (series: AccountItem, number: number): PlayContext => {
      const { accountId, item, itemKey, langHint, seriesId } = episodeCopy(
        series,
        episodeOf(series, number),
      );
      return { accountId, item, itemKey, langHint, seriesId };
    };
    const candidateIn = (series: AccountItem, number: number): SourceCandidate => ({
      ...(contextIn(series, number) as SourceCandidate),
      level: 'exact',
    });
    /** The three series have episodes 1 to 5; the finder knows account B's of the one that fails. */
    async function inTwoSeries(
      mode: OtherSourcesMode,
      o: Parameters<typeof carded>[1] = {},
      card = SERIES,
    ) {
      const lists = fakeSeriesLists();
      for (const series of [uhd, hd, theirs]) lists.has(series, 1, 2, 3, 4, 5);
      const t = await carded([card], {
        mode,
        lists,
        deps: { episodePlace: () => Promise.resolve({ season: 2, number: 4 }) },
        ...o,
      });
      for (const series of [uhd, hd]) {
        t.finder.give(contextIn(series, 4).item, candidateIn(theirs, 4));
      }
      return { t, lists };
    }

    it('E9 an episode of a 4K series doesn’t start: the same episode of its account’s next series plays, before any other account', async () => {
      const { t } = await inTwoSeries('auto');
      await failsToStart(t, contextIn(uhd, 4));
      expect(stateOf(t)).toMatchObject({ s: 'trying', accountId: A, attempt: 1, version: true });
      expect(controllerCtx(t)).toEqual(contextIn(hd, 4));
      await copyPlays(t, t.vod);
      expect(t.policy.notice.get()).toBe('version');
      expect(t.finder.calls).toEqual([]);
      expect(t.spec.h.meter.maxOpen).toBe(1);
    });

    it('E9 it stops in the middle: the other one goes on at that minute', async () => {
      const { t } = await inTwoSeries('auto');
      await playing(t, contextIn(uhd, 4));
      await watched(t, 1_200);
      await breaksAfterTries(t, t.vod);
      expect(controllerCtx(t)).toEqual({ ...contextIn(hd, 4), startAtSec: 1_200 });
      await copyPlays(t, t.vod);
    });

    it('E9 Ask me: it is offered first, as another version, while the other accounts are looked in', async () => {
      const { t } = await inTwoSeries('ask');
      t.finder.hold = true;
      await failsToStart(t, contextIn(uhd, 4));
      const offers = [candidateIn(hd, 4)];
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers, looking: true });
      t.finder.releaseHeld();
      await settle();
      expect(stateOf(t)).toMatchObject({
        s: 'offers',
        offers: [candidateIn(hd, 4), candidateIn(theirs, 4)],
      });
      void t.policy.choose(candidateIn(hd, 4));
      await settle();
      expect(controllerCtx(t)).toEqual(contextIn(hd, 4));
      await copyPlays(t, t.vod);
    });

    it('E10 it is recorded with its own series: the card opens that one, and goes on with it', async () => {
      const { t } = await inTwoSeries('auto');
      expect(t.opens(SERIES)).toBe(uhd);
      await failsToStart(t, contextIn(uhd, 4));
      await copyPlays(t, t.vod);
      await watched(t, 300);
      const ctx = controllerCtx(t);
      await t.pc.stop('back');
      expect(new Set(t.recorded.map(({ seriesId }) => seriesId))).toEqual(new Set(['51']));
      expect(lastOf(t.recorded)).toMatchObject({ itemKey: contextIn(hd, 4).itemKey });
      expect(t.opens(SERIES)).toBe(hd);
      // Its next episode is that series' own.
      expect([ctx?.seriesId, ctx?.origin]).toEqual(['51', undefined]);
    });

    it('E10 that one fails too: another account’s copy is recorded for it', async () => {
      const { t } = await inTwoSeries('auto');
      await failsToStart(t, contextIn(uhd, 4));
      await copyFails(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({
        accountId: B,
        seriesId: '90',
        origin: { itemKey: contextIn(hd, 4).itemKey, seriesId: '51' },
      });
      await copyPlays(t, t.vod);
    });

    it('an episode that failed isn’t started by itself again: the other accounts; the next episode of its series may be (CHORE-CARDS-18)', async () => {
      const { t } = await inTwoSeries('auto');
      await failsToStart(t, contextIn(uhd, 4));
      await copyPlays(t, t.vod);
      await breaksAfterTries(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({ accountId: B, origin: { seriesId: '51' } });
      await copyPlays(t, t.vod);
      await failsToStart(t, contextIn(hd, 5));
      expect(controllerCtx(t)).toEqual(contextIn(uhd, 5));
      await copyPlays(t, t.vod);
    });

    it('the series begun earlier keeps the title when its episode doesn’t start, nor the next one’s (CHORE-CARDS-18)', async () => {
      const { t } = await inTwoSeries('auto', { begun: hd });
      await failsToStart(t, contextIn(hd, 4));
      expect(controllerCtx(t)).toEqual(contextIn(uhd, 4));
      await copyFails(t, t.vod);
      expect(controllerCtx(t)).toMatchObject({ accountId: B, origin: { seriesId: '51' } });
      await copyPlays(t, t.vod);
      await watched(t, 300);
      await t.pc.stop('back');
      expect(t.opens(SERIES)).toBe(hd);
    });

    it('E11 that series’ list is read then, in the user lane, from the cache of a day', async () => {
      const { t, lists } = await inTwoSeries('auto');
      await playing(t, contextIn(uhd, 4));
      expect(lists.asked).toEqual([]);
      await breaksAfterTries(t, t.vod);
      expect(lists.asked.map(({ seriesId, priority }) => [seriesId, priority])).toEqual([
        ['50', 'user'],
        ['51', 'user'],
      ]);
      await copyPlays(t, t.vod);
    });

    it('E11 the two count differently: the other accounts, as today', async () => {
      const { t, lists } = await inTwoSeries('auto');
      lists.has(hd, 1, 3, 4, 5);
      await failsToStart(t, contextIn(uhd, 4));
      expect(controllerCtx(t)).toMatchObject({ accountId: B, origin: { seriesId: '50' } });
      await copyPlays(t, t.vod);
    });

    it('E11 and under Ask me: another account’s is the only offer, as today', async () => {
      const { t, lists } = await inTwoSeries('ask');
      lists.has(hd, 1, 3, 4, 5);
      await failsToStart(t, contextIn(uhd, 4));
      expect(stateOf(t)).toMatchObject({ s: 'offers', offers: [candidateIn(theirs, 4)] });
    });

    it('E11 a list that doesn’t come: 5 s, then the other accounts', async () => {
      const { t, lists } = await inTwoSeries('auto');
      lists.hold(hd);
      await failsToStart(t, contextIn(uhd, 4));
      expect(stateOf(t)).toMatchObject({ s: 'looking' });
      await t.spec.h.time.run(5_000);
      await settle();
      expect(controllerCtx(t)).toMatchObject({ accountId: B });
      await copyPlays(t, t.vod);
    });

    it.each(['auto', 'ask'] as const)(
      'Back while the lists are read: nothing plays after it (%s)',
      async (mode) => {
        const { t, lists } = await inTwoSeries(mode);
        const answer = lists.hold(hd);
        await failsToStart(t, contextIn(uhd, 4));
        await t.pc.stop('back');
        expect(lists.asked[1]?.signal?.aborted).toBe(true);
        answer();
        await settle();
        expect([stateOf(t), resolvedIds(t)]).toEqual([{ s: 'idle' }, ['5004']]);
      },
    );

    it('a start that hangs has a next one to go to: 15 s, not 33', async () => {
      const classify: FailureClassifier = () =>
        Promise.resolve({ ...appError('STREAM_FAILED', 'play'), maybeRefused: true });
      const { t } = await inTwoSeries('auto', { spec: { deps: { classify } } });
      void t.pc.play(contextIn(uhd, 4));
      await t.spec.h.time.run(15_000);
      await settle();
      expect(controllerCtx(t)?.itemKey).toBe(contextIn(hd, 4).itemKey);
      await copyPlays(t, t.vod);
    });

    it.each(['auto', 'ask'] as const)(
      'its series alone in its account, or on no card: no list is read, as today (%s)',
      async (mode) => {
        const alone: TitleCard = { ...SERIES, sources: [uhd, theirs] };
        const elsewhere: TitleCard = { ...SERIES, sources: [hd, theirs] };
        for (const card of [alone, elsewhere]) {
          const { t, lists } = await inTwoSeries(mode, {}, card);
          await failsToStart(t, contextIn(uhd, 4));
          expect(lists.asked).toEqual([]);
          expect(t.finder.calls).toHaveLength(1);
          t.policy.dispose();
          await t.pc.stop('back');
        }
      },
    );
  });
});
