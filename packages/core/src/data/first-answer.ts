// When a request is really sent, and when its answer begins (CORE-21b; `LoadOpts.answerWithinMs`).
// Around the raw transport, under the scheduler: `send` is called when a request leaves its queue, and
// resolves at the headers (the port's rule; UNVERIFIED for the Android app's own). A load knows its
// request by the signal it gave it. Nothing here ends a request: whoever waits decides.
import type { Clock, HttpTransport, Unsubscribe } from '../ports/index.ts';

/**
 * The `details` of a PROVIDER_UNREACHABLE that says: the request was sent, and nothing came in the ms it
 * had. A connection that is refused has others, or none.
 */
export const NO_ANSWER = 'no-answer';

export interface FirstAnswers {
  /** The raw transport, listened to. */
  readonly transport: HttpTransport;
  /**
   * Calls `onLate` when the request of `signal` has been out for `ms` without the first of an answer:
   * from the sending, or from now for one that is out already. Never in the queue, nor once the answer
   * has begun; a repeat counts anew after an answer that wasn't one (a 503).
   */
  readonly wait: (signal: AbortSignal, ms: number, onLate: () => void) => Unsubscribe;
}

interface Waiting {
  readonly ms: number;
  readonly onLate: () => void;
  stop: Unsubscribe | null;
}

interface Request {
  isOut: boolean;
  readonly waiting: Set<Waiting>;
}

export function createFirstAnswers(raw: HttpTransport, clock: Pick<Clock, 'after'>): FirstAnswers {
  const requests = new WeakMap<AbortSignal, Request>();

  function of(signal: AbortSignal): Request {
    const known = requests.get(signal);
    if (known !== undefined) return known;
    const request: Request = { isOut: false, waiting: new Set() };
    requests.set(signal, request);
    return request;
  }

  function count(one: Waiting): void {
    one.stop ??= clock.after(one.ms, one.onLate);
  }

  function stop(one: Waiting): void {
    one.stop?.();
    one.stop = null;
  }

  return {
    transport: {
      kind: raw.kind,
      canSetRestrictedHeaders: raw.canSetRestrictedHeaders,
      async send(message) {
        if (message.signal === undefined) return raw.send(message);
        const request = of(message.signal);
        request.isOut = true;
        request.waiting.forEach(count);
        const response = await raw.send(message);
        request.isOut = false;
        request.waiting.forEach(stop);
        return response;
      },
    },
    wait(signal, ms, onLate) {
      const request = of(signal);
      const one: Waiting = { ms, onLate, stop: null };
      request.waiting.add(one);
      if (request.isOut) count(one);
      return () => {
        stop(one);
        request.waiting.delete(one);
      };
    },
  };
}
