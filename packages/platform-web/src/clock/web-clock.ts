// The browser's Clock (core/ports/clock.ts; 03 §3.4.7; 04 §7.3: "Timers go through the Clock
// port"), for the data worker and the main thread alike: `Date.now()`, `performance.now()` and
// `setTimeout`, which all exist in a dedicated worker on Chromium 79 and iOS 16. CORE-04d (L2).
import type { Clock, Unsubscribe } from '@salon/core/ports';

/**
 * The longest delay `setTimeout` keeps (HTML timers store it as a signed 32-bit integer): about
 * 24.8 days. A longer one would run at once, so `after()` waits in steps of at most this long.
 */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export function createWebClock(): Clock {
  return {
    now: () => Date.now(),
    // Never goes back, even when the wall clock jumps (NTP, the user changing the time).
    monotonic: () => performance.now(),
    after(ms: number, fn: () => void): Unsubscribe {
      let handle: ReturnType<typeof setTimeout> | undefined;
      const wait = (left: number): void => {
        const step = Math.min(left, MAX_TIMER_DELAY_MS);
        handle = setTimeout(() => {
          if (left > step) wait(left - step);
          else fn();
        }, step);
      };
      // A negative or NaN delay runs as soon as possible, as setTimeout's own would; Infinity never.
      wait(ms > 0 ? ms : 0);
      return () => {
        clearTimeout(handle);
      };
    },
  };
}
