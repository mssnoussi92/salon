// How the home server is asked about people (US-75; ADR-0024 §9.2): so many questions at once, each once
// it is taken (429), and what a refusal says. Main thread.
import { fail, toAppError } from '../../domain/index.ts';
import type { Clock, Logger } from '../../ports/index.ts';
import { createAsksInTime } from '../salon/asked-often.ts';
import type { PeopleDeps } from './types.ts';

/** What `question` gives. Rejects with its refusal, and on `signal` also while it hasn't been sent. */
export type Asks = <T>(question: () => Promise<T>, signal: AbortSignal) => Promise<T>;

export interface Asking {
  /** Now, whatever else is asked: about one person, or one title. */
  readonly now: Asks;
  /** In its turn among the questions to several accounts, `atOnce` of them on their way. */
  readonly inTurn: Asks;
}

export function createAsking(
  deps: { readonly clock: Clock; readonly log: Logger },
  atOnce: number,
): Asking {
  const now = createAsksInTime(deps);
  let running = 0;
  let waiting: readonly (() => void)[] = [];

  function admit(): void {
    const [next] = waiting;
    if (next === undefined || running >= atOnce) return;
    running += 1;
    waiting = waiting.slice(1);
    next();
  }

  return {
    now,
    async inTurn(question, signal) {
      await new Promise<void>((resolve, reject) => {
        const leave = (): void => {
          waiting = waiting.filter((one) => one !== go);
          reject(fail('UNKNOWN', 'search'));
        };
        const go = (): void => {
          signal.removeEventListener('abort', leave);
          resolve();
        };
        if (signal.aborted) {
          leave();
          return;
        }
        signal.addEventListener('abort', leave);
        waiting = [...waiting, go];
        admit();
      });
      try {
        if (signal.aborted) throw fail('UNKNOWN', 'search');
        return await now(question, signal);
      } finally {
        running -= 1;
        admit();
      }
    },
  };
}

/** A refusal of a question about people. `gone`: of nobody, or of an index that isn't there. */
export type Refusal = 'gone' | 'unknown' | 'film-database-silent' | 'home-server-silent';

export function refusalOf(caught: unknown): Refusal {
  const { httpStatus } = toAppError(caught, 'search');
  if (httpStatus === 404) return 'gone';
  // An ID that the home server never gave.
  if (httpStatus === 400) return 'unknown';
  return httpStatus === 503 ? 'film-database-silent' : 'home-server-silent';
}

/** What the home server offers, asked when nobody knows. At once when somebody does. */
export function offerOf({
  capabilities,
}: Pick<PeopleDeps, 'capabilities'>): 'people' | 'off' | 'home-server-silent' {
  const said = capabilities.get();
  if (said === null) return 'home-server-silent';
  // An older one doesn't say it at all.
  return (said.features.people as boolean | undefined) === true ? 'people' : 'off';
}
