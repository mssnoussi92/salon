// The web Lifecycle adapter (03 §3.4.7 `Lifecycle`; PLY-01e; US-47 AC1; GA-4), for the
// PlaybackController and the other core listeners:
// - `hidden` on `visibilitychange` to hidden (another app, the screen locked, the tab hidden, a TV
//   switching input if it says so) and on `pagehide` (the page left or put in the back/forward
//   cache, where iOS may skip `visibilitychange`): once per hiding, whichever comes first.
// - `visible` on `visibilitychange` to visible, and on `pageshow` from the back/forward cache: once,
//   and only after a `hidden`. Nothing restarts playback on it (US-47 AC3).
// - `frozen` and `resumed` on the Page Lifecycle `freeze` and `resume` (Chromium 68+, not Safari).
// - `online` from `navigator.onLine` and the `online`/`offline` events.
// Listeners run synchronously inside the browser's event, so the controller's `stop('hidden')`
// reaches `engine.release()` before the handler returns (DESIGN.md §5.2 G6): the stream is closed
// even if the browser freezes the page right after. One listener that throws doesn't stop the
// next. Each hiding is logged with the event that carried it: the owner's device test is GA-4's
// only evidence (OD-08). Where no event comes at all, the controller's watchdog is the fallback
// (DESIGN.md §9.1).
import {
  writable,
  type Lifecycle,
  type LifecycleEvent,
  type Logger,
  type Unsubscribe,
} from '@salon/core/ports';

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

export interface WebLifecycleDeps {
  /** `visibilitychange`, `freeze`, `resume`; `visibilityState`. */
  readonly document: Target & Pick<Document, 'visibilityState'>;
  /** `pagehide`, `pageshow`, `online`, `offline`. */
  readonly window: Target;
  readonly navigator: Pick<Navigator, 'onLine'>;
  readonly log?: Logger;
}

export interface WebLifecycle extends Lifecycle {
  /** Removes the browser listeners and every subscriber (tests; the root keeps it for good). */
  dispose(): void;
}

/** The browser event that carried a change, for the log. */
type Via = 'visibilitychange' | 'pagehide' | 'pageshow' | 'freeze' | 'resume';

export function createWebLifecycle(deps: WebLifecycleDeps): WebLifecycle {
  const { document: doc, window: win, log } = deps;
  let listeners: readonly { readonly event: LifecycleEvent; readonly fn: () => void }[] = [];
  const online = writable(deps.navigator.onLine);
  let shown = doc.visibilityState !== 'hidden';

  function fire(event: LifecycleEvent, via: Via): void {
    // `listeners` is replaced, never changed: one unsubscribing during the loop doesn't disturb it.
    for (const listener of listeners) {
      if (listener.event !== event) continue;
      try {
        listener.fn();
      } catch {
        log?.error('lifecycle: a listener failed', { event });
      }
    }
    log?.info(`lifecycle: ${event}`, { via });
  }

  function hide(via: Via): void {
    if (!shown) return;
    shown = false;
    fire('hidden', via);
  }

  function show(via: Via): void {
    if (shown || doc.visibilityState === 'hidden') return;
    shown = true;
    fire('visible', via);
  }

  const bindings: readonly (readonly [Target, string, (event: Event) => void])[] = [
    [
      doc,
      'visibilitychange',
      () => {
        if (doc.visibilityState === 'hidden') hide('visibilitychange');
        else show('visibilitychange');
      },
    ],
    [win, 'pagehide', () => hide('pagehide')],
    [
      win,
      'pageshow',
      (event) => {
        // The first load's `pageshow` changes nothing; a page back from the cache shows again.
        if (Reflect.get(event, 'persisted') === true) show('pageshow');
      },
    ],
    [doc, 'freeze', () => fire('frozen', 'freeze')],
    [doc, 'resume', () => fire('resumed', 'resume')],
    [win, 'online', () => online.set(true)],
    [win, 'offline', () => online.set(false)],
  ];
  for (const [target, type, fn] of bindings) target.addEventListener(type, fn);

  return {
    online,
    on(event, fn): Unsubscribe {
      const entry = { event, fn };
      listeners = [...listeners, entry];
      return () => {
        listeners = listeners.filter((l) => l !== entry);
      };
    },
    dispose() {
      for (const [target, type, fn] of bindings) target.removeEventListener(type, fn);
      listeners = [];
    },
  };
}
