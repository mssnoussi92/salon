import { describe, expect, expectTypeOf, it, vi } from 'vitest';
// The store helpers (CORE-01). They live in ports so packages/focus can use them.
import { derived, writable, type ReadableStore } from './index.ts';

describe('writable', () => {
  it('gets, sets and updates; subscribe does not call at once', () => {
    const store = writable(1);
    const seen: number[] = [];
    const stop = store.subscribe((v) => seen.push(v));
    expect(seen).toEqual([]);
    store.set(2);
    store.update((v) => v * 10);
    expect(store.get()).toBe(20);
    expect(seen).toEqual([2, 20]);
    stop();
    store.set(3);
    expect(seen).toEqual([2, 20]);
  });

  it('notifies only on change, by Object.is or the given equality', () => {
    const listener = vi.fn();
    const store = writable(Number.NaN);
    store.subscribe(listener);
    store.set(Number.NaN);
    expect(listener).not.toHaveBeenCalled();

    const byId = writable({ id: 1, at: 0 }, (a, b) => a.id === b.id);
    byId.subscribe(listener);
    byId.set({ id: 1, at: 5 });
    expect(listener).not.toHaveBeenCalled();
    byId.set({ id: 2, at: 6 });
    expect(listener).toHaveBeenCalledWith({ id: 2, at: 6 });
  });

  it('a listener removed during a notification is not called later in it', () => {
    const store = writable(0);
    const seen: string[] = [];
    let stopSecond: () => void = () => undefined;
    store.subscribe((v) => {
      seen.push(`first ${String(v)}`);
      stopSecond();
    });
    stopSecond = store.subscribe((v) => seen.push(`second ${String(v)}`));
    store.set(1);
    store.set(2);
    expect(seen).toEqual(['first 1', 'first 2']);
  });

  it('a listener added during a notification starts with the next one; unsubscribing twice is harmless', () => {
    const store = writable('a');
    const late = vi.fn();
    const stop = store.subscribe(() => {
      store.subscribe(late);
    });
    store.set('b');
    expect(late).not.toHaveBeenCalled();
    stop();
    stop();
    store.set('c');
    expect(late).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledWith('c');
  });

  it('a set from inside a listener never lets a later listener receive the older value last', () => {
    const store = writable(0);
    const first: number[] = [];
    const second: number[] = [];
    const third: number[] = [];
    store.subscribe((v) => first.push(v));
    store.subscribe((v) => {
      second.push(v);
      if (v === 1) store.set(2);
    });
    store.subscribe((v) => third.push(v));
    store.set(1);
    expect(store.get()).toBe(2);
    // Before the nested set: saw 1, then 2. After it: only the newer value.
    expect(first).toEqual([1, 2]);
    expect(second).toEqual([1, 2]);
    expect(third).toEqual([2]);
  });

  it('nested sets and updates settle on the newest value for every listener', () => {
    const store = writable(0);
    const last = [vi.fn(), vi.fn()];
    store.subscribe((v) => {
      if (v < 3) store.update((n) => n + 1);
    });
    for (const listener of last) store.subscribe(listener);
    store.set(1);
    expect(store.get()).toBe(3);
    for (const listener of last) {
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith(3);
    }
  });

  it('a set to an equal value inside a listener lets the notification go on', () => {
    const store = writable(0);
    const later = vi.fn();
    store.subscribe((v) => store.set(v));
    store.subscribe(later);
    store.set(5);
    expect(later).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledWith(5);
  });

  it('the same listener subscribed twice is called twice and stopped separately', () => {
    const store = writable(0);
    const listener = vi.fn();
    const first = store.subscribe(listener);
    store.subscribe(listener);
    first();
    store.set(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('derived', () => {
  it('combines stores in order, with typed values', () => {
    const a = writable(2);
    const b = writable('x');
    const both = derived([a, b], ([n, s]) => s.repeat(n));
    expectTypeOf(both).toEqualTypeOf<ReadableStore<string>>();
    expect(both.get()).toBe('xx');
    a.set(3);
    expect(both.get()).toBe('xxx');
  });

  it('follows its sources only while it has listeners', () => {
    const source = writable(1);
    const compute = vi.fn((values: readonly [number]) => values[0] * 2);
    const doubled = derived([source], compute);
    compute.mockClear();

    const seen: number[] = [];
    const stop = doubled.subscribe((v) => seen.push(v));
    source.set(2);
    source.set(3);
    expect(seen).toEqual([4, 6]);
    expect(doubled.get()).toBe(6);
    const callsWhileSubscribed = compute.mock.calls.length;

    stop();
    stop();
    source.set(4);
    expect(compute.mock.calls.length).toBe(callsWhileSubscribed);
    expect(seen).toEqual([4, 6]);
    expect(doubled.get()).toBe(8);
  });

  it('a listener that sets a source leaves every listener on the newest result', () => {
    const source = writable(1);
    const doubled = derived([source], ([n]) => n * 2);
    const seen: number[] = [];
    doubled.subscribe((v) => {
      if (v === 2) source.set(5);
    });
    doubled.subscribe((v) => seen.push(v));
    source.set(1.5);
    source.set(1);
    expect(doubled.get()).toBe(10);
    expect(seen).toEqual([3, 10]);
  });

  it('get() is current in a source listener that runs before its own', () => {
    const state = writable(1);
    const compute = vi.fn(([s]: readonly [number]) => s * 2);
    const doubled = derived([state], compute);
    const read: number[] = [];
    state.subscribe(() => read.push(doubled.get()));
    const seen: number[] = [];
    doubled.subscribe((v) => seen.push(v));
    state.set(5);
    expect(read).toEqual([10]);
    expect(seen).toEqual([10]);
    expect(doubled.get()).toBe(10);
    // Once when created, once for the change: its own listener reuses what get() computed.
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('a diamond of derived stores never mixes old and new values', () => {
    const source = writable(1);
    const plusOne = derived([source], ([n]) => n + 1);
    const timesTen = derived([source], ([n]) => n * 10);
    const pair = derived([plusOne, timesTen], ([a, b]) => `${String(a)}/${String(b)}`);
    const seen: string[] = [];
    pair.subscribe((v) => seen.push(v));
    source.set(2);
    expect(seen).toEqual(['3/20']);
    expect(pair.get()).toBe('3/20');
  });

  it('returns the same value while the sources are unchanged, and keeps an equal result', () => {
    const source = writable(1);
    const compute = vi.fn(([n]: readonly [number]) => ({ odd: n % 2 === 1 }));
    const parity = derived([source], compute, (a, b) => a.odd === b.odd);
    const first = parity.get();
    expect(parity.get()).toBe(first);
    source.set(3);
    expect(parity.get()).toBe(first);
    source.set(4);
    expect(parity.get()).toEqual({ odd: false });
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('picks up changes made while nobody listened, and skips equal results', () => {
    const source = writable(1);
    const parity = derived([source], ([n]) => n % 2);
    source.set(2);
    const listener = vi.fn();
    const stopFirst = parity.subscribe(listener);
    const stopSecond = parity.subscribe(listener);
    expect(parity.get()).toBe(0);
    source.set(4);
    expect(listener).not.toHaveBeenCalled();
    source.set(5);
    expect(listener).toHaveBeenCalledTimes(2);
    stopFirst();
    source.set(6);
    expect(listener).toHaveBeenCalledTimes(3);
    stopSecond();
  });
});
