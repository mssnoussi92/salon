// Back and the keys that the WebView keeps from the page (AND-03; ADR-0021 §6; ports/native.ts `back`,
// `key`), joined to the page's own input source: the subscribers see one source, in one order, and the
// first that takes an event ends it, wherever it came from.
// - `back`: one `down` without an `up`, as the history trap gives it on the web (ports/input.ts). No
//   history trap here: the composition makes the page's source without one. The shell takes every Back
//   there is, so one that nobody takes came before the first screen: it leaves the app.
// - `key`: already an action. One press has one way (the app's promise), so nothing is paired.
import type { Clock, InputAction, InputEvent, InputSource, Unsubscribe } from '@salon/core/ports';
import type { NativeBridge } from '../bridge/index.ts';

/** Diagnostics' key test (US-52b): what came by the bridge has no key, only its action. */
export interface NativeKeyLogEntry {
  readonly at: number;
  readonly phase: InputEvent['phase'];
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  readonly action: InputAction;
  readonly consumed: boolean;
}

export interface NativeInputDeps {
  readonly bridge: Pick<NativeBridge, 'on' | 'tell'>;
  readonly clock: Pick<Clock, 'monotonic'>;
  readonly keyLog?: (entry: NativeKeyLogEntry) => void;
}

export function withNativeInput<Source extends InputSource & { dispose(): void }>(
  source: Source,
  deps: NativeInputDeps,
): Source & { exit(): boolean } {
  const { bridge, clock, keyLog } = deps;
  let listeners: readonly ((event: InputEvent) => boolean | void)[] = [];
  /** When each key held now went down. */
  const held = new Map<InputAction, number>();

  function dispatch(event: InputEvent): boolean {
    for (const listener of listeners) {
      // Unsubscribed by an earlier listener of this event: not called.
      if (listeners.includes(listener) && listener(event) === true) return true;
    }
    return false;
  }

  function emit(
    action: InputAction,
    phase: InputEvent['phase'],
    from: InputEvent['source'],
  ): boolean {
    const at = clock.monotonic();
    const since = phase === 'down' ? at : (held.get(action) ?? at);
    if (phase === 'up' || action === 'back') held.delete(action);
    else held.set(action, since);
    const consumed = dispatch({ action, phase, heldMs: at - since, at, source: from });
    keyLog?.({ at, phase, key: '', code: '', keyCode: 0, action, consumed });
    return consumed;
  }

  const stops: readonly Unsubscribe[] = [
    source.subscribe(dispatch),
    bridge.on('back', () => {
      if (!emit('back', 'down', source.mode.get())) bridge.tell({ type: 'app.exit' });
    }),
    bridge.on('key', ({ action, phase }) => {
      emit(action, phase, 'keys');
    }),
    // The keys that were down when the app went away have no `up` of their own.
    bridge.on('lifecycle', () => {
      for (const action of [...held.keys()]) emit(action, 'up', 'keys');
    }),
  ];

  return {
    ...source,
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((one) => one !== listener);
      };
    },
    /** After "Leave Salon?": the page has saved and released. */
    exit: () => bridge.tell({ type: 'app.exit' }),
    dispose() {
      for (const stop of stops) stop();
      listeners = [];
      held.clear();
      source.dispose();
    },
  };
}
