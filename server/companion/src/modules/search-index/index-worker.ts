// The build's worker (CMP-03a; DESIGN.md §6): dist/companion/index-worker.mjs, a bundle of its own,
// started by run-build.ts for one build. The login is in `workerData`, and nowhere else in the
// process: it ends with this worker.
import { getHeapStatistics } from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import { appError } from '@salon/core/domain';
import { buildIndex } from './build.ts';
import { systemClock as clock } from './clock.ts';
import { giveMemoryBack } from './collect-garbage.ts';
import { createOutboundTransport } from './outbound.ts';
import {
  HEAP_LIMIT_BYTES,
  HEAP_MB,
  type BuildEnd,
  type WorkerInput,
  type WorkerMessage,
} from './types.ts';
import { tooHeavy } from './weigh.ts';
import { createUnbroken } from './worker-end.ts';

const MB = 1024 * 1024;
const say = (message: WorkerMessage): void => {
  parentPort?.postMessage(message);
};

/**
 * What the heap has left for the next answer. The list before is garbage by now, and as large as
 * this one: the engine would leave it there until it needs the place, so it is collected first. And
 * given back: the longest list makes the whole process its largest, with whatever is kept beside it.
 */
function room(): number {
  giveMemoryBack();
  return left();
}
const left = (): number => HEAP_MB.old * MB - getHeapStatistics().used_heap_size;

/** A stream takes less than 1 MB: with this much left, to make one is never what fills the heap. */
const STREAM_ROOM_BYTES = 8 * MB;
/**
 * Titles that are light in their list can be heavy in the build. It would end when the memory does,
 * and with a stream half made, the whole companion with it (worker-end.ts): so it ends just before.
 */
function checkRoom(): void {
  if (left() < STREAM_ROOM_BYTES && room() < STREAM_ROOM_BYTES) throw tooHeavy('load-category');
}

function build(): Promise<BuildEnd> {
  const { ownNetworks, allowLoopback, endSwitch, ...order } = workerData as WorkerInput;
  const rule = { ownNetworks, allowLoopback };
  const unbroken = createUnbroken(endSwitch, { end: () => process.exit(), checkRoom });
  const transport = createOutboundTransport({ rule, clock, room, unbroken });
  return buildIndex(order, { transport, clock, say, room, unbroken });
}

// With a heap that may grow past its share, one large catalogue would take the whole companion with
// it. Node decides that limit (run-build.ts asks for it): if it ever stops listening, no build runs.
const isBounded = getHeapStatistics().heap_size_limit <= HEAP_LIMIT_BYTES;
const unbounded = appError('UNKNOWN', 'start', { details: 'heap-limit' });
say({ type: 'end', end: isBounded ? await build() : { ok: false, error: unbounded } });
