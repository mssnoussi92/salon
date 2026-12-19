// The observation contract every service and port uses (03 §3.4.4, §3.5; 04 §2.3), and the
// in-house helpers `writable()` and `derived()` (04 §2.3, §3: under 1 KB). Contract file (CORE-01).
// It sits in ports, not in app as 03 §3.4.4 first showed it, because ports (PlaybackController,
// InputSource, CompanionClient) and `packages/focus` need it, and focus may import ports only
// (03 §3.1, depcruise `focus-below-ui`); `@salon/core/app` re-exports the helpers.
// Framework-free: it runs in Node, the worker and the main thread. Synchronous, no batching.

/**
 * Stops a subscription or a timer. Calling it twice does nothing. It takes effect at once: a
 * listener removed during a notification is not called later in that notification.
 */
export type Unsubscribe = () => void;

/**
 * "get + subscribe": what any UI framework binds to with a one-line adapter (`useStore`).
 * `subscribe` does not call the listener at once: read `get()` first, then subscribe. A listener
 * runs only when the value changed (by `Object.is`, unless the store says otherwise).
 */
export interface ReadableStore<T> {
  get(): T;
  subscribe(listener: (value: T) => void): Unsubscribe;
}

export type Equals<T> = (a: T, b: T) => boolean;

export interface WritableStore<T> extends ReadableStore<T> {
  set(value: T): void;
  update(fn: (value: T) => T): void;
}

/** The values of a tuple of stores, in the same order. */
export type StoreValues<S extends readonly ReadableStore<unknown>[]> = {
  readonly [K in keyof S]: S[K] extends ReadableStore<infer V> ? V : never;
};

/**
 * A store holding one value. Listeners run in subscription order, after the value changed (by
 * `equals`, `Object.is` by default). A listener added during a notification starts with the next
 * one; a listener removed during a notification is not called again, even later in that one.
 *
 * A `set` from inside a listener (a state change that triggers a release, say) notifies every
 * listener of the newer value at once, and the older notification stops there: a listener may
 * skip a value that was replaced before its turn, but never receives an older value after a
 * newer one, so its last value is always `get()`.
 */
export function writable<T>(initial: T, equals: Equals<T> = Object.is): WritableStore<T> {
  let value = initial;
  let listeners: readonly ((value: T) => void)[] = [];
  /** Bumped on every change; a notification loop stops once a nested `set` has bumped it. */
  let version = 0;
  const set = (next: T): void => {
    if (equals(value, next)) return;
    value = next;
    version += 1;
    const mine = version;
    for (const listener of listeners) {
      if (version !== mine) return;
      listener(next);
    }
  };
  return {
    get: () => value,
    set,
    update: (fn) => set(fn(value)),
    subscribe(listener) {
      let active = true;
      const entry = (v: T): void => {
        if (active) listener(v);
      };
      listeners = [...listeners, entry];
      return () => {
        active = false;
        listeners = listeners.filter((l) => l !== entry);
      };
    },
  };
}

/**
 * A store computed from others. `fn` runs once when the store is created, then again only when a
 * source value has changed (by `Object.is`) since its last run; a new result that `equals` the old
 * one keeps the old one. So `get()` always matches the sources, even in a source listener that
 * runs before this store's own, and returns the same value while they don't change.
 * Without listeners it subscribes to nothing; with listeners it follows the sources and notifies
 * when the result changes. A derived store reads its derived sources through `get()`, so a diamond
 * of derived stores never mixes old and new values. Two `set` calls are two changes, though: a
 * listener may run between them and see the first without the second.
 */
export function derived<S extends readonly ReadableStore<unknown>[], T>(
  sources: readonly [...S],
  fn: (values: StoreValues<S>) => T,
  equals: Equals<T> = Object.is,
): ReadableStore<T> {
  const read = (): readonly unknown[] => sources.map((s) => s.get());
  let inputs = read();
  let value = fn(inputs as unknown as StoreValues<S>); // same order as S
  /** The result for the sources' values now; `fn` runs only if one of them changed. */
  const current = (): T => {
    const now = read();
    if (now.some((v, i) => !Object.is(v, inputs[i]))) {
      const next = fn(now as unknown as StoreValues<S>);
      inputs = now;
      if (!equals(value, next)) value = next;
    }
    return value;
  };
  /** Holds the last value its listeners received, and notifies them. */
  const inner = writable(value, equals);
  let stops: readonly Unsubscribe[] = [];
  let subscribers = 0;
  return {
    get: current,
    subscribe(listener) {
      if (subscribers === 0) {
        inner.set(current()); // nobody listens yet, so this notifies no one
        stops = sources.map((s) => s.subscribe(() => inner.set(current())));
      }
      subscribers += 1;
      const stop = inner.subscribe(listener);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        stop();
        subscribers -= 1;
        if (subscribers === 0) {
          for (const s of stops) s();
          stops = [];
        }
      };
    },
  };
}
