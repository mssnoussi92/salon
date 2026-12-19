// Page and app lifecycle (03 §3.4.7, §4.5 "Releasing the connection"; PLY-27, US-47 AC1; GA-4).
// Contract file (CORE-01): a change needs an ADR.
import type { ReadableStore, Unsubscribe } from './store.ts';

/**
 * `hidden` and `frozen` lead to: save the position, then `stop('hidden')` within 2 s. Whether the
 * TVs fire them when switching input or going Home is GA-4 (else a watchdog releases after 30 s).
 */
export const LIFECYCLE_EVENTS = ['hidden', 'visible', 'frozen', 'resumed'] as const;
export type LifecycleEvent = (typeof LIFECYCLE_EVENTS)[number];

export interface Lifecycle {
  on(event: LifecycleEvent, listener: () => void): Unsubscribe;
  /**
   * The browser's `navigator.onLine` and its `online`/`offline` events, for the core, which can't
   * read them: `connectivity` (03 §3.5), `DEVICE_OFFLINE` waiting for `online` (§6.1) and the
   * classifier's first question (§6.3).
   */
  readonly online: ReadableStore<boolean>;
}
