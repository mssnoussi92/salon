// A stretch in its worker (CMP-06; docs/briefs/CMP-06.md §5). The key is in `workerData`, and ends with
// this worker; so does all of its memory, before a build starts.
import type { Agent } from 'node:https';
import { parentPort, workerData } from 'node:worker_threads';
import { heapRoom } from '../search-index/bounded-worker.ts';
import { systemClock as clock } from '../search-index/clock.ts';
import { createUnbroken } from '../search-index/worker-end.ts';
import { createTmdbClient } from './client.ts';
import {
  STRETCH_HEAP_MB,
  type FromStretch,
  type StretchInput,
  type ToStretch,
} from './run-stretch.ts';
import { runStretch } from './stretch.ts';

/** `agent`: a test's or the benchmark's, which connects to a stand-in on this machine. */
export async function workStretch(agent?: Agent): Promise<void> {
  const say = (message: FromStretch): void => {
    parentPort?.postMessage(message);
  };
  const leave = (): never => process.exit();
  // Without a word, it counts as broken off: the pass is over, and what was asked comes again.
  const { isBounded, checkRoom } = heapRoom(STRETCH_HEAP_MB, leave);
  // As in a build's worker: with a heap that may grow past its share, nothing runs.
  if (!isBounded) {
    say({ type: 'unbounded' });
    return;
  }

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
  const unbroken = createUnbroken(endSwitch, { end: leave, checkRoom });
  const client =
    token === undefined
      ? undefined
      : createTmdbClient({ token, clock, unbroken, ...(agent && { agent }) });
  const end = await runStretch(order, {
    client,
    clock,
    unbroken,
    signal: stop.signal,
    onFilled: (file) =>
      new Promise<void>((resolve) => {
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
