// Whose turn it is in the finder's looks (CORE-21b; ADR-0020 §2.4): several servers side by side, one
// account at a time on each. Two accounts on one server never ask it at once: some providers refuse
// that. One set for the finder, so that two looks at the same time don't make it twice as many.
import type { SourceKey } from '../../domain/index.ts';

/** One account to look in. */
export interface LaneJob {
  readonly server: SourceKey | undefined;
  /** It had its turn and didn't answer: it goes after all the others, and nobody is said to wait for it. */
  isLater: boolean;
  /** The smaller goes first, then the order they came in. Read each time a place is free. */
  readonly rank: () => number;
  /** It waits for something else than a place. */
  readonly isHeldBack: () => boolean;
  /** Its turn, which ends when the promise does. Never rejects. */
  readonly run: () => Promise<void>;
}

export interface ServerLanes {
  /** In the queue; {@link ServerLanes.pump} starts it. */
  add(job: LaneJob): void;
  /** Out of the queue. One that has its turn keeps its server until it ends. */
  drop(job: LaneJob): void;
  /** Starts what may start: after an `add`, and when `width` or a job's `isHeldBack` has changed. */
  pump(): void;
  /** Another one could have its turn, were it not for this one, or for the places. */
  isAwaited(job: LaneJob): boolean;
}

export function createServerLanes(width: () => number): ServerLanes {
  const queue: LaneJob[] = [];
  const asked = new Set<SourceKey | undefined>();
  const placeOf = ({ isLater, rank }: LaneJob): number => (isLater ? 1_000 : 0) + rank();

  function drop(job: LaneJob): void {
    const at = queue.indexOf(job);
    if (at >= 0) queue.splice(at, 1);
  }

  function pump(): void {
    while (asked.size < width()) {
      const free = queue.filter((job) => !asked.has(job.server) && !job.isHeldBack());
      // A stable sort: the order they came in within a rank.
      const [job] = free.sort((a, b) => placeOf(a) - placeOf(b));
      if (job === undefined) return;
      drop(job);
      asked.add(job.server);
      void job.run().then(() => {
        asked.delete(job.server);
        pump();
      });
    }
  }

  return {
    add: (job) => void queue.push(job),
    drop,
    pump,
    isAwaited: ({ server }) =>
      queue.some(
        (job) =>
          !job.isLater && !job.isHeldBack() && (job.server === server || !asked.has(job.server)),
      ),
  };
}
