// A clock the stage's tests advance by hand (04 §6.2: tests never sleep). Imported by tests only.
import type { Clock } from '@salon/core/ports';

export interface ManualClock extends Clock {
  advance(ms: number): void;
  /** Timers not run yet. */
  pending(): number;
}

export function manualClock(start = 0): ManualClock {
  let now = start;
  let timers: { readonly at: number; readonly fn: () => void }[] = [];
  return {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
    pending: () => timers.length,
  };
}
