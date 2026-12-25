// How long a person waits for another account's copy (CORE-21b; ADR-0020 §3.4), in a household of 22
// accounts on 8 servers some of which don't answer: the policy, the finder, the pool, the data runtime
// and its one scheduler are the real ones, on the test's clock. A provider takes 300 ms to answer and
// the home server 50 ms: how long the household's take is UNVERIFIED.
import { afterEach, describe, expect, it } from 'vitest';
import { flush, RecordingLogger } from '../../data/catalogue.test-support.ts';
import { appError, itemKeyOf } from '../../domain/index.ts';
import { writable, type Db, type PlaybackState, type PlayContext } from '../../ports/index.ts';
import { FINDER_LIMITS } from '../sources/limits.ts';
import { setupWaits, STEP_MS } from '../sources/waits.test-support.ts';
import { createOtherSources, type OtherSourcesState } from './other-sources.ts';

const ACCOUNTS = Array.from({ length: 22 }, (_, at) => at + 1);
/** Accounts 1, 9 and 17 are on the first server, and so on. */
const serverOf = (n: number): number => ((n - 1) % 8) + 1;

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
});

interface Household {
  readonly having: readonly number[];
  readonly isIndexed?: boolean;
  /** The first ones of the saved order after the account that fails: each on another server. */
  readonly dead: number;
  readonly how?: 'never' | 'refused';
  /** How each start ends, a second later. Default: it is on its way when the test ends. */
  readonly starts?: 'playing' | 'failed';
  /** The one account whose copy plays, whatever `starts` says. */
  readonly good?: number;
  /** Default: the household's 22, on their 8 servers. */
  readonly accounts?: readonly number[];
  /** Default: each on one of 8. */
  readonly serverOf?: (n: number) => number;
  /** Ms before an account begins to answer, or that it doesn't. Default: 300. */
  readonly begins?: (n: number) => number | 'never' | 'refused';
}

/** The first film of the household fails, in a player that does what `mode` says. */
async function setup(mode: 'ask' | 'auto', o: Household) {
  const state = writable<PlaybackState>({ s: 'idle' });
  const waits = await setupWaits({
    ...{ accounts: o.accounts ?? ACCOUNTS, having: o.having, playback: state },
    serverOf: o.serverOf ?? serverOf,
    indexed: o.isIndexed === true ? ACCOUNTS : [],
  });
  const { t, origin } = waits;
  const { clock, transport } = t;
  transport.pace = (n) => (n > 1 && n <= o.dead + 1 ? (o.how ?? 'never') : (o.begins?.(n) ?? 300));
  const intents = writable(0);
  const starts: { readonly from: number; to: number }[] = [];
  const error = appError('STREAM_FAILED', 'play');
  const policy = createOtherSources({
    playback: {
      state,
      position: writable({ current: 0 }),
      play(ctx) {
        intents.update((count) => count + 1);
        const start = { from: clock.monotonic(), to: Infinity };
        starts.push(start);
        state.set({ s: 'starting', ctx, route: {} as never, since: 0 });
        clock.after(1_000, () => {
          start.to = clock.monotonic();
          const isGood = o.good !== undefined && ctx.accountId === t.id(o.good);
          if (o.starts === 'playing' || isGood) state.set({ s: 'playing', ctx } as PlaybackState);
          else if (o.starts === 'failed') state.set({ s: 'failed', ctx, error, external: [] });
        });
        return Promise.resolve();
      },
    },
    intents,
    finder: t.finder,
    accounts: t.views,
    db: { put: () => Promise.resolve() } as unknown as Db,
    clock,
    log: new RecordingLogger(),
  });
  ends.push(() => {
    policy.dispose();
    t.close();
  });
  await policy.setMode(mode);
  const { accountId, item } = origin;
  const itemKey = itemKeyOf(t.record(1).libraryKey, 'movie', item.id);
  const ctx: PlayContext = { accountId, item, itemKey, langHint: ['fr'] };
  const zero = clock.monotonic();
  state.set({ s: 'failed', ctx, error, external: [] });
  return {
    ...{ ...waits, policy, state, starts },
    seconds: () => (clock.monotonic() - zero) / 1_000,
  };
}

const isLooking = (now: OtherSourcesState): boolean =>
  now.s === 'looking' || (now.s === 'offers' && now.looking === true);

/** What the failure brings, and when, in seconds. */
async function failure(o: Household & { readonly mode: 'ask' | 'auto' }) {
  const { t, policy, seconds } = await setup(o.mode, o);
  let first: number | null = null;
  for (;;) {
    await flush(150);
    const now = policy.state.get();
    if (now.s === 'offers' || now.s === 'trying') first ??= seconds();
    if (!isLooking(now)) return { first, end: seconds(), requests: t.transport.requests };
    t.clock.advance(STEP_MS);
  }
}

type Requests = Awaited<ReturnType<typeof failure>>['requests'];
const together = (requests: Requests): number =>
  Math.max(
    ...requests.map(
      ({ from }) =>
        requests.filter((one) => one.from <= from && (one.to ?? Infinity) > from).length,
    ),
  );

function expectBounded(requests: Requests): void {
  expect(together(requests)).toBeLessThanOrEqual(3);
  for (let server = 1; server <= 8; server += 1) {
    const its = requests.filter(({ n }) => serverOf(n) === server);
    if (its.length > 0) expect(together(its)).toBe(1);
  }
}

/**
 * Ask me: the first offer, the end of the look, how many requests it sent; Switch automatically: the
 * start. Whatever the household: three servers at once, one request at a time to each.
 */
async function waits(of: Household) {
  const ask = await failure({ ...of, mode: 'ask' });
  const auto = await failure({ ...of, mode: 'auto' });
  for (const { requests } of [ask, auto]) expectBounded(requests);
  return [ask.first, ask.end, ask.requests.length, auto.first];
}

type Luck = Readonly<Record<number, number | 'never' | 'refused'>>;

/** Until a copy plays, a minute at most; under Ask me a person takes 2 s to choose the first offer. */
async function untilPlaying(h: Awaited<ReturnType<typeof setup>>): Promise<void> {
  const { policy, state } = h;
  let seen: number | null = null;
  while (state.get().s !== 'playing' && h.seconds() < 60) {
    await h.pass(STEP_MS);
    const now = policy.state.get();
    if (now.s !== 'offers') {
      seen = null;
      continue;
    }
    seen ??= h.seconds();
    if (h.seconds() - seen >= 2) void policy.choose(now.offers[0] as never);
  }
}

describe('22 accounts on 8 servers', () => {
  // [first offer, end of the look, requests sent, automatic start]
  it.each([
    [0, 'never'],
    [4, 'never'],
    [4, 'refused'],
    [8, 'never'],
    [8, 'refused'],
  ] as const)(
    'the home server knows their films, %d are dead (%s): only the account that has it is asked',
    async (dead, how) => {
      for (const n of [dead + 2, 22]) {
        const figures = await waits({ having: [n], isIndexed: true, dead, how });
        expect(figures).toEqual([0.6, 0.6, 1, 0.6]);
      }
    },
  );

  // Without an index every account is asked. The dead ones are the first of the saved order, each on
  // another server: the worst place, and theirs once only, for a dead account goes last afterwards.
  it.each([
    [0, 'never', [0.6, 4.8, 42, 2.6], [4.2, 4.8, 42, 4.8]],
    [4, 'never', [2.1, 17.1, 42, 4.1], [3.6, 17.1, 42, 5.6]],
    [4, 'refused', [0.6, 4.2, 38, 2.6], [1.8, 4.2, 38, 3.8]],
    // Eight servers silent out of eight, before anyone knows it: over the 3 s and the 6 s aimed at.
    [8, 'never', [3.6, 24, 42, 5.6], [6, 24, 42, 8]],
    [8, 'refused', [0.6, 3, 34, 2.6], [2.45, 3, 34, 3]],
  ] as const)('no index, %d are dead (%s)', async (dead, how, next, last) => {
    const of = { isIndexed: false, dead, how };
    // The first account that answers has the film; then the last one of the household alone.
    expect(await waits({ ...of, having: [dead + 2] })).toEqual(next);
    expect(await waits({ ...of, having: [22] })).toEqual(last);
  });

  it.each([0.4, 0.8, 1.5, 2.5])(
    'the list opened %d s into the look changes nothing for the start, asks nothing beside it, and goes on when it plays',
    async (openedAt) => {
      const o: Household = { having: [11, 14], dead: 8, starts: 'playing' };
      const alone = await failure({ ...o, mode: 'auto' });
      const h = await setup('auto', o);
      const { requests } = h.t.transport;
      await h.pass(openedAt * 1_000);
      const list = h.policy.list(new AbortController().signal);
      while (h.policy.state.get().s === 'looking') await h.pass(STEP_MS);
      expect(h.seconds()).toBe(alone.first);
      const before = requests.length;
      await h.pass(950);
      expect([h.state.get().s, requests.length]).toEqual(['starting', before]);
      await h.pass(40_000);
      const rows = (await list?.done) ?? [];
      // Those that answered are never said not to have.
      expect(rows.map(({ word }) => word === 'no-answer')).toEqual(
        ACCOUNTS.slice(1).map((n) => n <= 9),
      );
      expectBounded(requests);
      expect(together(requests.slice(before))).toBe(2);
    },
  );

  it.each(['ask', 'auto'] as const)(
    '%s: whatever is tried in one failure, an account that doesn’t answer is asked a few times, for 9 s in all',
    async (mode) => {
      const h = await setup(mode, { having: [12, 15, 18, 21], dead: 8, starts: 'failed' });
      const { policy, starts } = h;
      for (;;) {
        // How long a person takes to choose; nobody chooses under Switch automatically.
        await h.pass(300);
        const now = policy.state.get();
        if (now.s === 'offers' && starts.length < 3) void policy.choose(now.offers[0] as never);
        else if (now.s !== 'trying' && !isLooking(now)) break;
      }
      expect(starts).toHaveLength(3);
      const { requests } = h.t.transport;
      for (const dead of ACCOUNTS.slice(1, 9)) {
        const turns = requests
          .filter(({ n }) => n === dead)
          .map((r) => (r.to ?? Infinity) - r.from);
        // A start or a choice cuts the turns: what an account that is only slow needs is one that isn't.
        expect(turns.length).toBeLessThanOrEqual(mode === 'auto' ? 3 : 5);
        const { lateMs, answerMs } = FINDER_LIMITS;
        expect(turns.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(2 * lateMs + answerMs);
      }
      expectBounded(requests);
      const beside = requests.filter((one) =>
        starts.some(({ from, to }) => (one.to ?? Infinity) > from && one.from < to),
      );
      expect(beside).toEqual([]);
    },
  );

  // The first copy that is found fails after a start of 1 s, the other one's account is slow to begin.
  it.each(
    (['ask', 'auto'] as const).flatMap((mode) =>
      [1_000, 1_600, 2_000, 2_500, 3_000, 4_000].map((ms) => [mode, ms] as const),
    ),
  )(
    '%s: a good copy whose account begins to answer after %d ms plays, though a start cut its turn short',
    async (mode, ms) => {
      for (const others of [3, 8]) {
        const h = await setup(mode, {
          ...{ accounts: ACCOUNTS.slice(0, others + 1), having: [2, 3], dead: 0 },
          ...{ starts: 'failed', good: 3, begins: (n) => (n === 3 ? ms : 300) },
        });
        await untilPlaying(h);
        expect(h.state.get().s).toBe('playing');
        expect(h.starts).toHaveLength(2);
      }
    },
  );

  // One server has the only good copy, on an account that is slow to begin, and others that are silent,
  // slow or cut off, as some servers do to an account that has ended (CORE-21d). Another one's copy fails.
  it.each(
    (['ask', 'auto'] as const).flatMap((mode) =>
      [
        ['silent', { 3: 'never', 5: 'refused', 6: 'refused' }],
        ['cut off, and one is slow too', { 3: 'refused', 5: 2_500, 6: 'refused' }],
        ['silent, both of the first', { 3: 'never', 5: 'never', 6: 'refused' }],
      ].map(([others, luck]) => [mode, others as string, luck as Luck] as const),
    ),
  )('%s, its server’s others are %s: the good copy plays', async (mode, _, luck) => {
    const h = await setup(mode, {
      ...{ accounts: ACCOUNTS.slice(0, 6), having: [2, 4], dead: 0, starts: 'failed', good: 4 },
      ...{ serverOf: (n) => Math.min(n, 3), begins: (n) => luck[n] ?? (n === 4 ? 3_000 : 300) },
    });
    await untilPlaying(h);
    expect(h.state.get().s).toBe('playing');
    expect(h.starts).toHaveLength(2);
  });
});
