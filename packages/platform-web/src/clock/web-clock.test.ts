// The web Clock in a real Chromium (CORE-04d): real timers once, then Vitest's fake timers for
// the delays no test can wait for.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TIMER_DELAY_MS, createWebClock } from './web-clock.ts';

const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

describe('createWebClock', () => {
  it('runs a real timer once after its delay', async () => {
    const clock = createWebClock();
    const start = clock.monotonic();
    const ranAt = await new Promise<number>((resolve) => {
      clock.after(30, () => {
        resolve(clock.monotonic());
      });
    });
    expect(ranAt - start).toBeGreaterThanOrEqual(29);
  });

  it('gives the wall clock and a monotonic time', () => {
    vi.useFakeTimers({ now: 1_796_688_000_000, toFake: ['Date', 'performance'] });
    const clock = createWebClock();
    expect(clock.now()).toBe(1_796_688_000_000);
    const start = clock.monotonic();
    vi.advanceTimersByTime(250);
    expect(clock.monotonic() - start).toBe(250);
    vi.setSystemTime(1_000);
    expect(clock.now()).toBe(1_000);
    expect(clock.monotonic() - start).toBe(250);
  });

  it('cancels: the function never runs, and cancelling twice is harmless', () => {
    vi.useFakeTimers();
    const clock = createWebClock();
    const ran = vi.fn();
    const cancelled = vi.fn();
    clock.after(100, ran);
    const cancel = clock.after(100, cancelled);
    cancel();
    cancel();
    vi.advanceTimersByTime(99);
    expect(ran).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('waits out a delay longer than setTimeout keeps, in steps, and can cancel it between them', () => {
    vi.useFakeTimers();
    const clock = createWebClock();
    const ran = vi.fn();
    const cancelled = vi.fn();
    clock.after(30 * DAY, ran);
    const cancel = clock.after(30 * DAY, cancelled);
    vi.advanceTimersByTime(MAX_TIMER_DELAY_MS + 1);
    cancel();
    vi.advanceTimersByTime(30 * DAY - MAX_TIMER_DELAY_MS - 2);
    expect(ran).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ran).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60 * DAY);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('runs a negative or NaN delay at once, and Infinity never', () => {
    vi.useFakeTimers();
    const clock = createWebClock();
    const soon = vi.fn();
    const never = vi.fn();
    clock.after(-5, soon);
    clock.after(Number.NaN, soon);
    clock.after(Number.POSITIVE_INFINITY, never);
    vi.advanceTimersByTime(0);
    expect(soon).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(3 * MAX_TIMER_DELAY_MS);
    expect(never).not.toHaveBeenCalled();
  });
});
