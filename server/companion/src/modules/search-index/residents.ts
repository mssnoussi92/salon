// The indexes in memory (CMP-03b; ADR-0011 §6; DESIGN.md §12). A household searches all its accounts
// together, a request for each, so several indexes stay: as many as fit in one budget, and the one
// unused for longest goes first.
//
// A page of titles and the rail need no words, which are most of an index (CMP-08). So an index that
// only they ask for is opened without them, and one that has them loses them before any index goes:
// about twenty accounts asked together then stay, and none is opened again for each question.
//
// One request at a time. Five accounts asked together would open five files together, and a build on
// staging leaves room for one.
import type { IndexId, Result } from '@salon/core/domain';
import type { Logger } from '@salon/core/ports';
import { collectGarbage, giveMemoryBack } from './collect-garbage.ts';
import {
  indexFileOf,
  openIndexFile,
  openTitles,
  type OpenIndex,
  type TitlesIndex,
} from './index-file.ts';
import type { FileProblem, IndexFile, IndexFiles, ReadProblem } from './types.ts';

const MB = 1024 * 1024;
/**
 * What the indexes that stay may hold together, as `OpenIndex.bytes` counts it. The process grows by
 * more: a search leaves unzipped blocks behind, which Node collects when it sees fit. With this much,
 * it stays under the 100 MB of ADR-0011 §6 (the benchmark fills it and measures). Five large accounts
 * have to fit with their words: with four of them kept, searching the five in turn opens a file each
 * time (AM-80).
 */
export const RESIDENT_BYTES = 50 * MB;

export interface ResidentsDeps {
  readonly dir: string;
  readonly files: Pick<IndexFiles, 'get' | 'lost'>;
  /** Asked before a file is opened: a build runs, and this instance has no room for two indexes. */
  readonly isOnlyOneAllowed: () => boolean;
  readonly log: Pick<Logger, 'info' | 'warn'>;
  readonly budgetBytes?: number;
}

/** What an index is asked for, and what it is then. */
export interface IndexFor {
  readonly titles: TitlesIndex;
  readonly search: OpenIndex;
}

export interface Residents {
  /**
   * Lets `work` read an index, opened first unless it is in memory. undefined: there is none, or none
   * that can be read any more, and a build gives a new one. `work` starts again when the file was
   * written again under it.
   */
  use<For extends keyof IndexFor, T>(
    indexId: IndexId,
    what: For,
    work: (index: IndexFor[For]) => Promise<Result<T, ReadProblem>>,
  ): Promise<T | undefined>;
  /** Lets them all go, and has their memory back when it returns. */
  clear(): void;
  count(): number;
  bytes(): number;
}

const hasWords = (index: TitlesIndex): index is OpenIndex => 'search' in index;

export function createResidents(deps: ResidentsDeps): Residents {
  const { dir, files, isOnlyOneAllowed, log, budgetBytes = RESIDENT_BYTES } = deps;
  /** The longest unused first; each with the writing of the file that it was opened from. */
  const held = new Map<IndexId, { readonly index: TitlesIndex; readonly file: IndexFile }>();
  let lastTurn: Promise<unknown> = Promise.resolve();

  const bytes = (): number => {
    let all = 0;
    for (const { index } of held.values()) all += index.bytes;
    return all;
  };

  const clear = (): void => {
    if (held.size === 0) return;
    held.clear();
    // Left to itself, Node keeps them for the whole of a build: the main thread does nothing then. And
    // the system has to have it back, for the build.
    giveMemoryBack();
  };

  /** First the words go, those of the longest unused index first; then the indexes. */
  const makeRoomFor = (needed: number): void => {
    const isEnough = (): boolean => bytes() + needed <= budgetBytes;
    for (const [indexId, { index, file }] of held) {
      if (isEnough()) return;
      if (hasWords(index)) held.set(indexId, { index: index.titles, file });
    }
    for (const indexId of held.keys()) {
      if (isEnough()) return;
      held.delete(indexId);
    }
  };

  async function read<For extends keyof IndexFor, T>(
    indexId: IndexId,
    what: For,
    work: (index: IndexFor[For]) => Promise<Result<T, ReadProblem>>,
  ): Promise<T | undefined> {
    const file = files.get(indexId);
    const before = held.get(indexId);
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

    /** By a build or a stretch, which take seconds: with the one that stands there now. */
    const again = (): Promise<T | undefined> => {
      held.delete(indexId);
      return read(indexId, what, work);
    };

    // A build since then has put another file in its place, or a stretch has written it again: also one
    // that had no fact to put in, only the two lists of the rail (CMP-08), so no date says it.
    let index = before?.file === file ? before.index : undefined;
    if (index === undefined || (what === 'search' && !hasWords(index))) {
      if (isOnlyOneAllowed()) clear();
      const from = performance.now();
      const path = indexFileOf(dir, indexId);
      const opened = what === 'search' ? await openIndexFile(path, index) : await openTitles(path);
      if (!opened.ok) return opened.error === 'replaced' ? again() : failed(opened.error);
      index = opened.value;
      makeRoomFor(index.bytes);
      // Left to itself, Node keeps what an opening leaves until its heap grows.
      collectGarbage();
      const ms = Math.round(performance.now() - from);
      log.info('index opened', { ...line, for: what, ms, bytes: index.bytes });
    }
    // The last one, so the last to go. One that is over the budget alone stays, alone.
    held.set(indexId, { index, file });
    const done = await work(index as IndexFor[For]);
    if (done.ok) return done.value;
    return done.error === 'replaced' ? again() : failed(done.error);
  }

  return {
    use(indexId, what, work) {
      const turn = lastTurn.then(() => read(indexId, what, work));
      lastTurn = turn.catch(() => undefined);
      return turn;
    },
    clear,
    count: () => held.size,
    bytes,
  };
}
