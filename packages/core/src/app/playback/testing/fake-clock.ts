// A manual Clock for the controller's specs (04 §6.2: "an injected Clock port so tests never
// sleep"). Test code only: nothing outside *.test.ts and ./testing imports it.
import type { Clock } from '../../../ports/index.ts';

interface Timer {
  readonly at: number;
  readonly seq: number;
  readonly fn: () => void;
}

export interface FakeClock {
  readonly clock: Clock;
  /** Monotonic time now, in ms. `now()` is `epoch + this`. */
  readonly time: () => number;
  /** Timers not yet run. */
  pending(): number;
  /**
   * Moves time forward by `ms`, running each due timer at its own time, in time order (ties in
   * the order they were set). A timer set by a timer runs too if it falls due in the window.
   */
  advance(ms: number): void;
  /** As `advance`, letting promises settle after each timer and at the end. */
  run(ms: number): Promise<void>;
}

/**
 * Lets every promise continuation queued so far run, and those they queue, `rounds` times over.
 * The core has no `setTimeout` (no DOM, no Node types), so it drains microtasks only.
 */
export async function flush(rounds = 25): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

export function createFakeClock(epoch = Date.UTC(2026, 0, 1)): FakeClock {
  let mono = 0;
  let seq = 0;
  let timers: readonly Timer[] = [];
  const next = (until: number): Timer | undefined =>
    timers
      .filter((t) => t.at <= until)
      .reduce<Timer | undefined>(
        (best, t) =>
          best === undefined || t.at < best.at || (t.at === best.at && t.seq < best.seq) ? t : best,
        undefined,
      );
  const take = (timer: Timer): void => {
    timers = timers.filter((t) => t !== timer);
    mono = Math.max(mono, timer.at);
  };
  const clock: Clock = {
    now: () => epoch + mono,
    monotonic: () => mono,
    after(ms, fn) {
      seq += 1;
      const timer: Timer = { at: mono + Math.max(0, ms), seq, fn };
      timers = [...timers, timer];
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
  };
  return {
    clock,
    time: () => mono,
    pending: () => timers.length,
    advance(ms) {
      const until = mono + ms;
      for (let t = next(until); t !== undefined; t = next(until)) {
        take(t);
        t.fn();
      }
      mono = until;
    },
    async run(ms) {
      const until = mono + ms;
      await flush();
      for (let t = next(until); t !== undefined; t = next(until)) {
        take(t);
        t.fn();
        await flush();
      }
      mono = until;
      await flush();
    },
  };
}
