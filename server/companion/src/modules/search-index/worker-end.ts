// How a build's worker is ended (CHORE-CMP-20; DESIGN.md §6): at once, but never while it makes a
// gzip or gunzip stream. Node 26.13.1 makes one in two steps, and a thread that is ended between them
// takes the whole process with it (`init_done_ && "close before init"`), a phone's transfer included.
//
// The two threads share one number. The worker makes each stream `unbroken`: it says so before, and
// that it is done after. Whoever ends the worker writes that it is over. In the middle of a stream
// the worker reads that as soon as the stream is made, and ends itself; at any other moment it is
// terminated, whatever it does, and no stream can begin meanwhile.
//
// The engine ends a worker too, when its memory runs out, and asks nobody. So no stream begins without
// room for it.
import type { Worker } from 'node:worker_threads';

const FREE = 0;
const MAKING = 1;
const OVER = 2;

/** The number both threads share: `workerData` takes it as it is, and copies nothing. */
export type EndSwitch = SharedArrayBuffer;
export const createEndSwitch = (): EndSwitch => new SharedArrayBuffer(4);

/** On the main thread. More than once is the same as once. */
export function endWorker(worker: Pick<Worker, 'terminate'>, endSwitch: EndSwitch): void {
  const was = Atomics.exchange(new Int32Array(endSwitch), 0, OVER);
  if (was === FREE) void worker.terminate();
}

/** Runs `make` to its end, whoever ends the worker meanwhile. It holds that up, so keep it short. */
export type Unbroken = <T>(make: () => T) => T;

export interface UnbrokenDeps {
  /** Ends the thread from the inside, where Node cuts nothing in two. */
  readonly end: () => never;
  /** Throws when there is too little memory for a stream. */
  readonly checkRoom: () => void;
}

/** In the worker. */
export function createUnbroken(endSwitch: EndSwitch, { end, checkRoom }: UnbrokenDeps): Unbroken {
  const state = new Int32Array(endSwitch);
  /** Unless the worker is over: then the number stays, and this doesn't return. */
  const go = (from: number, to: number): void => {
    if (Atomics.compareExchange(state, 0, from, to) === OVER) end();
  };
  return (make) => {
    checkRoom();
    go(FREE, MAKING);
    try {
      return make();
    } finally {
      go(MAKING, FREE);
    }
  };
}
