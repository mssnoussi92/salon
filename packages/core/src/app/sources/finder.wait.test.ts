// Who the finder asks, when, and for how long (CORE-21b; ADR-0020 §2.4, §2.5). Account 1's film fails;
// what a household of 22 accounts waits is measured in ../playback/other-sources.wait.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import type { AccountSearch, FindOpts, FindOrigin } from './types.ts';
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

  it('two silent accounts, nobody else on their server answered: its other accounts aren’t asked', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5], having: [], serverOf: TOGETHER });
    t.t.transport.pace = () => 'never';
    const { run, states, sent } = t.look();
    await t.pass(12_000);
    await run.done;
    expect(states()).toEqual(['failed', 'failed', 'failed', 'failed']);
    // Nobody waits for the last one: it has its 6 s at once.
    expect(sent()).toEqual(['2 0', '3 1.5', '4 3', '5 4.5']);
  });

  it('a server one of whose accounts answered isn’t down: each silent one has its 6 s', async () => {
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
    for (const [playing, count] of [
      [false, 3],
      [true, 2],
    ] as const) {
      const t = await setup({ accounts, having: [], serverOf });
      t.t.transport.pace = () => 300;
      const { run, sent } = t.look({ ...all, playing });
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
});
