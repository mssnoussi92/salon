// The one binding between Preact views and the framework-free stores (ADR-0014 §4; 04 §2.3).
import type { ReadableStore } from '@salon/core/ports';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * The store's current value; the component renders again when it changes. Built on `useState` +
 * `useLayoutEffect`, so the subscription exists before the first paint (04 §2.3). A change between
 * the render and the subscription is caught at once, and a different store is followed from the
 * render that passes it.
 */
export function useStore<T>(store: ReadableStore<T>): T {
  const value = store.get();
  // What this component last rendered, so a notification that brings nothing new is ignored.
  const rendered = useRef(value);
  rendered.current = value;
  const [, setVersion] = useState(0);
  useLayoutEffect(() => {
    // `get()` rather than the listener's argument: a store's last value is always `get()`.
    const check = (): void => {
      if (!Object.is(rendered.current, store.get())) setVersion((n) => n + 1);
    };
    const stop = store.subscribe(check);
    check(); // `subscribe` doesn't call at once: a change since the render would be missed.
    return stop;
  }, [store]);
  return value;
}
