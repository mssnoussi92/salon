// The indexes in memory (CMP-03b; ADR-0011 §6; DESIGN.md §12). A household searches all its accounts
// together, a request for each, so several indexes stay: as many as fit in one budget, and the one
// unused for longest goes first.
//
// One request at a time. Five accounts asked together would open five files together, and a build on
// staging leaves room for one.
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { IndexId, Result } from '@salon/core/domain';
import type { Logger } from '@salon/core/ports';
import { indexFileOf, openIndexFile, type OpenIndex } from './index-file.ts';
import type { FileProblem, IndexFiles } from './types.ts';

const MB = 1024 * 1024;
/**
 * What the indexes that stay may hold together, as `OpenIndex.bytes` counts it. The process grows by
 * more: a search leaves unzipped blocks behind, which Node collects when it sees fit. With this much,
 * it stays under the 100 MB of ADR-0011 §6 (the benchmark fills it and measures).
 */
export const RESIDENT_BYTES = 48 * MB;

export interface ResidentsDeps {
  readonly dir: string;
  readonly files: Pick<IndexFiles, 'get' | 'lost'>;
  /** Asked before a file is opened: a build runs, and this instance has no room for two indexes. */
  readonly isOnlyOneAllowed: () => boolean;
  readonly log: Pick<Logger, 'info' | 'warn'>;
  readonly budgetBytes?: number;
}

export interface Residents {
  /**
   * Lets `work` read an index, opened first unless it is in memory. undefined: there is none, or none
   * that can be read any more, and a build gives a new one.
   */
  use<T>(
    indexId: IndexId,
    work: (index: OpenIndex) => Promise<Result<T, FileProblem>>,
  ): Promise<T | undefined>;
  /** Lets them all go, and has their memory back when it returns. */
  clear(): void;
  count(): number;
  bytes(): number;
}

/**
 * Collects what nothing holds any more, now. Left to itself, Node keeps what an opening leaves until
 * its heap grows, and dropped indexes for the whole of a build: the main thread does nothing then.
 */
function collectGarbage(): void {
  // Node's way in is a flag of the process: a context made while it is on has the function.
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  setFlagsFromString('--no-expose-gc');
  collect();
}

export function createResidents(deps: ResidentsDeps): Residents {
  const { dir, files, isOnlyOneAllowed, log, budgetBytes = RESIDENT_BYTES } = deps;
  /** The longest unused first. */
  const held = new Map<IndexId, OpenIndex>();
  let lastTurn: Promise<unknown> = Promise.resolve();

  const bytes = (): number => {
    let all = 0;
    for (const index of held.values()) all += index.bytes;
    return all;
  };

  const clear = (): void => {
    if (held.size === 0) return;
    held.clear();
    collectGarbage();
  };

  async function read<T>(
    indexId: IndexId,
    work: (index: OpenIndex) => Promise<Result<T, FileProblem>>,
  ): Promise<T | undefined> {
    const file = files.get(indexId);
    let index = held.get(indexId);
    held.delete(indexId);
    if (file === undefined) return undefined;

    const line = { index: indexId.slice(0, 8) };
    const failed = async (problem: FileProblem): Promise<undefined> => {
      held.delete(indexId);
      log.warn('index file lost', { ...line, problem });
      // Unless a build has just replaced it: the next search finds that one.
      if (files.get(indexId) === file) await files.lost(indexId, problem);
      return undefined;
    };

    // A build since then has put another file in its place.
    if (index?.header.builtAt !== file.builtAt) {
      if (isOnlyOneAllowed()) clear();
      const from = performance.now();
      const opened = await openIndexFile(indexFileOf(dir, indexId));
      if (!opened.ok) return failed(opened.error);
      index = opened.value;
      for (const [oldest] of held) {
        if (bytes() + index.bytes <= budgetBytes) break;
        held.delete(oldest);
      }
      collectGarbage();
      const ms = Math.round(performance.now() - from);
      log.info('index opened', { ...line, ms, bytes: index.bytes });
    }
    // The last one, so the last to go. One that is over the budget alone stays, alone.
    held.set(indexId, index);
    const done = await work(index);
    return done.ok ? done.value : failed(done.error);
  }

  return {
    use(indexId, work) {
      const turn = lastTurn.then(() => read(indexId, work));
      lastTurn = turn.catch(() => undefined);
      return turn;
    },
    clear,
    count: () => held.size,
    bytes,
  };
}
