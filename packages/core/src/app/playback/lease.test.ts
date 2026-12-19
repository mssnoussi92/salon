// The connection lease (frozen `StreamLease`, ports/playback.ts; ADR-0005 §1; AGENTS.md rule 4):
// DESIGN.md §5.1, rules L1–L6, with hand-made detach functions (deferred promises) and
// AbortControllers.
import { describe, expect, it } from 'vitest';
import type { LeaseGrant, LeaseHolder } from '../../ports/index.ts';
import { createStreamLease } from './lease.ts';
import { flush } from './testing/fake-clock.ts';
import { createFakeLogger } from './testing/fake-platform.ts';
import { channel, film, keyOf } from './testing/fixtures.ts';
import { LeaseAborted } from './types.ts';

const A: LeaseHolder = { itemKey: keyOf(channel(1)), via: 'direct', engine: 'hlsjs' };
const B: LeaseHolder = { itemKey: keyOf(channel(2)), via: 'direct', engine: 'hlsjs' };
const C: LeaseHolder = { itemKey: keyOf(film()), via: 'direct', engine: 'html5' };
const EXTERNAL: LeaseHolder = { itemKey: keyOf(film()), via: 'external' };

/** A detach that waits until the spec lets it finish, and counts its runs. */
function deferredDetach() {
  let finish = (): void => undefined;
  let fail = (): void => undefined;
  const d = {
    runs: 0,
    finish: () => {
      finish();
    },
    fail: () => {
      fail();
    },
    fn: (): Promise<void> => {
      d.runs += 1;
      return new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = () => {
          reject(new Error('detach of http://provider.example:8080/live/USER/PASS/1.m3u8'));
        };
      });
    },
  };
  return d;
}

const instant = (): Promise<void> => Promise.resolve();
const signal = (): AbortSignal => new AbortController().signal;

async function outcome(p: Promise<LeaseGrant>): Promise<string> {
  try {
    const grant = await p;
    return `granted ${grant.holder.itemKey === A.itemKey ? 'A' : 'other'}`;
  } catch (caught) {
    return caught instanceof LeaseAborted ? 'aborted' : 'other';
  }
}

function setup() {
  const logger = createFakeLogger();
  const lease = createStreamLease({ log: logger.log });
  const holders: (LeaseHolder | null)[] = [];
  lease.holder.subscribe((h) => holders.push(h));
  return { logger, lease, holders };
}

describe('createStreamLease (DESIGN.md §5.1)', () => {
  it('starts with no holder', () => {
    expect(setup().lease.holder.get()).toBeNull();
  });

  it('grants at once when free, and holder shows the new holder (L1)', async () => {
    const { lease, holders } = setup();
    const grant = await lease.acquire(A, instant, signal());
    expect(grant.holder).toBe(A);
    expect(lease.holder.get()).toBe(A);
    expect(holders).toEqual([A]);
  });

  it('runs the current holder’s detach first and grants only after it resolved (L2)', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    await lease.acquire(A, a.fn, signal());
    let granted = false;
    const next = lease.acquire(B, instant, signal()).then((g) => {
      granted = true;
      return g;
    });
    await flush();
    expect(a.runs).toBe(1);
    expect(granted).toBe(false);
    expect(lease.holder.get()).toBe(A);
    a.finish();
    expect((await next).holder).toBe(B);
    expect(lease.holder.get()).toBe(B);
  });

  it('serves acquire calls one at a time, in call order', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    const b = deferredDetach();
    await lease.acquire(A, a.fn, signal());
    const order: string[] = [];
    const toB = lease.acquire(B, b.fn, signal()).then(() => order.push('B'));
    const toC = lease.acquire(C, instant, signal()).then(() => order.push('C'));
    await flush();
    expect(b.runs).toBe(0);
    a.finish();
    await toB;
    await flush();
    expect(order).toEqual(['B']);
    expect(b.runs).toBe(1);
    b.finish();
    await toC;
    expect(order).toEqual(['B', 'C']);
    expect(lease.holder.get()).toBe(C);
  });

  it('runs a holder’s detach once whether it is released, replaced, or both at once (L4)', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    const grant = await lease.acquire(A, a.fn, signal());
    const first = grant.release('back');
    const second = grant.release('hidden');
    const replaced = lease.acquire(B, instant, signal());
    await flush();
    expect(a.runs).toBe(1);
    a.finish();
    await Promise.all([first, second, replaced]);
    expect(a.runs).toBe(1);
    expect(lease.holder.get()).toBe(B);
  });

  it('release() resolves after the detach, frees the lease, and holder becomes null', async () => {
    const { lease, holders } = setup();
    const a = deferredDetach();
    const grant = await lease.acquire(A, a.fn, signal());
    let done = false;
    const released = grant.release('back').then(() => {
      done = true;
    });
    await flush();
    expect(done).toBe(false);
    expect(lease.holder.get()).toBe(A);
    a.finish();
    await released;
    expect(lease.holder.get()).toBeNull();
    expect(holders).toEqual([A, null]);
  });

  it('release() of a grant already replaced waits for the same run and keeps the new holder', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    const old = await lease.acquire(A, a.fn, signal());
    const next = lease.acquire(B, instant, signal());
    await flush();
    const late = old.release('zap');
    a.finish();
    await Promise.all([next, late]);
    await old.release('back');
    expect(a.runs).toBe(1);
    expect(lease.holder.get()).toBe(B);
  });

  it('an acquire aborted before its turn rejects with LeaseAborted and leaves the holder (L3)', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    await lease.acquire(A, a.fn, signal());
    const b = deferredDetach();
    const toB = lease.acquire(B, b.fn, signal());
    const ac = new AbortController();
    const toC = outcome(lease.acquire(C, instant, ac.signal));
    await flush();
    ac.abort();
    expect(await toC).toBe('aborted');
    a.finish();
    await toB;
    await flush();
    expect(b.runs).toBe(0);
    expect(lease.holder.get()).toBe(B);
  });

  it('an acquire aborted during the detach lets it finish, leaves the lease free, rejects (L3)', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    await lease.acquire(A, a.fn, signal());
    const ac = new AbortController();
    const toB = outcome(lease.acquire(B, instant, ac.signal));
    await flush();
    expect(a.runs).toBe(1);
    ac.abort();
    expect(await toB).toBe('aborted');
    expect(lease.holder.get()).toBe(A);
    a.finish();
    await flush();
    expect(lease.holder.get()).toBeNull();
    expect((await lease.acquire(C, instant, signal())).holder).toBe(C);
  });

  it('an acquire whose signal is already aborted rejects at once and detaches nothing', async () => {
    const { lease } = setup();
    const a = deferredDetach();
    await lease.acquire(A, a.fn, signal());
    const ac = new AbortController();
    ac.abort();
    expect(await outcome(lease.acquire(B, instant, ac.signal))).toBe('aborted');
    await flush();
    expect(a.runs).toBe(0);
    expect(lease.holder.get()).toBe(A);
  });

  it('aborting a signal after its grant changes nothing', async () => {
    const { lease } = setup();
    const ac = new AbortController();
    const grant = await lease.acquire(A, instant, ac.signal);
    ac.abort();
    await flush();
    expect(lease.holder.get()).toBe(A);
    await grant.release('back');
    expect(lease.holder.get()).toBeNull();
  });

  it('a detach that rejects is logged as an error without its message, and frees the lease (L5)', async () => {
    const { lease, logger } = setup();
    const a = deferredDetach();
    const grant = await lease.acquire(A, a.fn, signal());
    const released = grant.release('error');
    await flush();
    a.fail();
    await expect(released).resolves.toBeUndefined();
    expect(lease.holder.get()).toBeNull();
    expect(logger.entries.filter((e) => e.level === 'error')).toEqual([
      {
        level: 'error',
        message: 'lease: detach failed',
        fields: { via: 'direct', engine: 'hlsjs', reason: 'error' },
      },
    ]);
    const thrower = await lease.acquire(
      B,
      () => {
        throw new Error('sync');
      },
      signal(),
    );
    await expect(thrower.release('back')).resolves.toBeUndefined();
    expect(lease.holder.get()).toBeNull();
  });

  it('an external holder (a no-op detach) is replaced at once (L6)', async () => {
    const { lease } = setup();
    await lease.acquire(EXTERNAL, instant, signal());
    expect(lease.holder.get()).toBe(EXTERNAL);
    expect((await lease.acquire(A, instant, signal())).holder).toBe(A);
  });

  it('a holder listener that throws locks nothing and rejects no release', async () => {
    const { lease, logger } = setup();
    lease.holder.subscribe(() => {
      throw new Error('view bug');
    });
    const grant = await lease.acquire(A, instant, signal());
    await flush();
    await expect(grant.release('back')).resolves.toBeUndefined();
    expect((await lease.acquire(B, instant, signal())).holder).toBe(B);
    expect(logger.entries.some((e) => e.message === 'lease: a holder listener failed')).toBe(true);
  });

  it('logs the route kind and the reason only, never a URL or an ItemKey', async () => {
    const { lease, logger } = setup();
    const a = deferredDetach();
    const grant = await lease.acquire(A, a.fn, signal());
    const released = grant.release('back');
    a.fail();
    await released;
    await (await lease.acquire(EXTERNAL, instant, signal())).release('zap');
    expect(logger.entries.length).toBeGreaterThan(0);
    for (const entry of logger.entries) {
      expect(Object.keys(entry.fields ?? {}).sort()).toEqual(
        entry.message === 'lease: granted' ? ['engine', 'via'] : ['engine', 'reason', 'via'],
      );
    }
    for (const leak of ['provider.example', 'USER', 'PASS', '|live|']) {
      expect(logger.text()).not.toContain(leak);
    }
  });
});
