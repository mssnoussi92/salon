// The build's worker (CMP-03a; DESIGN.md §6): dist/companion/index-worker.mjs, a bundle of its own,
// started by run-build.ts for one build. The login is in `workerData`, and nowhere else in the
// process: it ends with this worker.
import { parentPort, workerData } from 'node:worker_threads';
import { appError } from '@salon/core/domain';
import { buildIndex } from './build.ts';
import { systemClock as clock } from './clock.ts';
import { heapRoom } from './bounded-worker.ts';
import { createOutboundTransport } from './outbound.ts';
import { HEAP_MB, type BuildEnd, type WorkerInput, type WorkerMessage } from './types.ts';
import { tooHeavy } from './weigh.ts';
import { createUnbroken } from './worker-end.ts';

const say = (message: WorkerMessage): void => {
  parentPort?.postMessage(message);
};

const { isBounded, room, checkRoom } = heapRoom(HEAP_MB, () => {
  throw tooHeavy('load-category');
});

function build(): Promise<BuildEnd> {
  const { ownNetworks, allowLoopback, endSwitch, ...order } = workerData as WorkerInput;
  const rule = { ownNetworks, allowLoopback };
  const unbroken = createUnbroken(endSwitch, { end: () => process.exit(), checkRoom });
  const transport = createOutboundTransport({ rule, clock, room, unbroken });
  return buildIndex(order, { transport, clock, say, room, unbroken });
}

// With a heap that may grow past its share, one large catalogue would take the whole companion with
// it. Node decides that limit (run-build.ts asks for it): if it ever stops listening, no build runs.
const unbounded = appError('UNKNOWN', 'start', { details: 'heap-limit' });
say({ type: 'end', end: isBounded ? await build() : { ok: false, error: unbounded } });
