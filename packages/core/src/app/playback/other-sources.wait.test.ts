// How long a person waits for another account's copy (CORE-21b; ADR-0020 §3.4), in a household of 22
// accounts on 8 servers some of which don't answer: the policy, the finder, the pool, the data runtime
// and its one scheduler are the real ones, on the test's clock. A provider takes 300 ms to answer and
// the home server 50 ms: how long the household's take is UNVERIFIED.
import { afterEach, describe, expect, it } from 'vitest';
import { flush, RecordingLogger } from '../../data/catalogue.test-support.ts';
import { appError, itemKeyOf } from '../../domain/index.ts';
import {
  writable,
  type Db,
  type PlaybackController,
  type PlaybackState,
  type PlayContext,
} from '../../ports/index.ts';
import { setupWaits, STEP_MS } from '../sources/waits.test-support.ts';
import { createOtherSources } from './other-sources.ts';

const ACCOUNTS = Array.from({ length: 22 }, (_, at) => at + 1);
/** Accounts 1, 9 and 17 are on the first server, and so on. */
const serverOf = (n: number): number => ((n - 1) % 8) + 1;

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
});

type Position = PlaybackController['position'];

/** What the first film's failure brings, and when, in seconds. */
async function failure(o: {
  readonly mode: 'ask' | 'auto';
  readonly having: readonly number[];
  readonly isIndexed: boolean;
  /** The first ones of the saved order after the account that fails: each on another server. */
  readonly dead: number;
  readonly how: 'never' | 'refused';
}) {
  const { t, origin } = await setupWaits({
    ...{ accounts: ACCOUNTS, having: o.having, serverOf },
    indexed: o.isIndexed ? ACCOUNTS : [],
  });
  const { clock, transport } = t;
  transport.pace = (n) => (n > 1 && n <= o.dead + 1 ? o.how : 300);
  const state = writable<PlaybackState>({ s: 'idle' });
  const intents = writable(0);
  const policy = createOtherSources({
    playback: {
      state,
      position: writable({ current: 0 }) as unknown as Position,
      // It is on its way when the test ends.
      play(ctx) {
        intents.update((count) => count + 1);
        state.set({ s: 'starting', ctx, route: {} as never, since: 0 });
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
  await policy.setMode(o.mode);
  const { accountId, item } = origin;
  const itemKey = itemKeyOf(t.record(1).libraryKey, 'movie', item.id);
  const ctx: PlayContext = { accountId, item, itemKey, langHint: ['fr'] };
  const zero = clock.monotonic();
  state.set({ s: 'failed', ctx, error: appError('STREAM_FAILED', 'play'), external: [] });
  let first: number | null = null;
  for (;;) {
    await flush(150);
    const now = policy.state.get();
    const passed = (clock.monotonic() - zero) / 1_000;
    if (now.s === 'offers' || now.s === 'trying') first ??= passed;
    if (now.s !== 'looking' && !(now.s === 'offers' && now.looking === true)) {
      return { first, end: passed, requests: transport.requests };
    }
    clock.advance(STEP_MS);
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

/**
 * Ask me: the first offer, the end of the look, how many requests it sent; Switch automatically: the
 * start. Whatever the household: three servers at once, one request at a time to each.
 */
async function waits(of: Omit<Parameters<typeof failure>[0], 'mode'>) {
  const ask = await failure({ ...of, mode: 'ask' });
  const auto = await failure({ ...of, mode: 'auto' });
  for (const { requests } of [ask, auto]) {
    expect(together(requests)).toBeLessThanOrEqual(3);
    for (let server = 1; server <= 8; server += 1) {
      const its = requests.filter(({ n }) => serverOf(n) === server);
      if (its.length > 0) expect(together(its)).toBe(1);
    }
  }
  return [ask.first, ask.end, ask.requests.length, auto.first];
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
});
