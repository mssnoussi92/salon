// The Lifecycle of the page in the Android app (AND-03; ADR-0021 §4, §6; US-47): the app says when it
// is hidden, and whether the film goes on without the screen. The browser's own `visibilitychange`
// isn't listened to: it would say `hidden` over a film that goes on, and the controller would stop it.
// - `hidden`: the app went away and nothing goes on. Save and release, within 2 s.
// - `visible`: it came back from there.
// - `pagehide` (the page loads itself again) is a `hidden` too: what waits to be written is written.
// - `online`: `navigator.onLine` and its events, as on the web (in a WebView: UNVERIFIED).
import {
  writable,
  type Lifecycle,
  type LifecycleEvent,
  type Logger,
  type Unsubscribe,
} from '@salon/core/ports';
import type { NativeBridge } from '../bridge/index.ts';

export interface NativeLifecycleDeps {
  readonly bridge: Pick<NativeBridge, 'on'>;
  readonly window: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  readonly navigator: Pick<Navigator, 'onLine'>;
  readonly log?: Logger;
}

export function createNativeLifecycle(deps: NativeLifecycleDeps): Lifecycle & { dispose(): void } {
  const { bridge, window: win, log } = deps;
  const online = writable(deps.navigator.onLine);
  let listeners: readonly { readonly event: LifecycleEvent; readonly fn: () => void }[] = [];
  let shown = true;

  function show(next: boolean): void {
    if (next === shown) return;
    shown = next;
    const event = next ? 'visible' : 'hidden';
    for (const listener of listeners) {
      if (listener.event !== event) continue;
      try {
        listener.fn();
      } catch {
        log?.error('lifecycle: a listener failed', { event });
      }
    }
    log?.info(`lifecycle: ${event}`);
  }

  const stopHearing = bridge.on('lifecycle', ({ state, playsOn }) =>
    show(state !== 'hidden' || playsOn),
  );
  const bindings: readonly (readonly [string, () => void])[] = [
    ['pagehide', () => show(false)],
    ['online', () => online.set(true)],
    ['offline', () => online.set(false)],
  ];
  for (const [type, fn] of bindings) win.addEventListener(type, fn);

  return {
    online,
    on(event, fn): Unsubscribe {
      const entry = { event, fn };
      listeners = [...listeners, entry];
      return () => {
        listeners = listeners.filter((one) => one !== entry);
      };
    },
    dispose() {
      stopHearing();
      for (const [type, fn] of bindings) win.removeEventListener(type, fn);
      listeners = [];
    },
  };
}
