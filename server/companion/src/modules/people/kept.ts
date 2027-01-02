// What is kept in memory of the film database's answers about people (UI-23; ADR-0024 §9.2): for a time,
// under a size, and the one unused for longest goes first. Nothing of it is ever written to the disk.
import type { Clock } from '@salon/core/ports';

export interface Kept<T> {
  /** undefined: nothing, or nothing any more. Asking is a use. */
  get(name: string): T | undefined;
  /**
   * `bytes`: what it takes, more or less. One that is over the whole size alone isn't kept. All that is
   * too old goes: nobody may ask for it again, and it would stay.
   */
  put(name: string, value: T, bytes: number, ms: number): void;
  /** All that is there and not too old. Looking through them is no use of them. */
  values(): Iterable<T>;
  clear(): void;
  count(): number;
  bytes(): number;
}

interface Entry<T> {
  readonly value: T;
  readonly bytes: number;
  /** On the clock that never goes back. */
  readonly until: number;
}

export function createKept<T>(budgetBytes: number, clock: Pick<Clock, 'monotonic'>): Kept<T> {
  /** The longest unused first. */
  const entries = new Map<string, Entry<T>>();
  let held = 0;

  const drop = (name: string): void => {
    held -= entries.get(name)?.bytes ?? 0;
    entries.delete(name);
  };

  return {
    get(name) {
      const entry = entries.get(name);
      if (entry === undefined) return undefined;
      if (clock.monotonic() >= entry.until) {
        drop(name);
        return undefined;
      }
      entries.delete(name);
      entries.set(name, entry);
      return entry.value;
    },
    put(name, value, bytes, ms) {
      drop(name);
      const now = clock.monotonic();
      for (const [old, { until }] of entries) if (now >= until) drop(old);
      if (bytes > budgetBytes) return;
      for (const oldest of entries.keys()) {
        if (held + bytes <= budgetBytes) break;
        drop(oldest);
      }
      entries.set(name, { value, bytes, until: now + ms });
      held += bytes;
    },
    *values() {
      for (const { value, until } of entries.values()) if (clock.monotonic() < until) yield value;
    },
    clear() {
      entries.clear();
      held = 0;
    },
    count: () => entries.size,
    bytes: () => held,
  };
}
