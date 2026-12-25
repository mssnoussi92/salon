// A worker thread with a share of the memory that is its own (CMP-03a; DESIGN.md §6): a build's
// (run-build.ts), and a stretch's of the film database (CMP-06; tmdb/run-stretch.ts). What it prints is
// thrown away, and it gets nothing of this process's environment.
import { getHeapStatistics, setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { giveMemoryBack } from './collect-garbage.ts';

const MB = 1024 * 1024;

/** What V8 makes of these two is their sum: `heap_size_limit`. */
export interface HeapMb {
  readonly old: number;
  readonly young: number;
}

export function startBounded(file: URL, workerData: unknown, heapMb: HeapMb): Worker {
  // The unit's flag is for the main thread, whose heap has had its limit since the start. Left on,
  // it would replace the worker's own (docs/briefs/QA-15.md §8).
  setFlagsFromString('--max-old-space-size=0');
  const worker = new Worker(file, {
    workerData,
    resourceLimits: { maxOldGenerationSizeMb: heapMb.old, maxYoungGenerationSizeMb: heapMb.young },
    env: {},
    execArgv: [],
    stdout: true,
    stderr: true,
  });
  worker.stdout.resume();
  worker.stderr.resume();
  return worker;
}

/** A stream takes less than 1 MB: with this much left, to make one is never what fills the heap. */
const STREAM_ROOM_BYTES = 8 * MB;

/** In the worker: what its own heap has left. */
export function heapRoom(heapMb: HeapMb, tooFull: () => never) {
  const left = (): number => heapMb.old * MB - getHeapStatistics().used_heap_size;
  /**
   * For the next large thing. The one before is garbage by now, and as large: the engine would leave
   * it there until it needs the place, so it is collected first. And given back: the longest list
   * makes the whole process its largest, with whatever is kept beside it.
   */
  const room = (): number => {
    giveMemoryBack();
    return left();
  };
  return {
    /**
     * With a heap that may grow past its share, one large catalogue would take the whole companion
     * with it. Node decides that limit (`startBounded` asks for it): if it ever stops listening,
     * nothing runs.
     */
    isBounded: getHeapStatistics().heap_size_limit <= (heapMb.old + heapMb.young) * MB,
    room,
    /**
     * Titles that are light in their list can be heavy in the build. It would end when the memory
     * does, and with a stream half made, the whole companion with it (worker-end.ts): so it ends just
     * before, with `tooFull`.
     */
    checkRoom: (): void => {
      if (left() < STREAM_ROOM_BYTES && room() < STREAM_ROOM_BYTES) tooFull();
    },
  };
}
