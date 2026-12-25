// The worker of a stretch (CMP-06; docs/briefs/CMP-06.md §5): dist/companion/tmdb-worker.mjs, a bundle
// of its own, started by run-stretch.ts. The key is in `workerData`, and ends with this worker; so
// does all of its memory, before a build starts.
import { parentPort, workerData } from 'node:worker_threads';
import { heapRoom } from '../search-index/bounded-worker.ts';
import { systemClock as clock } from '../search-index/clock.ts';
import { createUnbroken } from '../search-index/worker-end.ts';
import { createTmdbClient } from './client.ts';
import {
  STRETCH_HEAP_MB,
  type StretchInput,
  type ToStretch,
  type FromStretch,
} from './run-stretch.ts';
import { runStretch } from './stretch.ts';

const say = (message: FromStretch): void => {
  parentPort?.postMessage(message);
};
const stop = new AbortController();
/** One file at a time: the main thread says when it has its place. */
let isKept: (() => void) | undefined;
parentPort?.on('message', (message: ToStretch) => {
  if (message === 'stop') stop.abort();
  isKept?.();
});
// It would keep the worker alive when all is done.
parentPort?.unref();

const { token, endSwitch, ...order } = workerData as StretchInput;
const leave = (): never => process.exit();
// Without a word, it counts as broken off: the pass is over, and what was asked comes again.
const { isBounded, checkRoom } = heapRoom(STRETCH_HEAP_MB, leave);
const unbroken = createUnbroken(endSwitch, { end: leave, checkRoom });

// As in a build's worker: with a heap that may grow past its share, nothing runs.
if (isBounded) {
  const client = token === undefined ? undefined : createTmdbClient({ token, clock, unbroken });
  const end = await runStretch(order, {
    client,
    clock,
    unbroken,
    signal: stop.signal,
    onFilled: (file) =>
      new Promise((resolve) => {
        isKept = resolve;
        parentPort?.ref();
        say({ type: 'filled', file });
      }).then(() => {
        isKept = undefined;
        parentPort?.unref();
      }),
    onProblem: (indexId, problem) => {
      say({ type: 'problem', indexId, problem });
    },
  });
  client?.close();
  say({ type: 'end', end });
}
