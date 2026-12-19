// Time and timers (03 §3.4.7; 04 §6.2, §7.3: "Timers go through the Clock port", so tests use a
// fake clock and never sleep). Contract file (CORE-01): a change needs an ADR (04 §7.3).
import type { Unsubscribe } from './store.ts';

export interface Clock {
  /** Wall-clock time, epoch ms (UTC). It can jump (NTP, the user changing the clock). */
  now(): number;
  /** Milliseconds from an arbitrary start. Never goes back: use it for durations and timeouts. */
  monotonic(): number;
  /**
   * Calls `fn` once, `ms` from now (a fake clock: when the test advances it). Returns the cancel
   * function. Repeating work re-arms it; there is no interval timer.
   */
  after(ms: number, fn: () => void): Unsubscribe;
}
