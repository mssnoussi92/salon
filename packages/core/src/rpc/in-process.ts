// The in-process transport of the worker RPC (CORE-02): two connected ports in one thread, like a
// MessageChannel. FOR TESTS ONLY (07 §4.2, ADR-0008 §5, ADR-0017): unit tests in Node run the
// client and the server of an API through it. The app talks to the real data worker (CORE-07c).
// Not exported from `@salon/core/rpc`, so no production code can import it.
//
// It keeps what tests must not get wrong about a real port:
// - delivery is asynchronous, in order, one task per listener (a listener that throws surfaces
//   as an unhandled rejection and fails the test, the others still run);
// - every message is copied, so neither end shares an object with the other;
// - what a worker couldn't receive throws at `postMessage`: functions and symbols, as structured
//   clone does, and also any class instance (an Error, an AbortSignal, an AppFailure), which
//   structured clone would refuse or flatten. Plain objects, arrays, Map and Set are copied.
import type { RpcMessageEvent, RpcPort } from './protocol.ts';

/** A deep copy of plain data; throws a TypeError on anything a worker couldn't receive as is. */
function copy(value: unknown): unknown {
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError(`in-process port: a ${typeof value} can't be cloned`);
  }
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copy);
  if (value instanceof Map) {
    const map = new Map<unknown, unknown>();
    value.forEach((entry: unknown, key: unknown) => map.set(copy(key), copy(entry)));
    return map;
  }
  if (value instanceof Set) {
    const set = new Set<unknown>();
    value.forEach((entry: unknown) => set.add(copy(entry)));
    return set;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("in-process port: a class instance can't be cloned as is");
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, copy(entry)]));
}

export function createInProcessChannel(): { readonly port1: RpcPort; readonly port2: RpcPort } {
  const listeners = [
    new Set<(event: RpcMessageEvent) => void>(),
    new Set<(event: RpcMessageEvent) => void>(),
  ] as const;

  const port = (own: 0 | 1): RpcPort => ({
    postMessage(message) {
      const event: RpcMessageEvent = { data: copy(message) };
      const other = listeners[own === 0 ? 1 : 0];
      for (const listener of other) {
        // Removed before delivery (a closed client or server): it gets nothing, as with a port.
        void Promise.resolve(event).then((delivered) => {
          if (other.has(listener)) listener(delivered);
        });
      }
    },
    addEventListener(_type, listener) {
      listeners[own].add(listener);
    },
    removeEventListener(_type, listener) {
      listeners[own].delete(listener);
    },
  });

  return { port1: port(0), port2: port(1) };
}
