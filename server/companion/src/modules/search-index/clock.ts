// The Clock port on Node's own time and timers (CMP-03a): for a build's worker and its time limit.
import type { Clock } from '@salon/core/ports';

export const systemClock: Clock = {
  now: Date.now,
  monotonic: () => performance.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => {
      clearTimeout(timer);
    };
  },
};
