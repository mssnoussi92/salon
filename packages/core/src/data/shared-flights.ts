// In-flight deduplication (CORE-07b; ADR-0007 §3, 03 §4.3: "two requests for the same key share one
// in-flight promise") with the abort rules of 03 §3.4.3 and §4.3:
// - a caller whose signal aborts leaves at once, rejecting with AppFailure(UNKNOWN, op);
// - the shared work is aborted only when every caller has left, so one screen leaving never cancels
//   another screen's request, and leaving a screen still frees the scheduler's slot;
// - a caller without a signal (a background revalidation) pins the work: it always finishes, so
//   the cache stays useful.
// The work hands back its data first and its tail (the cache write) apart: the key stays taken
// until the tail settles, so a caller arriving in between joins instead of reading the old record
// and asking the provider again.
import { fail, type OperationId } from '../domain/index.ts';

/** What `start` hands back. */
export interface Flight<T> {
  /** What the callers wait for. */
  readonly data: Promise<T>;
  /** The work after the data (a cache write); the key stays taken until it settles. Never rejects. */
  readonly done: Promise<void>;
  /** It isn't repeated when it fails (`LoadOpts.answerWithinMs`). */
  readonly isOnce?: boolean;
}

export interface FlightCaller {
  /** Absent: the caller can't leave, and the work can't be aborted any more. */
  readonly signal?: AbortSignal;
  /** The op of the AppFailure an aborted caller gets. */
  readonly op: OperationId;
}

interface Running<T> {
  readonly data: Promise<T>;
  readonly controller: AbortController;
  readonly isOnce: boolean;
  /** Callers with a signal that haven't left. */
  holders: number;
  /** A caller without a signal joined: never abort. */
  pinned: boolean;
}

const noop = (): void => undefined;

/** Work shared by every caller asking for the same key at the same time. */
export class SharedFlights<T> {
  private readonly running = new Map<string, Running<T>>();

  /** Whether work for `key` is under way (its tail included). */
  has(key: string): boolean {
    return this.running.has(key);
  }

  /** The work for `key`, if any: the signal that aborts it, and whether it is made once. */
  at(key: string): { readonly signal: AbortSignal; readonly isOnce: boolean } | undefined {
    const flight = this.running.get(key);
    return flight && { signal: flight.controller.signal, isOnce: flight.isOnce };
  }

  /** Pins the work for `key`, if any, so it finishes whoever leaves. True when there was work to pin. */
  pin(key: string): boolean {
    const flight = this.running.get(key);
    if (flight === undefined) return false;
    flight.pinned = true;
    return true;
  }

  /**
   * Joins the work for `key`, or starts it with `start`, which gets the signal that aborts it.
   * An already aborted caller rejects at once and starts nothing.
   */
  join(key: string, start: (signal: AbortSignal) => Flight<T>, caller: FlightCaller): Promise<T> {
    const { signal, op } = caller;
    if (signal?.aborted === true) return Promise.reject(fail('UNKNOWN', op));
    const flight = this.running.get(key) ?? this.begin(key, start);
    if (signal === undefined) {
      flight.pinned = true;
      return flight.data;
    }
    flight.holders += 1;
    return new Promise<T>((resolve, reject) => {
      let left = false;
      const leave = (): boolean => {
        if (left) return false;
        left = true;
        signal.removeEventListener('abort', onAbort);
        flight.holders -= 1;
        return true;
      };
      const onAbort = (): void => {
        if (!leave()) return;
        reject(fail('UNKNOWN', op));
        if (flight.holders > 0 || flight.pinned) return;
        flight.controller.abort();
        // A caller arriving now starts afresh instead of joining work that is being cancelled.
        if (this.running.get(key) === flight) this.running.delete(key);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      const settle = (): void => {
        // Follows the shared promise, so the caller gets its value or its rejection as is.
        if (leave()) resolve(flight.data);
      };
      flight.data.then(settle, settle);
    });
  }

  /** Aborts every flight and forgets them (the session is closing). */
  abortAll(): void {
    const flights = [...this.running.values()];
    this.running.clear();
    for (const flight of flights) flight.controller.abort();
  }

  private begin(key: string, start: (signal: AbortSignal) => Flight<T>): Running<T> {
    const controller = new AbortController();
    const started = start(controller.signal);
    const { data, isOnce = false } = started;
    const flight: Running<T> = { data, controller, isOnce, holders: 0, pinned: false };
    // Every caller handles its own copy; this one only keeps an unwatched failure from being
    // reported as unhandled.
    started.data.catch(noop);
    this.running.set(key, flight);
    const forget = (): void => {
      if (this.running.get(key) === flight) this.running.delete(key);
    };
    started.done.then(forget, forget);
    return flight;
  }
}
