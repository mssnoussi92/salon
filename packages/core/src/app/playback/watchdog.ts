// The GA-4 fallback (DESIGN.md §9.1; 03 §1.4 GA-4; US-47 AC1; PLY-01e). A device that doesn't
// report `hidden` when it leaves the app (a TV switching input or going Home) may still stop the
// picture. While the controller says a stream should move, one timer is due at the last sign of
// life (a `timeupdate` or an input) plus `ms`; a sign only moves that mark, and the timer re-arms
// for the rest when it fires early (as idle.ts does), so a stream sending 4 `timeupdate`s a second
// arms one timer every 30 s. When it is due with no sign since, `onTimeout` releases the stream.
import type { Clock, Unsubscribe } from '../../ports/index.ts';
import type { Watchdog } from './internal.ts';

export function createWatchdog(deps: {
  readonly clock: Clock;
  /** `timings.watchdogMs`. 0 (or anything not a positive finite number) turns the watchdog off. */
  readonly ms: number;
  /** No sign of life for `ms`: the controller stops with `hidden`. Gets how long it was quiet. */
  readonly onTimeout: (quietMs: number) => void;
}): Watchdog {
  const { clock, ms } = deps;
  const enabled = Number.isFinite(ms) && ms > 0;
  let last = clock.monotonic();
  let active = false;
  let timer: Unsubscribe | null = null;

  function arm(): void {
    timer?.();
    timer = clock.after(last + ms - clock.monotonic(), due);
  }

  function due(): void {
    timer = null;
    const now = clock.monotonic();
    if (now < last + ms) {
      arm();
      return;
    }
    active = false;
    deps.onTimeout(now - last);
  }

  function halt(): void {
    timer?.();
    timer = null;
  }

  return {
    note(at) {
      if (at > last) last = at;
    },
    setActive(next) {
      if (!enabled || next === active) return;
      active = next;
      if (!active) {
        halt();
        return;
      }
      // A fresh count: the stream starts or resumes moving now.
      last = Math.max(last, clock.monotonic());
      arm();
    },
    dispose() {
      active = false;
      halt();
    },
  };
}
