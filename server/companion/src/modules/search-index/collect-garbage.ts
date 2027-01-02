// The engine's own collector, for the indexes in memory (residents.ts) and for the build's worker
// (index-worker.ts). Only a context made while `--expose-gc` is on has the function, and that flag is
// the whole process's: a thread that turns it off between the other's two steps leaves it without.
// So each thread takes the function once, as this loads. The main thread does as the companion
// starts, before any worker, and there is one worker at a time.
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as (options?: { readonly flavor: 'last-resort' }) => void;
setFlagsFromString('--no-expose-gc');

/** Collects what nothing holds any more, now. Everything in its thread waits for it. */
export const collectGarbage = (): void => {
  gc();
};

/**
 * The same, and the system gets the memory back: the engine would keep some of it at hand, beside
 * what the thread needs next that isn't in its heap. It takes 15 to 38 ms with the indexes' 50 MB just
 * let go, where the plain one takes 6 to 21, and 7 in a build's worker (measured, the build container).
 */
export const giveMemoryBack = (): void => {
  gc({ flavor: 'last-resort' });
};
