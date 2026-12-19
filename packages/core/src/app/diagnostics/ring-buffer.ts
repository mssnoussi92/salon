// A fixed-size in-memory ring (CORE-03): the logger's last 500 entries (03 §6.6); CORE-14 may use
// it for the perf and key logs. Pushing past the capacity drops the oldest value, in O(1).

export interface RingBuffer<T> {
  readonly capacity: number;
  readonly size: number;
  push(value: T): void;
  /** Oldest first. A copy: changing it changes nothing here. */
  toArray(): T[];
  /** Replaces each value in place (the logger re-redacts its entries when the secrets change). */
  update(fn: (value: T) => T): void;
  clear(): void;
}

/** `capacity` is a positive integer; anything else is a wiring bug and throws a RangeError. */
export function createRingBuffer<T>(capacity: number): RingBuffer<T> {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(`ring capacity must be a positive integer, not ${String(capacity)}`);
  }
  let slots: T[] = [];
  /** Index of the oldest value once the ring is full; until then values sit in push order. */
  let head = 0;
  return {
    capacity,
    get size() {
      return slots.length;
    },
    push(value) {
      if (slots.length < capacity) {
        slots.push(value);
        return;
      }
      slots[head] = value;
      head = (head + 1) % capacity;
    },
    toArray() {
      return [...slots.slice(head), ...slots.slice(0, head)];
    },
    update(fn) {
      slots = slots.map(fn);
    },
    clear() {
      slots = [];
      head = 0;
    },
  };
}
