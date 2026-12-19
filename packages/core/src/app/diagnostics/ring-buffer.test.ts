import { describe, expect, it } from 'vitest';
import { createRingBuffer } from './ring-buffer.ts';

describe('createRingBuffer', () => {
  it('keeps values in push order until full, then drops the oldest', () => {
    const ring = createRingBuffer<number>(3);
    expect(ring.toArray()).toEqual([]);
    ring.push(1);
    ring.push(2);
    expect(ring.toArray()).toEqual([1, 2]);
    for (const n of [3, 4, 5, 6, 7]) ring.push(n);
    expect(ring.toArray()).toEqual([5, 6, 7]);
    expect(ring.size).toBe(3);
    expect(ring.capacity).toBe(3);
  });

  it('gives a copy, updates in place and clears', () => {
    const ring = createRingBuffer<number>(2);
    for (const n of [1, 2, 3]) ring.push(n);
    ring.toArray().push(99);
    expect(ring.toArray()).toEqual([2, 3]);
    ring.update((n) => n * 10);
    expect(ring.toArray()).toEqual([20, 30]);
    ring.push(4);
    expect(ring.toArray()).toEqual([30, 4]);
    ring.clear();
    expect(ring.size).toBe(0);
    ring.push(5);
    expect(ring.toArray()).toEqual([5]);
  });

  it('refuses a capacity that is not a positive integer', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => createRingBuffer(bad)).toThrow(RangeError);
    }
  });
});
