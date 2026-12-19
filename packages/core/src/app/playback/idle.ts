// "Still watching?" (DESIGN.md §9; US-47 AC2; UX §4.11.2). While a live context is starting,
// playing or recovering, one timer is due at `lastInput + liveIdleMs`; input since it was armed
// only moves `lastInput`, and the timer re-arms for the rest when it fires early, so key presses
// arm no timers. When it is due the dialog opens with a deadline, and at the deadline `onTimeout`
// stops playback. Input while the dialog is open doesn't close it: only its buttons do.
import type { Clock, StillWatching, Unsubscribe } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import type { IdleWatch } from './internal.ts';

export function createIdleWatch(deps: {
  readonly clock: Clock;
  readonly liveIdleMs: number;
  readonly stillWatchingMs: number;
  /** The deadline passed with no answer: the controller stops with `idle-timeout`. */
  readonly onTimeout: () => void;
}): IdleWatch {
  const { clock, liveIdleMs, stillWatchingMs } = deps;
  const store = writable<StillWatching | null>(null);
  let lastInput = clock.monotonic();
  let live = false;
  let count: Unsubscribe | null = null;
  let deadline: Unsubscribe | null = null;

  function arm(): void {
    count?.();
    count = clock.after(lastInput + liveIdleMs - clock.monotonic(), due);
  }

  function due(): void {
    count = null;
    const now = clock.monotonic();
    if (now < lastInput + liveIdleMs) {
      arm();
      return;
    }
    store.set({ deadline: now + stillWatchingMs });
    deadline = clock.after(stillWatchingMs, () => {
      deadline = null;
      store.set(null);
      deps.onTimeout();
    });
  }

  function close(): void {
    deadline?.();
    deadline = null;
    store.set(null);
  }

  function halt(): void {
    count?.();
    count = null;
    close();
  }

  return {
    stillWatching: store,
    noteInput(at) {
      if (at > lastInput) lastInput = at;
    },
    setLive(next) {
      if (next === live) return;
      live = next;
      if (live) arm();
      else halt();
    },
    confirm() {
      if (store.get() === null) return;
      close();
      lastInput = Math.max(lastInput, clock.monotonic());
      if (live) arm();
    },
    dispose() {
      live = false;
      halt();
    },
  };
}
