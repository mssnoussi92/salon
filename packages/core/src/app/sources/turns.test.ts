// The turns accounts are read in (CORE-19d1; ADR-0020 §1.4). How they keep the pool from closing a
// session in use is grouped-live.test.ts's.
import { describe, expect, it } from 'vitest';
import { flush, testClock } from '../../data/catalogue.test-support.ts';
import { fail } from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { LATER, viewOf } from './accounts-view.test-support.ts';
import { POOL_LIMITS, TURN_LIMITS } from './limits.ts';
import { accountOf, nameOf } from './sources.test-support.ts';
import { createAccountTurns, createTurns } from './turns.ts';

/** Two at once, account 1 in use. */
function setup() {
  const turns = createTurns(2, (id) => id === accountOf(1).id);
  const started: string[] = [];
  const ends: (() => void)[] = [];
  /** Account `n` asks; its work goes on until `end(i)`, `i` its place in `started`. */
  const ask = (n: number, signal?: AbortSignal): Promise<void> => {
    const { id } = accountOf(n);
    return turns.run(id, signal, () => {
      started.push(nameOf(id));
      return new Promise((resolve) => ends.push(resolve));
    });
  };
  const end = async (i: number): Promise<void> => {
    ends[i]?.();
    await flush();
  };
  return { turns, started, ask, end };
}

describe('createTurns', () => {
  it('lets as many accounts in as the limit; the others go in the order they asked', async () => {
    const t = setup();
    for (const n of [2, 3, 4, 5]) void t.ask(n);
    await flush();
    expect(t.started).toEqual(['2', '3']);
    await t.end(1);
    expect(t.started).toEqual(['2', '3', '4']);
    await t.end(0);
    expect(t.started).toEqual(['2', '3', '4', '5']);
  });

  it('an account being read is joined at once, and keeps its turn until its last read ends', async () => {
    const t = setup();
    for (const n of [2, 3, 4, 2]) void t.ask(n);
    await flush();
    expect(t.started).toEqual(['2', '3', '2']);
    await t.end(0);
    expect(t.started).toHaveLength(3);
    await t.end(2);
    expect(t.started).toEqual(['2', '3', '2', '4']);
  });

  it('the account in use never waits, but counts', async () => {
    const t = setup();
    for (const n of [2, 3, 4, 1]) void t.ask(n);
    await flush();
    expect(t.started).toEqual(['2', '3', '1']);
    await t.end(0);
    expect(t.started).toHaveLength(3);
    await t.end(1);
    expect(t.started).toEqual(['2', '3', '1', '4']);
  });

  it('an abort takes a waiting account out of the queue: its call ends, its work never runs', async () => {
    const t = setup();
    const away = new AbortController();
    void t.ask(2);
    void t.ask(3);
    const left = t.ask(4, away.signal);
    void t.ask(5);
    await flush();
    away.abort();
    await left;
    // Asked after the abort: not even queued.
    await t.ask(4, away.signal);
    await t.end(0);
    await t.end(1);
    expect(t.started).toEqual(['2', '3', '5']);
  });

  it('a work that fails rejects its call and gives its turn back', async () => {
    const { turns } = setup();
    const failing = (n: number): Promise<void> =>
      turns.run(accountOf(n).id, undefined, () =>
        Promise.reject(fail('UNKNOWN', 'load-categories')),
      );
    for (const n of [2, 3, 4]) await expect(failing(n)).rejects.toThrow();
  });
});

it('createAccountTurns: as many accounts as the pool keeps lookup sessions; the account in use now never waits', async () => {
  const views = (inUse: number) =>
    [1, 2, 3, 4, 5, 6, 7].map((n) => viewOf(accountOf(n), LATER, n === inUse));
  const accounts = writable(views(1));
  const turns = createAccountTurns(accounts, { after: () => () => undefined });
  const started: number[] = [];
  const ask = (n: number): void => {
    void turns.run(accountOf(n).id, undefined, () => {
      started.push(n);
      return new Promise(() => undefined);
    });
  };
  for (const n of [2, 3, 4, 5, 6, 1]) ask(n);
  await flush();
  expect(started).toEqual([2, 3, 4, 5, 1]);
  expect(started).toHaveLength(POOL_LIMITS.maxLookupSessions + 1);
  accounts.set(views(7));
  ask(7);
  await flush();
  expect(started).toEqual([2, 3, 4, 5, 1, 7]);
});

describe('accounts that are late (ADR-0020 §1.6)', () => {
  const { lateMs, openAtMost } = TURN_LIMITS;

  /** Two at once; account `n`'s work goes on until `end(n)`. */
  function timed() {
    const clock = testClock();
    const turns = createTurns(2, () => false, clock);
    const started: number[] = [];
    const ends = new Map<number, () => void>();
    const ask = (n: number, signal?: AbortSignal): Promise<void> =>
      turns.run(accountOf(n).id, signal, () => {
        started.push(n);
        return new Promise((resolve) => ends.set(n, resolve));
      });
    const pass = async (ms: number): Promise<void> => {
      await flush();
      clock.advance(ms);
      await flush();
    };
    const end = async (n: number): Promise<void> => {
      ends.get(n)?.();
      await flush();
    };
    return { started, ask, pass, end };
  }

  it('one that is late gives its turn to the next, and goes on', async () => {
    const t = timed();
    const first = t.ask(1);
    for (const n of [2, 3, 4, 5]) void t.ask(n);
    await t.pass(lateMs - 1);
    expect(t.started).toEqual([1, 2]);
    await t.pass(1);
    expect(t.started).toEqual([1, 2, 3, 4]);
    // Its turn isn't given twice.
    await t.end(1);
    await first;
    expect(t.started).toEqual([1, 2, 3, 4]);
    await t.end(3);
    expect(t.started).toEqual([1, 2, 3, 4, 5]);
  });

  it('the late one goes after the others from then on, until it ends in time', async () => {
    const t = timed();
    void t.ask(1);
    await t.pass(lateMs);
    await t.end(1);
    for (const n of [2, 3, 1, 4]) void t.ask(n);
    await flush();
    await t.end(2);
    expect(t.started).toEqual([1, 2, 3, 4]);
    await t.end(3);
    expect(t.started).toEqual([1, 2, 3, 4, 1]);
    await t.end(1);
    await t.end(4);
    for (const n of [2, 3, 1, 4]) void t.ask(n);
    await flush();
    await t.end(2);
    expect(t.started.slice(5)).toEqual([2, 3, 1]);
  });

  it('never reads more than the bound at once; an abort leaves the queue', async () => {
    const t = timed();
    const away = new AbortController();
    for (let n = 1; n <= openAtMost + 2; n += 1) void t.ask(n, away.signal);
    for (let i = 0; i < openAtMost; i += 1) await t.pass(lateMs);
    expect(t.started).toHaveLength(openAtMost);
    away.abort();
    await t.end(1);
    expect(t.started).toHaveLength(openAtMost);
  });
});
