// The build's worker (CMP-03a; DESIGN.md §6): dist/companion/index-worker.mjs, a bundle of its own,
// started by run-build.ts for one build. The login is in `workerData`, and nowhere else in the
// process: it ends with this worker.
import { getHeapStatistics, setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { parentPort, workerData } from 'node:worker_threads';
import { appError } from '@salon/core/domain';
import { buildIndex } from './build.ts';
import { systemClock as clock } from './clock.ts';
import { createOutboundTransport } from './outbound.ts';
import {
  HEAP_LIMIT_BYTES,
  HEAP_MB,
  type BuildEnd,
  type BuildInput,
  type WorkerMessage,
} from './types.ts';

const say = (message: WorkerMessage): void => {
  parentPort?.postMessage(message);
};

/** The engine's own collector: a function that only a new context has, while the flag is on. */
setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;
setFlagsFromString('--no-expose-gc');

/**
 * What the heap has left for the next answer. The list before is garbage by now, and as large as
 * this one: the engine would leave it there until it needs the place, so it is collected first.
 */
function room(): number {
  collectGarbage();
  return HEAP_MB.old * 1024 * 1024 - getHeapStatistics().used_heap_size;
}

function build(): Promise<BuildEnd> {
  const { ownNetworks, allowLoopback, ...order } = workerData as BuildInput;
  const rule = { ownNetworks, allowLoopback };
  const transport = createOutboundTransport({ rule, clock, room });
  return buildIndex(order, { transport, clock, say, room });
}

// With a heap that may grow past its share, one large catalogue would take the whole companion with
// it. Node decides that limit (run-build.ts asks for it): if it ever stops listening, no build runs.
const isBounded = getHeapStatistics().heap_size_limit <= HEAP_LIMIT_BYTES;
const unbounded = appError('UNKNOWN', 'start', { details: 'heap-limit' });
say({ type: 'end', end: isBounded ? await build() : { ok: false, error: unbounded } });
