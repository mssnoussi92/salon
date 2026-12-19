import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { StreamLedger } from './streams.ts';

/** Enough of a ServerResponse for the ledger: `close` once, `destroy()` closes it. */
class FakeResponse extends EventEmitter {
  destroyed = false;
  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('close');
    }
    return this;
  }
}
const response = (): FakeResponse & ServerResponse =>
  new FakeResponse() as FakeResponse & ServerResponse;

function ledgerWithClock() {
  const clock = { now: 1_000 };
  return { clock, ledger: new StreamLedger(() => clock.now) };
}

describe('StreamLedger', () => {
  it('gives a fresh token to every stream, even after reset()', () => {
    const { ledger } = ledgerWithClock();
    const a = ledger.start('movie', '1', 'mp4');
    const b = ledger.start('movie', '1', 'mp4');
    ledger.reset();
    const c = ledger.start('movie', '1', 'mp4');
    expect(new Set([a.token, b.token, c.token]).size).toBe(3);
    expect(a.token).toMatch(/^tok[0-9a-z]{6}$/);
    expect(ledger.counters(0).streamStarts).toBe(1);
  });

  it('counts a stream as active while an answer is open, then for holdMs', () => {
    const { clock, ledger } = ledgerWithClock();
    const a = ledger.start('live', '1', 'ts');
    expect(ledger.isActive(a, 0)).toBe(false);
    const res = response();
    ledger.connect(a, res, 0);
    expect(ledger.isActive(a, 0)).toBe(true);
    expect(ledger.activeCount(0)).toBe(1);
    expect(ledger.activeCount(0, a)).toBe(0);
    res.destroy();
    expect(ledger.isActive(a, 0)).toBe(false);
    expect(ledger.isActive(a, 30_000)).toBe(true);
    clock.now += 29_999;
    expect(ledger.activeCount(30_000)).toBe(1);
    clock.now += 1;
    expect(ledger.activeCount(30_000)).toBe(0);
  });

  it('counts requests, open answers and overlaps', () => {
    const { ledger } = ledgerWithClock();
    const a = ledger.start('movie', '1', 'mp4');
    const b = ledger.start('movie', '2', 'mp4');
    const first = response();
    const second = response();
    ledger.connect(a, first, 0);
    ledger.connect(a, second, 0);
    expect(ledger.counters(0)).toMatchObject({
      playRequests: 2,
      openConnections: 2,
      maxOpenConnections: 2,
      activeStreams: 1,
      maxActiveStreams: 1,
    });
    ledger.connect(b, response(), 0);
    ledger.sent(a, 100);
    ledger.ranged();
    ledger.refused();
    ledger.badToken();
    first.destroy();
    second.destroy();
    expect(ledger.counters(0)).toMatchObject({
      streamStarts: 2,
      playRequests: 3,
      openConnections: 1,
      maxOpenConnections: 3,
      activeStreams: 1,
      maxActiveStreams: 2,
      rangeRequests: 1,
      streamRefusals: 1,
      badTokens: 1,
      mediaBytes: 100,
    });
    expect(ledger.records(0)).toEqual([
      {
        token: a.token,
        kind: 'movie',
        id: '1',
        ext: 'mp4',
        requests: 2,
        open: 0,
        maxOpen: 2,
        bytes: 100,
        active: false,
      },
      {
        token: b.token,
        kind: 'movie',
        id: '2',
        ext: 'mp4',
        requests: 1,
        open: 1,
        maxOpen: 1,
        bytes: 0,
        active: true,
      },
    ]);
  });

  it('forgets a token unused for the TTL, never while an answer is open', () => {
    const { clock, ledger } = ledgerWithClock();
    const a = ledger.start('live', '1', 'm3u8');
    expect(ledger.find(a.token, 5_000)).toBe(a);
    clock.now += 5_000;
    expect(ledger.find(a.token, 5_000)).toBeUndefined();
    expect(ledger.find(a.token, 0)).toBe(a);
    const res = response();
    ledger.connect(a, res, 0);
    clock.now += 60_000;
    expect(ledger.find(a.token, 5_000)).toBe(a);
    res.destroy();
    clock.now += 4_999;
    expect(ledger.find(a.token, 5_000)).toBe(a);
    expect(ledger.find('tok999999', 0)).toBeUndefined();
  });

  it('cuts open answers on reset() and ignores their late close', () => {
    const { ledger } = ledgerWithClock();
    const a = ledger.start('live', '1', 'ts');
    const res = response();
    ledger.connect(a, res, 0);
    ledger.reset();
    expect(res.destroyed).toBe(true);
    expect(ledger.counters(0)).toMatchObject({ openConnections: 0, playRequests: 0 });
    expect(ledger.records(0)).toEqual([]);
  });
});
