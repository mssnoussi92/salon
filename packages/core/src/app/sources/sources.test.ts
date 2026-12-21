// Specifications of the session pool, the source finder and grouped Live TV (ADR-0020 §1, §2.4,
// §2.5, §4). DESIGN PR ADR-0020-SOURCES: the limits, the purposes and the privacy of the shapes are
// checked now; each `it.todo` becomes a real test in round 13 (`CORE-19a`, `CORE-19c`,
// `CORE-19d`), on fakes of the DataClient and the SecretStore and on the several-accounts mock
// (`QA-02b`). Placeholders only: provider.example, USER, PASS (AGENTS.md rule 2).
// CORE-19a: the pool's (P) and the play holds' (H) specifications are real tests, on the fakes of
// sources.test-support.ts, the account services over the real salon-library (P2, P3, P9) and the
// real data runtime (P12). CORE-19c: the finder's (F) are in finder.test.ts.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { failureOf, flush, RecordingLogger, testClock } from '../../data/catalogue.test-support.ts';
import type { CatalogueRepository, DataClient } from '../../data/index.ts';
import { appError, fail, type AccountId } from '../../domain/index.ts';
import {
  MB,
  writable,
  type HttpRequest,
  type HttpResponse,
  type PlaybackRoute,
  type PlaybackState,
  type ReadableStore,
  type SourceDeps,
  type SourceFactory,
  type Unsubscribe,
} from '../../ports/index.ts';
import { xtreamFactory, type XtreamConfig } from '../../sources/xtream/index.ts';
import { createDataRuntime } from '../../worker/runtime.ts';
import { gatedStorage, PanelTransport } from '../../worker/worker.test-support.ts';
import { OTHER_SERVER, saveAccount, setupAccounts } from '../accounts/accounts.test-support.ts';
import {
  DEFAULT_GROUPED_LIVE,
  FINDER_LIMITS,
  GROUPED_LIVE_SETTING,
  POOL_LIMITS,
} from './limits.ts';
import { createPlayHolds } from './play-holds.ts';
import { createSourceSessionPool } from './pool.ts';
import {
  accountOf,
  CAPABILITIES,
  contextOf,
  deferred,
  holdCloses,
  holdOpens,
  IDLE,
  MINUTE,
  nameOf,
  PREFS,
  setupPool,
  TARGET,
  type TestPool,
} from './sources.test-support.ts';
import {
  HOLD_PURPOSES,
  type AccountSearch,
  type ChannelSource,
  type FindOpts,
  type FindOrigin,
  type GroupedChannel,
  type GroupedChannels,
  type GroupedLive,
  type GroupedLiveDeps,
  type GroupedRail,
  type GroupNote,
  type HoldPurpose,
  type LiveGroup,
  type LiveGroupMember,
  type PlayHolds,
  type PlayHoldsDeps,
  type SessionHold,
  type SourceCandidate,
  type SourceFinder,
  type SourceFinderDeps,
  type SourceSessionPool,
  type SourceSessionPoolDeps,
} from './types.ts';

describe('limits and settings (ADR-0020 §1.4, §2.4, §2.5, §4.1)', () => {
  it('keeps at most 4 lookup sessions, closed 10 min after their last use', () => {
    expect(POOL_LIMITS).toEqual({ maxLookupSessions: 4, idleCloseMs: 600_000 });
  });

  it('reads at most 2 categories per account and lookup, and keeps 200 results for 12 h', () => {
    expect(FINDER_LIMITS).toEqual({
      maxCategoriesPerAccount: 2,
      parallelAccounts: 2,
      maxResults: 200,
      resultTtlMs: 43_200_000,
    });
  });

  it('stores grouped Live TV as the device setting live.allAccounts, on by default', () => {
    expect(GROUPED_LIVE_SETTING).toBe('live.allAccounts');
    expect(DEFAULT_GROUPED_LIVE).toBe(true);
  });

  it('holds a session for four purposes', () => {
    expect(HOLD_PURPOSES).toEqual(['active', 'play', 'lookup', 'maintenance']);
  });
});

/** The fields no shape of this module may have (ADR-0020 §1.3; AGENTS.md rules 2 and 12). */
type Forbidden = 'url' | 'username' | 'password' | 'secrets' | 'nickname' | 'host' | 'baseUrl';
/** `true` exactly when `T` has none of the forbidden fields. */
type HoldsNone<T> = [Extract<keyof T, Forbidden>] extends [never] ? true : false;

describe('the shapes hold no secret, URL, host or nickname (ADR-0020 §1.3)', () => {
  it('a candidate, a search row, a member, a source and a note carry none', () => {
    expectTypeOf<HoldsNone<SourceCandidate>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<Extract<AccountSearch, { state: 'found' }>>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<LiveGroupMember>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<ChannelSource>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<GroupNote>>().toEqualTypeOf<true>();
    // The check itself: a shape with a URL fails it.
    expectTypeOf<HoldsNone<{ readonly url: string }>>().toEqualTypeOf<false>();
    expect(true).toBe(true);
  });

  it('the pool alone opens and closes sessions; the finder can only read a catalogue', () => {
    expectTypeOf<SourceSessionPoolDeps['data']>().toEqualTypeOf<
      Pick<DataClient, 'openSession' | 'closeSession'>
    >();
    expectTypeOf<SourceFinderDeps['data']>().toEqualTypeOf<Pick<DataClient, 'catalogue'>>();
    expectTypeOf<SourceFinderDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });

  it("play holds wrap the controller's resolver only, follow its state and read no secret", () => {
    expectTypeOf<PlayHolds['resolver']>().toEqualTypeOf<Pick<DataClient, 'resolvePlayback'>>();
    expectTypeOf<PlayHoldsDeps['data']>().toEqualTypeOf<Pick<DataClient, 'resolvePlayback'>>();
    expectTypeOf<PlayHolds['follow']>().parameter(0).toEqualTypeOf<ReadableStore<PlaybackState>>();
    expectTypeOf<PlayHolds['follow']>().returns.toEqualTypeOf<Unsubscribe>();
    expectTypeOf<PlayHoldsDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });
});

describe('the shapes round 13 writes to (ADR-0020 §1, §2.4, §4)', () => {
  it('a hold names its account and purpose, ends by a signal and holds no secret', () => {
    expectTypeOf<SessionHold['purpose']>().toEqualTypeOf<HoldPurpose>();
    expectTypeOf<SessionHold['ended']>().toEqualTypeOf<AbortSignal>();
    expectTypeOf<HoldsNone<SessionHold>>().toEqualTypeOf<true>();
    expectTypeOf<SourceSessionPool['hold']>().returns.resolves.toEqualTypeOf<SessionHold>();
    expect(true).toBe(true);
  });

  it('a lookup starts from an account and an item, never a URL, and asks for the first copy or all', () => {
    expectTypeOf<HoldsNone<FindOrigin>>().toEqualTypeOf<true>();
    expectTypeOf<FindOpts['mode']>().toEqualTypeOf<'first' | 'all'>();
    expectTypeOf<SourceFinder['find']>().parameter(0).toEqualTypeOf<FindOrigin>();
    expectTypeOf<SourceFinder['find']>().parameter(1).toEqualTypeOf<FindOpts>();
    expect(true).toBe(true);
  });

  it('grouped Live TV gives groups and rows with notes, holds no secret and reads catalogues only', () => {
    expectTypeOf<GroupedRail['groups']>().toEqualTypeOf<readonly LiveGroup[]>();
    expectTypeOf<GroupedChannels['rows']>().toEqualTypeOf<readonly GroupedChannel[]>();
    expectTypeOf<GroupedLive['rail']>().returns.resolves.toEqualTypeOf<GroupedRail>();
    expectTypeOf<GroupedLive['channels']>().returns.resolves.toEqualTypeOf<GroupedChannels>();
    expectTypeOf<HoldsNone<LiveGroup>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<GroupedChannel>>().toEqualTypeOf<true>();
    expectTypeOf<GroupedLiveDeps['data']>().toEqualTypeOf<Pick<DataClient, 'catalogue'>>();
    expectTypeOf<GroupedLiveDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });
});

/** The session calls among the account services' events (no stops, checks or clears). */
const sessionCalls = (events: readonly string[]): string[] =>
  events.filter((event) => /^(open|close):/.test(event));

/** Every lookup in these specs reads a category list. */
const LOOKUP = 'load-categories';

describe('SourceSessionPool (ADR-0020 §1; CORE-19a)', () => {
  it('P1: the first hold of an account reads its secrets from the SecretStore and opens its session once; a second hold, even while the open waits, shares it (one openSession)', async () => {
    const t = setupPool();
    const a = t.id(1);
    const gate = holdOpens(t);
    const first = t.pool.hold(a, 'lookup', LOOKUP);
    const second = t.pool.hold(a, 'lookup', 'load-category');
    await flush();
    expect(t.events).toEqual(['open:1']);
    expect(t.pool.open.get()).toEqual([]);
    gate.resolve();
    const [one, two] = await Promise.all([first, second]);
    expect(t.events).toEqual(['open:1']);
    expect(t.reads()).toBe(1);
    const account = accountOf(1);
    expect(t.data.open.get(a)).toEqual({
      accountId: a,
      libraryKey: account.libraryKey,
      sourceType: 'xtream',
      config: { baseUrl: 'http://provider.example:8080' },
      secrets: { username: 'USER', password: 'PASS' },
    });
    expect(one).toMatchObject({ accountId: a, purpose: 'lookup', capabilities: CAPABILITIES });
    expect(two.ended).toBe(one.ended);
    expect(t.pool.open.get()).toEqual([a]);
    // A hold of an open session, for any purpose, opens nothing and reads no secret.
    await t.pool.hold(a, 'play', 'play');
    expect(t.events).toEqual(['open:1']);
    expect(t.reads()).toBe(1);
  });

  it('P2: SessionService.activate takes an `active` hold on the new account and releases the old one, which closes at once unless another hold remains (credentials wiped at a switch, 03 §4.9)', async () => {
    const t = await setupAccounts();
    const a = await saveAccount(t, 'Trial Monday');
    const b = await saveAccount(t, 'Backup', OTHER_SERVER);
    await flush();
    expect(t.activeId.get()).toBe(b);
    // A lookup read the account in use a minute ago: its idle delay still runs at the switch.
    (await t.pool.hold(b, 'lookup', LOOKUP)).release();
    t.clock.advance(MINUTE);
    t.events.length = 0;
    const gate = deferred<void>();
    t.data.openGate = gate.promise;
    const switching = t.session.activate(a);
    await flush();
    // The old account's session closed at once (that delay doesn't keep it) and before the new one
    // opens; no account held as active.
    expect(t.events).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`]);
    expect(t.data.open.has(b)).toBe(false);
    expect(t.activeId.get()).toBeNull();
    t.data.openGate = null;
    gate.resolve();
    await switching;
    expect(t.activeId.get()).toBe(a);
    expect(t.pool.open.get()).toEqual([a]);

    // Another hold keeps the old account's session across a switch, until its own idle delay.
    const lookup = await t.pool.hold(a, 'lookup', LOOKUP);
    t.events.length = 0;
    await t.session.activate(b);
    expect(sessionCalls(t.events)).toEqual([`open:${b}`]);
    expect(t.data.open.has(a)).toBe(true);
    lookup.release();
    t.clock.advance(IDLE);
    expect(sessionCalls(t.events)).toEqual([`open:${b}`, `close:${a}`]);
    t.session.dispose();
  });

  it('P3: an account already open for `lookup` that becomes active is not opened again; its holds go on', async () => {
    const t = await setupAccounts();
    const a = await saveAccount(t, 'Trial Monday');
    const b = await saveAccount(t, 'Backup', OTHER_SERVER);
    const lookup = await t.pool.hold(a, 'lookup', LOOKUP);
    t.events.length = 0;
    await t.session.activate(a);
    expect(sessionCalls(t.events)).toEqual([`close:${b}`]);
    expect(t.session.active.get()?.id).toBe(a);
    expect(lookup.ended.aborted).toBe(false);
    // The lookup goes; the active hold keeps the session.
    lookup.release();
    t.clock.advance(IDLE);
    expect(t.data.open.has(a)).toBe(true);
    expect(sessionCalls(t.events)).toEqual([`close:${b}`]);
    t.session.dispose();
  });

  it('P4: the last `lookup` or `play` hold released starts the 10 min idle delay; a new hold within it keeps the session; after it, closeSession', async () => {
    const t = setupPool();
    const a = t.id(1);
    const first = await t.pool.hold(a, 'lookup', LOOKUP);
    first.release();
    first.release();
    t.clock.advance(IDLE - 1);
    expect(t.events).toEqual(['open:1']);
    // A new hold within the delay keeps the session; the delay counts from its release.
    const again = await t.pool.hold(a, 'play', 'play');
    t.clock.advance(5 * MINUTE);
    again.release();
    t.clock.advance(IDLE - 1);
    expect(t.events).toEqual(['open:1']);
    expect(t.pool.open.get()).toEqual([a]);
    t.clock.advance(1);
    expect(t.events).toEqual(['open:1', 'close:1']);
    expect(t.pool.open.get()).toEqual([]);
    expect(again.ended.aborted).toBe(true);
    // Opened again at the next hold.
    await t.pool.hold(a, 'lookup', LOOKUP);
    expect(t.events).toEqual(['open:1', 'close:1', 'open:1']);
    // `active` and `maintenance` alone close at once when they go.
    t.events.length = 0;
    (await t.pool.hold(t.id(2), 'active', 'start')).release();
    (await t.pool.hold(t.id(3), 'maintenance', 'clear-cache')).release();
    expect(t.events).toEqual(['open:2', 'close:2', 'open:3', 'close:3']);
    // `active` going last closes at once even within the idle delay of a `lookup` or `play` hold
    // released before it: a switch wipes the old account's credentials at once (03 §4.9).
    t.events.length = 0;
    for (const [n, purpose] of [
      [4, 'lookup'],
      [5, 'play'],
    ] as const) {
      (await t.pool.hold(t.id(n), purpose, LOOKUP)).release();
      t.clock.advance(MINUTE);
      const active = await t.pool.hold(t.id(n), 'active', 'switch-account');
      active.release();
      expect(t.events.slice(-1)).toEqual([`close:${String(n)}`]);
      expect(active.ended.aborted).toBe(true);
    }
    expect(t.events).toEqual(['open:4', 'close:4', 'open:5', 'close:5']);
    // Nothing was left to close when those delays end.
    t.clock.advance(IDLE);
    expect(t.events).toHaveLength(4);
  });

  it('P5: a fifth lookup-only session closes the least recently used one first; a session with a `play` hold or the active one never closes for the limit', async () => {
    const t = setupPool();
    const active = t.id(1);
    const played = t.id(2);
    const [a, b, c, d, e, f] = [t.id(3), t.id(4), t.id(5), t.id(6), t.id(7), t.id(8)] as const;
    await t.pool.hold(active, 'active', 'start');
    await t.pool.hold(played, 'play', 'play');
    // Four lookup sessions: `a` still in use, then `b`, `c` and `d` used one after another.
    const inUse = await t.pool.hold(a, 'lookup', LOOKUP);
    for (const id of [b, c, d]) {
      t.clock.advance(1_000);
      (await t.pool.hold(id, 'lookup', LOOKUP)).release();
    }
    t.events.length = 0;
    // A fifth: the least recently used idle one closes before it opens (`b`, not `a` in use).
    t.clock.advance(1_000);
    const fifth = await t.pool.hold(e, 'lookup', LOOKUP);
    expect(t.events).toEqual(['close:4', 'open:7']);
    expect(inUse.ended.aborted).toBe(false);
    // Every lookup session in use: the least recently used closes, and its holder is told.
    const others = [await t.pool.hold(c, 'lookup', LOOKUP), await t.pool.hold(d, 'lookup', LOOKUP)];
    t.events.length = 0;
    await t.pool.hold(f, 'lookup', LOOKUP);
    expect(t.events).toEqual(['close:3', 'open:8']);
    expect(inUse.ended.aborted).toBe(true);
    expect([fifth, ...others].map((held) => held.ended.aborted)).toEqual([false, false, false]);
    // The active session and the one playing never closed for it.
    expect(t.data.open.has(active)).toBe(true);
    expect(t.data.open.has(played)).toBe(true);
    expect([...t.pool.open.get()].sort()).toEqual([active, played, c, d, e, f].sort());

    // An open still waiting is counted but never closed for the limit; opens waiting side by side
    // may go past it once they answer, until the next release closes the idle one.
    const w = setupPool({ maxLookupSessions: 1 });
    const gate = holdOpens(w);
    const first = w.pool.hold(w.id(1), 'lookup', LOOKUP);
    await flush();
    w.clock.advance(1_000);
    const second = w.pool.hold(w.id(2), 'lookup', LOOKUP);
    await flush();
    expect(w.events).toEqual(['open:1', 'open:2']);
    w.data.gate = null;
    gate.resolve();
    const [one, two] = await Promise.all([first, second]);
    expect(w.events).toEqual(['open:1', 'open:2']);
    expect([one.ended.aborted, two.ended.aborted]).toEqual([false, false]);
    expect(w.pool.open.get()).toEqual([w.id(1), w.id(2)]);
    two.release();
    expect(w.events).toEqual(['open:1', 'open:2', 'close:2']);
    expect(one.ended.aborted).toBe(false);
  });

  it("P6: drop (removed or replaced account) closes at once and aborts every hold's `ended`; a replaced account opens again with its new secrets at its next hold", async () => {
    const t = setupPool();
    const a = t.id(1);
    const lookup = await t.pool.hold(a, 'lookup', LOOKUP);
    const play = await t.pool.hold(a, 'play', 'play');
    await t.pool.drop(a);
    expect(t.events).toEqual(['open:1', 'close:1']);
    expect([lookup.ended.aborted, play.ended.aborted]).toEqual([true, true]);
    // Its holds' releases do nothing any more.
    lookup.release();
    play.release();
    t.clock.advance(IDLE);
    await t.pool.drop(a);
    expect(t.events).toEqual(['open:1', 'close:1']);
    // Replaced: the next hold opens with the secrets stored now.
    t.secrets.set(a, { username: 'USER', password: 'PASS2' });
    await t.pool.hold(a, 'lookup', LOOKUP);
    expect(t.data.open.get(a)?.secrets).toEqual({ username: 'USER', password: 'PASS2' });
    // Dropped while an open waits: closed only once it answers (a close sent before it would come
    // first in the worker), and the holder holds again, with the secrets stored then.
    await t.pool.drop(a);
    t.data.answers = true;
    t.events.length = 0;
    const gate = holdOpens(t);
    const waiting = t.pool.hold(a, 'lookup', LOOKUP);
    await flush();
    t.secrets.set(a, { username: 'USER', password: 'PASS3' });
    const dropped = t.pool.drop(a);
    await flush();
    expect(t.events).toEqual(['open:1']);
    t.data.gate = null;
    gate.resolve();
    await dropped;
    const held = await waiting;
    expect(t.events).toEqual(['open:1', 'opened:1', 'close:1', 'closed:1', 'open:1', 'opened:1']);
    expect(t.data.open.get(a)?.secrets).toEqual({ username: 'USER', password: 'PASS3' });
    expect(held.ended.aborted).toBe(false);
    // An open waits for a close of the same account still running: no open is sent before that
    // close has answered, so the close never wipes the newer session.
    t.events.length = 0;
    const closes = holdCloses(t);
    const dropping = t.pool.drop(a);
    const next = t.pool.hold(a, 'lookup', LOOKUP);
    await flush();
    expect(t.events).toEqual(['close:1']);
    t.data.closeGate = null;
    closes.resolve();
    await dropping;
    const reheld = await next;
    expect(t.events).toEqual(['close:1', 'closed:1', 'open:1', 'opened:1']);
    // A holder that holds again as soon as its `ended` fires waits for that close too.
    t.events.length = 0;
    let again: Promise<SessionHold> | undefined;
    reheld.ended.addEventListener('abort', () => {
      again = t.pool.hold(a, 'lookup', LOOKUP);
    });
    const closesAgain = holdCloses(t);
    const droppingAgain = t.pool.drop(a);
    await flush();
    expect(again).toBeDefined();
    expect(t.events).toEqual(['close:1']);
    t.data.closeGate = null;
    closesAgain.resolve();
    await droppingAgain;
    expect(await again).toMatchObject({ accountId: a, purpose: 'lookup' });
    expect(t.events).toEqual(['close:1', 'closed:1', 'open:1', 'opened:1']);
    expect(t.pool.open.get()).toEqual([a]);
  });

  it('P7: dropAll (Remove all accounts, Reset) closes every session', async () => {
    const t = setupPool();
    const active = await t.pool.hold(t.id(1), 'active', 'start');
    const lookup = await t.pool.hold(t.id(2), 'lookup', LOOKUP);
    (await t.pool.hold(t.id(3), 'play', 'play')).release();
    await t.pool.dropAll();
    expect(t.events).toEqual(['open:1', 'open:2', 'open:3', 'close:1', 'close:2', 'close:3']);
    expect(t.pool.open.get()).toEqual([]);
    expect(t.data.open.size).toBe(0);
    expect([active.ended.aborted, lookup.ended.aborted]).toEqual([true, true]);
    // Nothing left: nothing more to close.
    t.clock.advance(IDLE);
    await t.pool.dropAll();
    expect(t.events).toHaveLength(6);
  });

  it("P8: no secrets (STORAGE_LOST), an unknown account (UNKNOWN) or a failed open reject with the caller's op and keep nothing open", async () => {
    const t = setupPool();
    t.secrets.delete(t.id(1));
    await expect(t.pool.hold(t.id(1), 'lookup', LOOKUP)).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: LOOKUP },
    });
    // Secrets with nothing in them are none.
    t.secrets.set(t.id(2), { username: '' });
    await expect(t.pool.hold(t.id(2), 'maintenance', 'clear-cache')).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'clear-cache' },
    });
    t.accounts.delete(t.id(3));
    await expect(t.pool.hold(t.id(3), 'play', 'play')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'play' },
    });
    expect(t.events).toEqual([]);
    t.data.failure = fail('PROVIDER_UNREACHABLE', 'start', { details: 'timeout' });
    await expect(t.pool.hold(t.id(4), 'active', 'switch-account')).rejects.toMatchObject({
      error: { code: 'PROVIDER_UNREACHABLE', op: 'switch-account', details: 'timeout' },
    });
    expect(t.events).toEqual(['open:4']);
    expect(t.pool.open.get()).toEqual([]);
    expect(t.data.open.size).toBe(0);
    // Nothing was kept: the next hold tries again.
    t.data.failure = null;
    await t.pool.hold(t.id(4), 'active', 'start');
    expect(t.events).toEqual(['open:4', 'open:4']);
    expect(t.pool.open.get()).toEqual([t.id(4)]);
  });

  it("P9: AccountService.clearCache of an account that isn't active takes a `maintenance` hold, so a lookup session of that account stays open", async () => {
    const t = await setupAccounts();
    const a = await saveAccount(t, 'Trial Monday');
    const b = await saveAccount(t, 'Backup', OTHER_SERVER);
    // No account in use; a lookup reads `a`.
    await t.accounts.remove(b);
    const lookup = await t.pool.hold(a, 'lookup', LOOKUP);
    t.events.length = 0;
    await t.accounts.clearCache();
    expect(t.events).toEqual([`clear:${a}:all`]);
    expect(t.data.open.has(a)).toBe(true);
    // In its idle delay too: the clear doesn't cut the delay short.
    lookup.release();
    t.clock.advance(MINUTE);
    await t.accounts.clearCache();
    expect(t.events).toEqual([`clear:${a}:all`, `clear:${a}:all`]);
    t.clock.advance(IDLE - MINUTE - 1);
    expect(t.data.open.has(a)).toBe(true);
    t.clock.advance(1);
    expect(t.data.open.has(a)).toBe(false);
    t.session.dispose();
  });

  it('P10: logs carry the purpose and a code only: never a nickname, a host, an AccountId, USER or PASS', async () => {
    const t = setupPool({ maxLookupSessions: 1 });
    (await t.pool.hold(t.id(1), 'lookup', LOOKUP)).release();
    t.clock.advance(IDLE);
    await t.pool.hold(t.id(2), 'lookup', LOOKUP);
    await t.pool.hold(t.id(3), 'lookup', LOOKUP);
    t.data.failure = fail('PROVIDER_DOWN', 'start', {
      details: 'http://provider.example:8080 USER PASS',
    });
    await t.pool.hold(t.id(4), 'play', 'play').catch(() => undefined);
    // No secrets: the caller says so (the finder, once per page).
    t.secrets.delete(t.id(5));
    await t.pool.hold(t.id(5), 'lookup', LOOKUP).catch(() => undefined);
    await t.pool.dropAll();
    expect(t.log.lines).toEqual([
      { level: 'info', message: 'pool: session opened', fields: { purpose: 'lookup' } },
      { level: 'info', message: 'pool: session closed', fields: { why: 'idle' } },
      { level: 'info', message: 'pool: session opened', fields: { purpose: 'lookup' } },
      { level: 'info', message: 'pool: session closed', fields: { why: 'limit' } },
      { level: 'info', message: 'pool: session opened', fields: { purpose: 'lookup' } },
      {
        level: 'warn',
        message: 'pool: session not opened',
        fields: { purpose: 'play', code: 'PROVIDER_DOWN' },
      },
      { level: 'info', message: 'pool: session closed', fields: { why: 'dropped' } },
    ]);
    const text = JSON.stringify(t.log.lines);
    expect(text).not.toMatch(/USER|PASS|provider\.example|Example/);
    for (let n = 1; n <= 9; n += 1) expect(text).not.toContain(t.id(n));
  });

  it('P11: dispose stops the idle timers and leaves open sessions as they are', async () => {
    const t = setupPool();
    (await t.pool.hold(t.id(1), 'lookup', LOOKUP)).release();
    const play = await t.pool.hold(t.id(2), 'play', 'play');
    t.pool.dispose();
    // A release after it arms no timer either.
    play.release();
    t.clock.advance(2 * IDLE);
    expect(t.events).toEqual(['open:1', 'open:2']);
    expect(t.pool.open.get()).toEqual([t.id(1), t.id(2)]);
  });

  it('P12: a lookup session is an ordinary data session: its own provider, with the byte guard, behind the one scheduler; a hold carries no catalogue, and no device call lists a whole catalogue (non-negotiable 5)', async () => {
    // Every category's contents are past the device's limit, as the web transport would find.
    class TooLarge extends PanelTransport {
      override send(request: HttpRequest): Promise<HttpResponse> {
        if (request.maxBytes === undefined) return super.send(request);
        this.requests.push(request);
        return Promise.reject(
          fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: request.maxBytes + 1 }),
        );
      }
    }
    const created: SourceDeps[] = [];
    const spying: SourceFactory<XtreamConfig> = {
      ...xtreamFactory,
      create(session, deps) {
        created.push(deps);
        return xtreamFactory.create(session, deps);
      },
    };
    const transport = new TooLarge();
    const runtime = createDataRuntime({
      transport,
      clock: testClock(),
      log: new RecordingLogger(),
      storage: gatedStorage(),
      limits: { maxCategoryBytes: 4 * MB },
      random: () => 0,
      sources: [spying],
    });
    const records = new Map([1, 2].map((n) => [accountOf(n).id, accountOf(n)]));
    const pool = createSourceSessionPool({
      data: runtime,
      secrets: { get: () => Promise.resolve({ username: 'USER', password: 'PASS' }) },
      account: (id) => records.get(id),
      clock: testClock(),
      log: new RecordingLogger(),
    });
    const inUse = await pool.hold(accountOf(1).id, 'active', 'start');
    const lookup = await pool.hold(accountOf(2).id, 'lookup', LOOKUP);
    // Two sessions side by side, each its own device provider with the profile's byte guard,
    // over the one scheduler (the same `http`).
    expect(created).toHaveLength(2);
    for (const deps of created) {
      expect(deps).toMatchObject({ role: 'device', maxCategoryBytes: 4 * MB });
      expect(deps.http).toBe(created[0]?.http);
    }
    const lists = await runtime
      .catalogue(lookup.accountId)
      .categories('movie', { priority: 'user' });
    expect(lists.data.map((category) => category.id)).toEqual(['1', '2']);
    expect(await failureOf(runtime.catalogue(lookup.accountId).items('movie', '1'))).toMatchObject({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
    });
    // The category's request carried the device's limit.
    expect(
      transport.requests.filter((r) => r.maxBytes !== undefined).map((r) => r.maxBytes),
    ).toEqual([4 * MB]);
    // The account in use still answers from its own session.
    await expect(runtime.catalogue(inUse.accountId).categories('movie')).resolves.toMatchObject({
      data: [{ id: '1' }, { id: '2' }],
    });
    expectTypeOf<SessionHold>().not.toHaveProperty('catalogue');
    expectTypeOf<CatalogueRepository>().not.toHaveProperty('listAllItems');
    expectTypeOf<DataClient>().not.toHaveProperty('listAllItems');
  });

  it('P13: refuse (accounts being removed): every hold is refused with UNKNOWN and the op, one that shares an open session or waits for it too, and nothing opens; allowed again after it', async () => {
    const t = setupPool();
    const a = t.id(1);
    const b = t.id(2);
    const held = await t.pool.hold(a, 'lookup', LOOKUP);
    const refused = { error: { code: 'UNKNOWN', op: LOOKUP } };
    const allow = t.pool.refuse([a]);
    // Its open session isn't shared any more; the hold taken before stays until the drop.
    await expect(t.pool.hold(a, 'lookup', LOOKUP)).rejects.toMatchObject(refused);
    expect(held.ended.aborted).toBe(false);
    await t.pool.drop(a);
    expect(held.ended.aborted).toBe(true);
    await expect(t.pool.hold(a, 'play', 'play')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'play' },
    });
    expect(t.events).toEqual(['open:1', 'close:1']);
    // Another account isn't concerned.
    await t.pool.hold(b, 'lookup', LOOKUP);
    expect(t.events).toEqual(['open:1', 'close:1', 'open:2']);
    // The removal is over (it failed: the account is still saved): its next hold opens.
    allow();
    await t.pool.hold(a, 'lookup', LOOKUP);
    expect(t.events).toEqual(['open:1', 'close:1', 'open:2', 'open:1']);

    // A hold whose open waits: closed once it answers, and it isn't tried again.
    const w = setupPool();
    const gate = holdOpens(w);
    const waiting = w.pool.hold(a, 'lookup', LOOKUP).catch((caught: unknown) => caught);
    await flush();
    w.pool.refuse([a]);
    const dropping = w.pool.drop(a);
    w.data.gate = null;
    gate.resolve();
    await dropping;
    expect(await waiting).toMatchObject(refused);
    expect(w.events).toEqual(['open:1', 'close:1']);

    // A hold that waits for an earlier close: it never opens.
    const x = setupPool();
    await x.pool.hold(a, 'lookup', LOOKUP);
    const closes = holdCloses(x);
    const closing = x.pool.drop(a);
    const next = x.pool.hold(a, 'lookup', LOOKUP).catch((caught: unknown) => caught);
    await flush();
    x.pool.refuse([a]);
    const last = x.pool.drop(a);
    x.data.closeGate = null;
    closes.resolve();
    await Promise.all([closing, last]);
    expect(await next).toMatchObject(refused);
    expect(x.events).toEqual(['open:1', 'close:1']);
    expect(x.pool.open.get()).toEqual([]);
  });
});

const ROUTE: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'expected' };

const playing = (accountId: AccountId): PlaybackState => ({
  s: 'playing',
  ctx: contextOf(accountId),
  route: ROUTE,
  paused: false,
  muted: false,
});

interface TestPlay extends TestPool {
  readonly play: ReturnType<typeof createPlayHolds>;
  readonly activeId: ReturnType<typeof writable<AccountId | null>>;
  /** Every hold PlayHolds asked the pool for, as `<purpose>:<n>`. */
  readonly holds: string[];
  /** The controller's resolve of Channel 1 in account `n`. */
  resolve(n: number): ReturnType<DataClient['resolvePlayback']>;
}

/** PlayHolds over a pool; account 1 is the active one (not held unless the test holds it). */
function setupPlay(limits?: Parameters<typeof setupPool>[0]): TestPlay {
  const t = setupPool(limits);
  const activeId = writable<AccountId | null>(t.id(1));
  const holds: string[] = [];
  const play = createPlayHolds({
    pool: {
      hold(id, purpose, op) {
        holds.push(`${purpose}:${nameOf(id)}`);
        return t.pool.hold(id, purpose, op);
      },
    },
    data: t.data,
    activeId,
    log: t.log,
  });
  return {
    ...t,
    play,
    activeId,
    holds,
    resolve: (n) => play.resolver.resolvePlayback(t.id(n), TARGET, PREFS),
  };
}

describe('PlayHolds (ADR-0020 §1.1; CORE-19a)', () => {
  it('H1: a resolve for an account that is not the active one takes a `play` hold on it before resolvePlayback (the session opened first when closed); a resolve for the active account takes none', async () => {
    const t = setupPlay();
    await t.pool.hold(t.id(1), 'active', 'start');
    await expect(t.resolve(2)).resolves.toMatchObject({ mode: 'live', container: 'm3u8' });
    expect(t.events).toEqual(['open:1', 'open:2', 'resolve:2']);
    expect(t.holds).toEqual(['play:2']);
    await t.resolve(1);
    expect(t.events).toEqual(['open:1', 'open:2', 'resolve:2', 'resolve:1']);
    expect(t.holds).toEqual(['play:2']);
    // That resolve let account 2's hold go (nothing follows the state here): its session closes
    // the idle delay after.
    await flush();
    t.clock.advance(IDLE - 1);
    expect(t.data.open.has(t.id(2))).toBe(true);
    t.clock.advance(1);
    expect(t.data.open.has(t.id(2))).toBe(false);
    expect(t.events.slice(-1)).toEqual(['close:2']);
  });

  it("H2: a CH+ to a grouped Live TV row of account B, 15 min after the list was read (B's lookup session closed by the idle delay, or at once by the limit): the hold opens B's session again and the resolve succeeds, never UNKNOWN", async () => {
    const t = setupPlay({ maxLookupSessions: 1 });
    await t.pool.hold(t.id(1), 'active', 'start');
    // The rows were read under a lookup hold, which went.
    (await t.pool.hold(t.id(2), 'lookup', 'load-category')).release();
    t.clock.advance(15 * MINUTE);
    expect(t.data.open.has(t.id(2))).toBe(false);
    await expect(t.resolve(2)).resolves.toMatchObject({ mode: 'live' });
    expect(t.events.slice(-3)).toEqual(['close:2', 'open:2', 'resolve:2']);
    // Account C's rows, then another account's lookup closed C at once by the limit.
    await t.pool.hold(t.id(3), 'lookup', 'load-category');
    await t.pool.hold(t.id(4), 'lookup', 'load-category');
    expect(t.data.open.has(t.id(3))).toBe(false);
    await expect(t.resolve(3)).resolves.toMatchObject({ mode: 'live' });
    expect(t.events.slice(-2)).toEqual(['open:3', 'resolve:3']);
  });

  it("H3: one `play` hold at a time: more resolves of the account playing (US-24's tries, a reopen, the busy retry, Try again) share it; a resolve for another account takes that account's hold, and the old one goes", async () => {
    const t = setupPlay();
    await t.pool.hold(t.id(1), 'active', 'start');
    await Promise.all([t.resolve(2), t.resolve(2)]);
    await t.resolve(2);
    expect(t.holds).toEqual(['play:2']);
    expect(t.events.filter((event) => event === 'open:2')).toHaveLength(1);
    await t.resolve(3);
    expect(t.holds).toEqual(['play:2', 'play:3']);
    // B's hold went: its session closes after the idle delay; C's stays while held.
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(2))).toBe(false);
    expect(t.data.open.has(t.id(3))).toBe(true);
  });

  it("H4: the hold goes when playback leaves its account (state idle, or a context of another account); failed on that account keeps it; the pool's idle delay counts from then", async () => {
    const t = setupPlay();
    const state = writable<PlaybackState>({ s: 'idle' });
    t.play.follow(state);
    await t.pool.hold(t.id(1), 'active', 'start');
    await t.resolve(2);
    state.set(playing(t.id(2)));
    state.set({ s: 'releasing', reason: 'zap' });
    state.set({
      s: 'failed',
      ctx: contextOf(t.id(2)),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    });
    await flush();
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(2))).toBe(true);
    // Idle: let go, and the session closes the idle delay after.
    state.set({ s: 'idle' });
    await flush();
    t.clock.advance(IDLE - 1);
    expect(t.data.open.has(t.id(2))).toBe(true);
    t.clock.advance(1);
    expect(t.data.open.has(t.id(2))).toBe(false);
    // A context of another account (the active one here) lets it go too.
    await t.resolve(3);
    state.set(playing(t.id(3)));
    state.set({ s: 'starting', ctx: contextOf(t.id(1)), route: ROUTE, since: 0 });
    await flush();
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(3))).toBe(false);
  });

  it('H5: while the hold lasts the limit never closes that session (P5)', async () => {
    const t = setupPlay({ maxLookupSessions: 2 });
    await t.pool.hold(t.id(1), 'active', 'start');
    await t.resolve(2);
    for (const n of [3, 4, 5, 6]) {
      t.clock.advance(1_000);
      await t.pool.hold(t.id(n), 'lookup', 'load-category');
    }
    expect(t.events.filter((event) => event.startsWith('close:'))).toEqual(['close:3', 'close:4']);
    expect(t.data.open.has(t.id(2))).toBe(true);
    await t.resolve(2);
    expect(t.holds).toEqual(['play:2']);
  });

  it('H6: a hold that fails (STORAGE_LOST, UNKNOWN for a removed account, a failed open) rejects the resolve with that AppFailure, op `play`: the controller takes its resolve failure path', async () => {
    const t = setupPlay();
    t.secrets.delete(t.id(2));
    await expect(t.resolve(2)).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'play' },
    });
    t.accounts.delete(t.id(3));
    await expect(t.resolve(3)).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'play' } });
    t.data.failure = fail('PROVIDER_UNREACHABLE', 'start');
    await expect(t.resolve(4)).rejects.toMatchObject({
      error: { code: 'PROVIDER_UNREACHABLE', op: 'play' },
    });
    expect(t.events.filter((event) => event.startsWith('resolve:'))).toEqual([]);
    // A failed hold is not kept: the next resolve holds again.
    t.data.failure = null;
    await expect(t.resolve(4)).resolves.toMatchObject({ mode: 'live' });
    expect(t.holds).toEqual(['play:2', 'play:3', 'play:4', 'play:4']);
  });

  it("H7: the hold's `ended` (the account removed or replaced while it plays): forgotten; the next resolve holds again", async () => {
    const t = setupPlay();
    await t.resolve(2);
    await t.pool.drop(t.id(2));
    expect(t.log.lines.map((line) => line.message)).toContain(
      'play holds: the session ended under playback',
    );
    await expect(t.resolve(2)).resolves.toMatchObject({ mode: 'live' });
    expect(t.holds).toEqual(['play:2', 'play:2']);
    expect(t.events).toEqual(['open:2', 'resolve:2', 'close:2', 'open:2', 'resolve:2']);
  });

  it('H8: dispose releases the hold and stops following the state', async () => {
    const t = setupPlay();
    const state = writable<PlaybackState>({ s: 'idle' });
    const unfollow = t.play.follow(state);
    // Following again replaces the first: one subscription.
    const again = t.play.follow(state);
    await t.resolve(2);
    t.play.dispose();
    await flush();
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(2))).toBe(false);
    // No longer following: a new hold stays whatever the state says.
    await t.resolve(3);
    state.set(playing(t.id(4)));
    state.set({ s: 'idle' });
    await flush();
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(3))).toBe(true);
    unfollow();
    again();
    // Its own unsubscribe stops a follow too.
    const t2 = setupPlay();
    const state2 = writable<PlaybackState>({ s: 'idle' });
    const stop = t2.play.follow(state2);
    await t2.resolve(2);
    stop();
    state2.set(playing(t2.id(1)));
    await flush();
    t2.clock.advance(IDLE);
    expect(t2.data.open.has(t2.id(2))).toBe(true);
  });

  it('H9: activeId names an account only once its `active` hold has opened: a resolve while it is null (a switch running) takes a `play` hold, so it never meets a closed session', async () => {
    const t = setupPlay();
    t.activeId.set(null);
    await expect(t.resolve(1)).resolves.toMatchObject({ mode: 'live' });
    expect(t.holds).toEqual(['play:1']);
    expect(t.events).toEqual(['open:1', 'resolve:1']);
    // Its `active` hold opened: its resolves take none, and the play hold goes.
    await t.pool.hold(t.id(1), 'active', 'switch-account');
    t.activeId.set(t.id(1));
    await t.resolve(1);
    expect(t.holds).toEqual(['play:1']);
    t.clock.advance(IDLE);
    expect(t.data.open.has(t.id(1))).toBe(true);
    expect(t.events).toEqual(['open:1', 'resolve:1', 'resolve:1']);
  });
});

// SourceFinder (ADR-0020 §2.4, §2.5; CORE-19c): F1–F15 are real tests in finder.test.ts, over the
// real data runtime and QA-02b's catalogues.

describe('GroupedLive (ADR-0020 §4; CORE-19d)', () => {
  it.todo(
    'G1: enabled only when live.allAccounts is on and at least two accounts take part; with one, Live TV uses CatalogueService as today',
  );
  it.todo(
    'G2: the rail groups categories by category key across accounts; several categories of one account with one key are members of one entry',
  );
  it.todo(
    "G3: visibility per member under its own library (adult switch, override, tags against that host's selection); an entry shows when one member is visible",
  );
  it.todo(
    'G4: rail order: entries with a member of the account in use, in its order; then the others, account by account in saved order, each in its own order',
  );
  it.todo(
    "G5: opening an entry reads each visible member's items, one category per account, in the `visible` lane; a hidden member is not read",
  );
  it.todo('G6: a member that fails or is too large is left out and gets a note; the others show');
  it.todo(
    'G7: channels with equal item keys and no language conflict become one row; sources: the account in use first, then saved order, then provider order',
  );
  it.todo(
    "G8: row order: the first member's channel order, then channels only in later members, member by member",
  );
  it.todo(
    "G9: a row is a favourite when one source is; setFavourite(on) writes the first source's favourite in its own library; off clears every source's",
  );
  it.todo(
    "G10: favourites() reads the live favourites of every taking-part account's library (no catalogue request) and merges them into rows",
  );
  it.todo(
    'G11: hide writes a `hide` override for every visible member in its own library, with its nameSnapshot',
  );
  it.todo(
    'G12: an account that is removed, replaced or expires leaves the rail at the next change (onChanged); a new account joins it',
  );
  it.todo(
    'G13: setSetting applies at once and stores the Setting record; a failed write restores and rejects',
  );
  it.todo(
    'G14: its holds are `lookup`; on the account in use a hold shares the open session, so nothing opens twice',
  );
  it.todo(
    "G15: nowNext(accountId, channels) reads that account's now/next (another account's under a `lookup` hold); a row's line and the zap banner of a row of account B come from B, never from the account in use's catalogue; it answers whatever `enabled` says, so a live copy's banner reads it with grouped Live TV off",
  );
});
