// Who the finder asks, when, and for how long (CORE-21b; ADR-0020 §2.4, §2.5). Account 1's film fails;
// what a household of 22 accounts waits is measured in ../playback/other-sources.wait.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import { writable, type PlaybackState } from '../../ports/index.ts';
import type { AccountSearch, FindOpts, FindOrigin, FindRun } from './types.ts';
import { setupWaits, type Waits } from './waits.test-support.ts';

const MINUTE = 60_000;
const all: FindOpts = { mode: 'all' };
/** A lookup that nobody asked for. */
const auto: FindOpts = { mode: 'first', skipSilent: true };

let opened: Waits[] = [];
afterEach(() => {
  for (const { t } of opened) t.close();
  opened = [];
});

async function setup(o: Parameters<typeof setupWaits>[0]) {
  const waits = await setupWaits(o);
  opened.push(waits);
  const { t } = waits;
  /** `found`, `failed`…, by account; a sure absence is `not-found`, the other one `partly`. */
  const states = (rows: readonly AccountSearch[]): string[] =>
    rows.map((row) => (row.state === 'not-found' && row.partly === true ? 'partly' : row.state));
  return {
    ...waits,
    states,
    /** These accounts' category lists were read earlier. */
    async saved(accounts: readonly number[]): Promise<void> {
      const reads = accounts.map(async (n) => {
        const hold = await t.pool.hold(t.id(n), 'lookup', 'load-categories');
        await t.client.catalogue(t.id(n)).categories('movie');
        hold.release();
      });
      await waits.pass(1_000);
      await Promise.all(reads);
    },
    /** When the row `at` of a run that starts now is `found`, in ms. */
    whenFound(run: FindRun, at: number): () => number | null {
      const zero = t.clock.monotonic();
      let foundAt: number | null = null;
      run.results.subscribe((rows) => {
        if (rows[at]?.state === 'found') foundAt ??= t.clock.monotonic() - zero;
      });
      return () => foundAt;
    },
    /** Starts a lookup; its requests as `<account> <seconds>`, from its start. */
    look(opts: FindOpts = all, origin: FindOrigin = waits.origin) {
      t.clear();
      const zero = t.clock.monotonic();
      const run = t.finder.find(origin, opts);
      return {
        run,
        states: () => states(run.results.get()),
        sent: () =>
          t.transport.requests.map(({ n, from }) => `${String(n)} ${String((from - zero) / 1000)}`),
      };
    },
  };
}

const TOGETHER = (): number => 2;

describe('SourceFinder, accounts that don’t answer (CORE-21b)', () => {
  it('each account is asked once, without repeats, and has 6 s to answer', async () => {
    const t = await setup({ accounts: [1, 2], having: [] });
    t.t.transport.pace = () => 'never';
    const { states, sent } = t.look();
    await t.pass(5_950);
    expect(states()).toEqual(['looking']);
    await t.pass(50);
    expect(states()).toEqual(['failed']);
    expect(sent()).toEqual(['2 0']);
  });

  it('one that keeps others waiting is left after 1.5 s, and asked again after them, with its 6 s', async () => {
    const t = await setup({ accounts: [1, 2, 3], having: [2, 3], serverOf: TOGETHER });
    t.t.transport.pace = (n) => (n === 2 ? 5_000 : 300);
    const { run, states, sent } = t.look();
    await t.pass(2_100);
    expect(states()).toEqual(['looking', 'found']);
    expect(sent()).toEqual(['2 0', '3 1.5', '3 1.8', '2 2.1']);
    await t.pass(10_000);
    await run.done;
    expect(states()).toEqual(['found', 'found']);
    expect(sent().slice(4)).toEqual(['2 7.1']);
  });

  // `cut`: the connection is refused, as some servers do to an account that has ended.
  it.each([
    ['silent', 'never', 'refused'],
    ['cut off', 'refused', 'never'],
    ['silent, both of them', 'never', 'never'],
  ] as const)(
    'its server’s others are %s: an account that is slow to begin has its 6 s all the same (CORE-21d)',
    async (_, second, third) => {
      // Account 5 keeps it from having them in its first turn.
      const t = await setup({ accounts: [1, 2, 3, 4, 5], having: [4], serverOf: TOGETHER });
      t.t.transport.pace = (n) => (n === 2 ? second : n === 4 ? 3_000 : third);
      for (const opts of [{ ...auto, failure: {} }, all]) {
        t.t.finder.forget();
        const { run, states } = t.look(opts);
        await t.pass(35_000);
        await run.done;
        expect(states()[2]).toBe('found');
      }
    },
  );

  it('last come those on a server that let a whole turn go by; one that cuts an account off isn’t one (CORE-21d)', async () => {
    // Accounts 2 and 5, 3 and 6, 4 and 7 are on servers that are off; 8 and 9 on one that isn't.
    const serverOf = (n: number): number => (n < 8 ? (n - 2) % 3 : 8);
    const t = await setup({ accounts: [1, 2, 3, 4, 5, 6, 7, 8, 9], having: [8], serverOf });
    t.t.transport.pace = (n) => (n < 8 ? 'never' : n === 8 ? 3_000 : 'refused');
    // Their last checks failed: they have their first turns after the others.
    t.t.views.update((views) =>
      views.map((view) =>
        [t.t.id(8), t.t.id(9)].includes(view.id)
          ? { ...view, checkError: appError('PROVIDER_DOWN', 'check-account') }
          : view,
      ),
    );
    const { run, states, sent } = t.look();
    const foundAt = t.whenFound(run, 6);
    await t.pass(30_000);
    await run.done;
    expect(sent().filter((one) => one.startsWith('8 '))).toEqual(['8 3', '8 9', '8 12']);
    expect([foundAt(), states()[6]]).toEqual([15_000, 'found']);
  });

  it('each silent account has its 6 s, after the others, one at a time on their server', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4], having: [4], serverOf: TOGETHER });
    t.t.transport.pace = (n) => (n === 4 ? 300 : 'never');
    const { run, states, sent } = t.look();
    await t.pass(16_000);
    await run.done;
    expect(states()).toEqual(['failed', 'failed', 'found']);
    expect(sent()).toEqual(['2 0', '3 1.5', '4 3', '4 3.3', '2 3.6', '3 9.6']);
  });

  it('three servers at once, one account at a time on each; two beside a picture that plays', async () => {
    const serverOf = (n: number): number => (n % 5) + 1;
    const accounts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (const [s, count] of [
      ['failed', 3],
      ['playing', 2],
    ] as const) {
      const t = await setup({ accounts, having: [], serverOf, playback: writable({ s }) });
      t.t.transport.pace = () => 300;
      const { run, sent } = t.look();
      expect(sent()).toEqual([]);
      await t.pass(0);
      expect(sent()).toHaveLength(count);
      await t.pass(6_000);
      await run.done;
      const { requests } = t.t.transport;
      for (const { from } of requests) {
        const open = requests.filter((one) => one.from <= from && (one.to ?? Infinity) > from);
        expect(open.length).toBeLessThanOrEqual(count);
        expect(new Set(open.map(({ n }) => serverOf(n))).size).toBe(open.length);
      }
    }
  });

  it('who goes first: the copies an index knows, then the saved order; last, one whose last check failed, one that was silent, the server that failed', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5, 6], having: [6], indexed: [6] });
    const { finder, transport, views, holds } = t.t;
    const id = (n: number) => t.t.id(n);
    transport.pace = (n) => (n === 3 ? 'never' : 300);
    t.look();
    await t.pass(12_000);
    for (const n of [2, 4, 5, 6]) finder.forget(id(n));
    views.update((list) =>
      list.map((view) =>
        view.id === id(2)
          ? { ...view, checkError: appError('PROVIDER_DOWN', 'check-account') }
          : view,
      ),
    );
    transport.pace = () => 300;
    t.look({ ...all, refused: [id(4)] });
    await t.pass(4_000);
    const order = holds.filter((hold) => hold.startsWith('hold:lookup:') && !hold.endsWith(':1'));
    expect(order).toEqual([6, 5, 2, 3, 4].map((n) => `hold:lookup:${String(n)}`));
  });

  it('a home server that hangs holds the providers for 1 s, no more', async () => {
    const t = await setup({ accounts: [1, 2, 3], having: [2, 3], indexed: [2, 3] });
    t.home.pace = 'never';
    t.t.transport.pace = () => 300;
    const { run, states, sent } = t.look();
    await t.pass(950);
    expect(sent()).toEqual([]);
    await t.pass(1_000);
    await run.done;
    expect(t.home.asked).toBe(2);
    expect(sent()).toEqual(['2 1', '3 1', '2 1.3', '3 1.3']);
    expect(states()).toEqual(['found', 'found']);
  });

  it('the account whose film failed doesn’t answer either: the film’s own name says what to look for', async () => {
    const t = await setup({ accounts: [1, 2, 3], having: [2, 3], indexed: [3] });
    t.t.transport.pace = (n) => (n === 2 ? 'never' : 300);
    const { item } = t.origin;
    const origin = { accountId: t.t.id(2), item: { ...item, id: '201' } };
    t.t.views.update((views) => views.filter(({ id }) => id !== t.t.id(1)));
    const { run, sent } = t.look(all, origin);
    await t.pass(3_000);
    await run.done;
    expect(sent()).toEqual(['2 0', '3 1.55']);
    expect(run.results.get()).toMatchObject([{ state: 'found', candidates: [{ level: 'exact' }] }]);
  });

  it('the signal ends the wait: every request is given up, and nobody else is asked', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5, 6], having: [6] });
    t.t.transport.pace = () => 'never';
    const stop = new AbortController();
    const { run, states, sent } = t.look({ ...all, signal: stop.signal });
    await t.pass(1_000);
    stop.abort();
    await run.done;
    await t.pass(10_000);
    expect(sent()).toEqual(['2 0', '3 0', '4 0']);
    expect(t.t.transport.requests.every(({ aborted }) => aborted)).toBe(true);
    expect(states()).toEqual(Array<string>(5).fill('waiting'));
  });
});

/** Two accounts a server, the first one's failed: 2 and 3, 4 and 5, and so on. */
const IN_PAIRS = (n: number): number => Math.floor(n / 2) + 1;
const TEN_OTHERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** The most requests at once, in all and to one server. */
function atOnce(
  requests: Waits['t']['transport']['requests'],
  serverOf: (n: number) => number,
): readonly [all: number, toOne: number] {
  let [all, toOne] = [0, 0];
  for (const { from, n } of requests) {
    const open = requests.filter((one) => one.from <= from && (one.to ?? Infinity) > from);
    all = Math.max(all, open.length);
    toOne = Math.max(toOne, open.filter((one) => serverOf(one.n) === serverOf(n)).length);
  }
  return [all, toOne];
}

describe('SourceFinder, one look for whoever asks (CORE-21b)', () => {
  // Three servers of five don't answer, the others take 600 ms; account 10 alone has the film.
  it.each([400, 800, 1_500, 2_500])(
    'the list opened %d ms into a failure’s look joins it: never a request more at once, nobody healthy is said not to answer',
    async (openedAt) => {
      const t = await setup({ accounts: TEN_OTHERS, having: [10], serverOf: IN_PAIRS });
      t.t.transport.pace = (n) => (n <= 7 ? 'never' : 600);
      const { run } = t.look({ ...auto, failure: {} });
      await t.pass(openedAt);
      const list = t.t.finder.find(t.origin, all);
      const foundAt: (number | null)[] = [null, null];
      const zero = t.t.clock.monotonic() - openedAt;
      for (const [at, { results }] of [run, list].entries()) {
        results.subscribe((rows) => {
          if (rows[8]?.state === 'found') foundAt[at] ??= t.t.clock.monotonic() - zero;
        });
      }
      await t.pass(40_000);
      await Promise.all([run.done, list.done]);
      expect(t.states(list.results.get())).toEqual([
        ...Array<string>(6).fill('failed'),
        ...['partly', 'partly', 'found', 'partly'],
      ]);
      expect(foundAt).toEqual([2_700, 2_700]);
      expect(atOnce(t.t.transport.requests, IN_PAIRS)).toEqual([3, 1]);
      // Nobody is asked again for the list: at most its two lists, or its two turns.
      for (const n of TEN_OTHERS) expect(t.t.sent(n).length).toBeLessThanOrEqual(2);
    },
  );

  it('the list asks those that the failure’s look left alone, and what only it waits for goes on without that look', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4], having: [3, 4], serverOf: IN_PAIRS });
    t.t.transport.pace = (n) => (n === 2 ? 'refused' : 600);
    t.look({ ...all, exclude: [t.t.id(3), t.t.id(4)] });
    await t.pass(100);
    t.t.transport.pace = () => 600;
    const { run } = t.look({ ...auto, failure: {} });
    await t.pass(300);
    const list = t.t.finder.find(t.origin, all);
    await t.pass(200);
    expect(t.states(run.results.get())).toEqual(['failed', 'looking', 'looking']);
    expect(t.states(list.results.get())).toEqual(['waiting', 'looking', 'looking']);
    await t.pass(5_000);
    await Promise.all([run.done, list.done]);
    expect(t.states(list.results.get())).toEqual(['partly', 'found', 'found']);
    expect(atOnce(t.t.transport.requests, IN_PAIRS)).toEqual([2, 1]);
  });

  it('an account that nobody had asked has its turn, whatever the others on its server do', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4], having: [4], serverOf: TOGETHER });
    t.t.transport.pace = (n) => (n === 4 ? 300 : 'never');
    const { run } = t.look({ ...auto, failure: {}, exclude: [t.t.id(4)] });
    await t.pass(7_000);
    const list = t.t.finder.find(t.origin, all);
    await t.pass(8_000);
    await Promise.all([run.done, list.done]);
    expect(t.states(list.results.get())).toEqual(['failed', 'failed', 'found']);
  });

  it('nothing is asked beside a start, whoever asked before it; two servers at once when it plays, three when it fails', async () => {
    for (const [then, count] of [
      ['playing', 2],
      ['failed', 3],
    ] as const) {
      const playback = writable<{ readonly s: PlaybackState['s'] }>({ s: 'failed' });
      const t = await setup({ accounts: TEN_OTHERS, having: [11], serverOf: IN_PAIRS, playback });
      t.t.transport.pace = () => 600;
      const { run, sent } = t.look({ ...auto, failure: {} });
      const list = t.t.finder.find(t.origin, all);
      await t.pass(500);
      expect(sent()).toEqual(['2 0', '4 0', '6 0']);
      playback.set({ s: 'starting' });
      await t.pass(5_000);
      expect(sent()).toHaveLength(3);
      expect(t.t.transport.requests.every(({ aborted }) => aborted)).toBe(true);
      t.t.transport.requests.length = 0;
      playback.set({ s: then });
      await t.pass(10_000);
      await Promise.all([run.done, list.done]);
      expect(atOnce(t.t.transport.requests, IN_PAIRS)).toEqual([count, 1]);
      expect(t.states(list.results.get())).toEqual([...Array<string>(9).fill('partly'), 'found']);
    }
  });

  it('a list opened during a start goes on beside it, two servers at once', async () => {
    const playback = writable<{ readonly s: PlaybackState['s'] }>({ s: 'starting' });
    const t = await setup({ accounts: TEN_OTHERS, having: [11], serverOf: IN_PAIRS, playback });
    t.t.transport.pace = () => 600;
    const { run, states } = t.look();
    await t.pass(10_000);
    await run.done;
    expect(states()[9]).toBe('found');
    expect(atOnce(t.t.transport.requests, IN_PAIRS)).toEqual([2, 1]);
  });
});

describe('SourceFinder, the wait for an answer (CORE-21b)', () => {
  it('starts when the request is sent: what a person opened may fill the queue, nobody is said not to answer', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4], having: [4], serverOf: TOGETHER });
    t.t.transport.pace = (n) => (n === 1 ? 9_000 : 300);
    const { client } = t.t;
    const opened = [1, 2, 3, 4].map((id) =>
      client.catalogue(t.t.id(1)).movieDetail(String(id), { priority: 'user' }),
    );
    await t.pass(0);
    const { run, states, sent } = t.look();
    await t.pass(8_900);
    // The first one has let the next go before it, which accuses nobody.
    expect([states(), sent()]).toEqual([['waiting', 'looking', 'waiting'], []]);
    await t.pass(5_000);
    await run.done;
    expect(states()).toEqual(['partly', 'partly', 'found']);
    await Promise.allSettled(opened);
  });

  it.each([7_000, 12_000, 28_000])(
    'ends when the answer begins: a category that takes %d ms to come is a late copy, not a silence',
    async (bodyMs) => {
      const t = await setup({ accounts: [1, 2, 3], having: [2, 3] });
      const { transport } = t.t;
      transport.pace = () => 500;
      transport.bodyPace = (n, call) => (n === 2 && call.startsWith('get_vod_str') ? bodyMs : 0);
      // Whoever wants the first sure copy doesn't wait for it.
      const first = t.look(auto);
      await t.pass(3_000);
      await first.run.done;
      expect(first.states()).toEqual(['waiting', 'found']);
      const { run, states, sent } = t.look();
      await t.pass(bodyMs + 450);
      expect(states()).toEqual(['looking', 'found']);
      await t.pass(100);
      await run.done;
      expect(states()).toEqual(['found', 'found']);
      expect(sent()).toEqual(['2 0']);
    },
  );
});

describe('SourceFinder, accounts that answer slowly (CORE-21b)', () => {
  it('three whose categories take 20 s keep the others waiting for 6 s, no more, and their copies come after', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5], having: [2, 3, 4, 5] });
    t.t.transport.pace = () => 300;
    t.t.transport.bodyPace = (n, call) => (n < 5 && call.startsWith('get_vod_str') ? 20_000 : 0);
    const { run, states, sent } = t.look();
    await t.pass(6_900);
    expect(states()).toEqual(['looking', 'looking', 'looking', 'found']);
    await t.pass(41_000);
    await run.done;
    expect(states()).toEqual(['found', 'found', 'found', 'found']);
    // The lists of their categories are there: one request more for each of those that stepped aside.
    expect(sent().filter((one) => one.startsWith('2 '))).toEqual(['2 0', '2 0.3', '2 6']);
    const again = t.look(auto);
    await again.run.done;
    expect(again.states()).toEqual(['found', 'found', 'found', 'found']);
  });

  it('the same when their category lists are saved, which is the usual state', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5], having: [2, 3, 4, 5] });
    t.t.transport.pace = () => 300;
    t.t.transport.bodyPace = (n, call) => (n < 5 && call.startsWith('get_vod_str') ? 20_000 : 0);
    await t.saved([2, 3, 4, 5]);
    const { run, states } = t.look();
    const foundAt = t.whenFound(run, 3);
    await t.pass(48_000);
    await run.done;
    expect(foundAt()).toBe(6_300);
    expect(states()).toEqual(['found', 'found', 'found', 'found']);
  });

  it('one that let the others go first is asked again, though all the others on its server are silent', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5], having: [4], serverOf: TOGETHER });
    t.t.transport.bodyPace = (_, call) => (call.startsWith('get_vod_str') ? 20_000 : 0);
    t.t.transport.pace = () => 300;
    await t.saved([4]);
    t.t.transport.pace = (n) => (n === 4 ? 300 : 'never');
    const { run, states, sent } = t.look();
    await t.pass(60_000);
    await run.done;
    expect(states()).toEqual(['failed', 'failed', 'found', 'failed']);
    // Nobody waits for the last one, which has its 6 s at once.
    expect(sent().slice(0, 4)).toEqual(['2 0', '3 1.5', '4 3', '5 9']);
  });
});

describe('SourceFinder, what it remembers of the accounts (CORE-21b)', () => {
  it('an account that refused is left alone for 5 min from the end of the look', async () => {
    const t = await setup({ accounts: [1, 2, 3], having: [] });
    t.t.transport.pace = (n) => (n === 2 ? 'refused' : 'never');
    t.look();
    await t.pass(6_000);
    // 5 min after its own answer, 6 s before 5 min after the look's end.
    t.t.clock.advance(5 * MINUTE - 6_000);
    const { run, sent } = t.look(auto);
    await run.done;
    expect(sent()).toEqual([]);
    t.t.clock.advance(6_000);
    const again = t.look(auto);
    await t.pass(6_000);
    await again.run.done;
    expect(again.sent()).toEqual(['2 0', '3 0']);
  });

  it('an account that has answered isn’t silent when one of its lists doesn’t come: the next failure asks it', async () => {
    const t = await setup({ accounts: [1, 2], having: [2] });
    t.t.transport.pace = () => 300;
    const { run, states, sent } = t.look(auto);
    await t.pass(250);
    t.t.transport.pace = () => 'never';
    await t.pass(7_000);
    await run.done;
    expect([states(), sent()]).toEqual([['failed'], ['2 0', '2 0.3']]);
    t.t.transport.pace = () => 300;
    const next = t.look(auto);
    await t.pass(1_000);
    await next.run.done;
    expect([next.states(), next.sent()]).toEqual([['found'], ['2 0']]);
  });

  it('a sure copy that was found starts at once while its account answered in the last 5 min', async () => {
    const t = await setup({ accounts: [1, 2, 3], having: [2, 3] });
    t.t.transport.pace = () => 300;
    t.look();
    await t.pass(3_000);
    t.t.clock.advance(5 * MINUTE - 3_000);
    const { run, states, sent } = t.look(auto);
    await run.done;
    expect(states()).toEqual(['found', 'found']);
    expect(sent()).toEqual([]);
  });

  it('later, its account has to answer first; a person who asks sees it at once', async () => {
    const t = await setup({ accounts: [1, 2], having: [2] });
    t.t.transport.pace = () => 300;
    t.look();
    await t.pass(3_000);
    t.t.clock.advance(5 * MINUTE);
    t.t.transport.pace = () => 'never';
    const asked = t.look();
    await asked.run.done;
    expect([asked.states(), asked.sent()]).toEqual([['found'], []]);
    const dead = t.look(auto);
    await t.pass(6_000);
    await dead.run.done;
    expect([dead.states(), dead.sent()]).toEqual([['failed'], ['2 0']]);
  });

  it('a film that an index knows says nothing of its account: it has to answer as well', async () => {
    const t = await setup({ accounts: [1, 2], having: [2], indexed: [2] });
    // Its category list was read ten minutes ago, and is still good.
    const hold = await t.t.pool.hold(t.t.id(2), 'lookup', 'load-categories');
    await t.t.client.catalogue(t.t.id(2)).categories('movie');
    hold.release();
    t.t.clock.advance(10 * MINUTE);
    t.t.transport.pace = () => 'never';
    const dead = t.look(auto);
    await t.pass(7_000);
    await dead.run.done;
    expect([dead.states(), dead.sent()]).toEqual([['failed'], ['2 0.05']]);
  });

  it('saved lists that are old are asked for again, once', async () => {
    const t = await setup({ accounts: [1, 2], having: [2] });
    t.t.transport.pace = () => 300;
    t.look();
    await t.pass(3_000);
    t.t.clock.advance(25 * 60 * MINUTE);
    const { run, states, sent } = t.look();
    await t.pass(3_000);
    await run.done;
    expect(states()).toEqual(['found']);
    expect(sent()).toEqual(['2 0', '2 0.3']);
  });

  it('in one failure an account that doesn’t answer has a few turns, whatever is tried, then no more; the list opened by hand asks it again', async () => {
    const accounts = [1, 2, 3, 4, 5, 6, 7, 8];
    const t = await setup({ accounts, having: [6, 7, 8] });
    t.t.transport.pace = (n) => (n <= 5 ? 'never' : 300);
    const failure = {};
    const counts = (): number[] => [2, 3, 4, 5].map((n) => t.t.sent(n).length);
    t.t.clear();
    // Three copies are found and tried in turn: none of them plays.
    for (const failed of [[], [6], [6, 7], [6, 7, 8]]) {
      const exclude = failed.map((n) => t.t.id(n));
      const run = t.t.finder.find(t.origin, { ...auto, failure, exclude });
      await t.pass(15_000);
      await run.done;
    }
    const before = counts();
    for (const count of before) expect(count).toBeLessThanOrEqual(3);
    const exclude = [6, 7, 8].map((n) => t.t.id(n));
    await t.t.finder.find(t.origin, { ...auto, failure, exclude }).done;
    expect(counts()).toEqual(before);
    const list = t.t.finder.find(t.origin, all);
    await t.pass(20_000);
    await list.done;
    for (const [at, count] of counts().entries()) expect(count).toBeGreaterThan(before[at] ?? 0);
  });
});
