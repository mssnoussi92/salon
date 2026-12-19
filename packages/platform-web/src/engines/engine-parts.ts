// What the web engines share (PLY-01c `html5`, PLY-01d `hlsjs`): their typed listeners, the
// first-frame test, a load waiting for its first frame, and the wait for a `<video>` to confirm it
// let its source go. Both render into the one reused element (D8; AGENTS.md rule 4).
import type { EngineError, EngineEvents, Unsubscribe, Clock } from '@salon/core/ports';

/** `HTMLMediaElement.readyState`: the frame at the current position is there. */
const HAVE_CURRENT_DATA = 2;

/**
 * The longest a release waits for `emptied`, which the HTML load algorithm always queues when the
 * element had a resource: only a broken element reaches it, and the lease must not wait forever.
 */
export const TEARDOWN_WAIT_MS = 1_000;

type Listener<E extends keyof EngineEvents> = (payload: EngineEvents[E]) => void;
type ListenerSets = { [E in keyof EngineEvents]: Set<Listener<E>> };

/** An engine's listeners, per event (03 §3.4.5). */
export class EngineListeners {
  private readonly sets: ListenerSets = {
    pause: new Set(),
    playing: new Set(),
    stall: new Set(),
    error: new Set(),
    ended: new Set(),
    tracks: new Set(),
    timeupdate: new Set(),
  };

  on<E extends keyof EngineEvents>(event: E, listener: Listener<E>): Unsubscribe {
    const set: Set<Listener<E>> = this.sets[event];
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  emit<E extends keyof EngineEvents>(event: E, payload: EngineEvents[E]): void {
    const set: Set<Listener<E>> = this.sets[event];
    for (const listener of [...set]) listener(payload);
  }
}

/** A `load()` waiting for its first frame. */
export interface PendingLoad {
  readonly resolve: () => void;
  readonly reject: (error: EngineError) => void;
  /** The element's `play()` resolved. */
  played: boolean;
}

/** Frames move: the element plays, no seek is under way, and the current frame is there. */
export function showsFrame(video: HTMLMediaElement): boolean {
  return !video.paused && !video.seeking && video.readyState >= HAVE_CURRENT_DATA;
}

/**
 * Resolves once the element let its source go: the task after its next `emptied` event, or after
 * TEARDOWN_WAIT_MS on the clock at the latest; never rejects. Ask for it before the call that
 * empties the element (`load()` after the source went), so the event can't be missed.
 *
 * Why the task after: Chromium fires `emptied` while its load algorithm still runs (the element
 * reads NETWORK_NO_SOURCE) and ends it on a later task (NETWORK_EMPTY). That one turn also lets
 * the requests the engine just aborted close before the next stream's first request goes out
 * (PLY-01d: hls.js aborts its requests and empties the element in the same task).
 */
export function whenEmptied(video: HTMLMediaElement, clock: Clock): Promise<void> {
  return new Promise<void>((resolve) => {
    const finish = (): void => {
      resolve();
    };
    const timers = { cancel: (): void => undefined };
    const onEmptied = (): void => {
      video.removeEventListener('emptied', onEmptied);
      timers.cancel();
      timers.cancel = clock.after(0, finish);
    };
    video.addEventListener('emptied', onEmptied);
    timers.cancel = clock.after(TEARDOWN_WAIT_MS, () => {
      video.removeEventListener('emptied', onEmptied);
      finish();
    });
  });
}
