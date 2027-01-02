// The home server takes so many pages of titles a minute from a device, and answers 429 past them (US-72,
// US-74; ADR-0024 §6). For the cards of an entry that is no failure: the question is on its way until the
// home server takes it. Main thread.
//
// - It waits for as long as the home server says (`Retry-After`), and so does every question that comes
//   meanwhile, of whatever entry: it would be refused too.
// - An entry that is left asks no more: its signal has aborted.
import { fail, toAppError } from '../../domain/index.ts';
import type { Clock, Logger } from '../../ports/index.ts';

export const TOO_OFTEN = 429;
/** When it doesn't say how long. */
const ELSE_MS = 5_000;
const AT_LEAST_MS = 1_000;
/** It counts by the minute, so nothing that is longer comes from it. */
const AT_MOST_MS = 60_000;

/** What `page` gives once the home server takes it. Rejects with its other refusals, and on `signal`. */
export type AsksInTime = <T>(page: () => Promise<T>, signal: AbortSignal) => Promise<T>;

export function createAsksInTime(deps: {
  readonly clock: Pick<Clock, 'after' | 'monotonic'>;
  readonly log: Pick<Logger, 'info'>;
}): AsksInTime {
  const { clock, log } = deps;
  /** Nobody is asked before. */
  let from = 0;

  const passing = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
      const left = (): void => {
        stop();
        reject(fail('UNKNOWN', 'search'));
      };
      const stop = clock.after(ms, () => {
        signal.removeEventListener('abort', left);
        resolve();
      });
      signal.addEventListener('abort', left);
    });

  return async (page, signal) => {
    for (;;) {
      for (let ms = from - clock.monotonic(); ms > 0; ms = from - clock.monotonic()) {
        await passing(ms, signal);
      }
      try {
        return await page();
      } catch (caught) {
        const { httpStatus, retryAfterMs = ELSE_MS } = toAppError(caught, 'search');
        if (signal.aborted || httpStatus !== TOO_OFTEN) throw caught;
        const ms = Math.min(Math.max(retryAfterMs, AT_LEAST_MS), AT_MOST_MS);
        const isFirst = from <= clock.monotonic();
        from = Math.max(from, clock.monotonic() + ms);
        if (isFirst) log.info('Salon’s titles: asked too often, and waits', { ms });
      }
    }
  };
}
