// Runs a stretch in its worker, from the main thread (CMP-06; docs/briefs/CMP-06.md §5): its share of
// the memory, the files that it writes again, and its end. A stop is a message, so that the cache is
// saved; a worker that doesn't answer in time is ended (search-index/worker-end.ts).
import type { IndexId } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { startBounded } from '../search-index/bounded-worker.ts';
import type { FileProblem, IndexFiles } from '../search-index/types.ts';
import { createEndSwitch, endWorker, type EndSwitch } from '../search-index/worker-end.ts';
import type { FilledFile, StretchEnd, StretchOrder } from './stretch.ts';

/**
 * Beside the indexes in memory, and never beside a build (ADR-0011 §6). V8 rounds the young part: 16
 * would be 24, so above the limit that the worker looks for, and no stretch would run.
 */
export const STRETCH_HEAP_MB = { old: 80, young: 24 } as const;

/** The companion has 4 s to stop, and a build waits for this too. */
export const STOP_MS = 3_000;

/** `workerData`: the only copy of the key that stays, and it ends with the worker. */
export interface StretchInput extends StretchOrder {
  readonly token?: string | undefined;
  readonly endSwitch: EndSwitch;
}
export type ToStretch = 'stop' | 'kept';
export type FromStretch =
  | { readonly type: 'unbounded' }
  | { readonly type: 'filled'; readonly file: FilledFile }
  | { readonly type: 'problem'; readonly indexId: IndexId; readonly problem: FileProblem }
  | { readonly type: 'end'; readonly end: StretchEnd };

/** It ended without a word, or its heap had no limit and it did nothing. */
export type BrokenOff = 'broken-off' | 'heap-limit';

export interface RunningStretch {
  /** Settles once the worker is gone, and the files are in their places. Never rejects. */
  readonly ended: Promise<StretchEnd | BrokenOff>;
  readonly stop: () => void;
}
/** This file's in the companion; a fake in the tests of the passes. */
export type StartStretch = (input: Omit<StretchInput, 'endSwitch'>) => RunningStretch;

/** Beside the server's bundle, or this file. */
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './tmdb-worker.ts' : './tmdb-worker.mjs',
  import.meta.url,
);

const nothing = (): void => undefined;

export function createStartStretch({
  clock,
  files,
  worker: file = WORKER,
}: {
  readonly clock: Pick<Clock, 'after'>;
  readonly files: Pick<IndexFiles, 'fill' | 'lost'>;
  /** A test's, whose client asks a server of its own. */
  readonly worker?: URL;
}): StartStretch {
  return (input) => {
    const endSwitch = createEndSwitch();
    const worker = startBounded(
      file,
      { ...input, endSwitch } satisfies StretchInput,
      STRETCH_HEAP_MB,
    );
    const tell = (message: ToStretch): void => {
      worker.postMessage(message);
    };
    let end: StretchEnd | BrokenOff = 'broken-off';
    let cancel = nothing;
    /** One after another: the last one is over when the worker's end is told. */
    let atWork: Promise<void> = Promise.resolve();
    worker.on('message', (message: FromStretch) => {
      if (message.type === 'end') end = message.end;
      else if (message.type === 'unbounded') end = 'heap-limit';
      else if (message.type === 'problem') {
        const { indexId, problem } = message;
        // What the disk refuses may be good. The searches say it, if it stays so.
        if (problem !== 'unreadable') atWork = atWork.then(() => files.lost(indexId, problem));
      } else {
        const { indexId, ...filled } = message.file;
        atWork = atWork
          .then(() => files.fill(indexId, filled))
          .catch(nothing)
          .then(() => {
            tell('kept');
          });
      }
      atWork = atWork.catch(nothing);
    });
    // It may be anything: `ended` says that it broke off, and repeats nothing of it.
    worker.on('error', nothing);
    const ended = new Promise<StretchEnd | BrokenOff>((resolve) => {
      worker.once('exit', () => {
        cancel();
        void atWork.then(() => {
          resolve(end);
        });
      });
    });
    return {
      ended,
      stop() {
        tell('stop');
        cancel();
        cancel = clock.after(STOP_MS, () => {
          endWorker(worker, endSwitch);
        });
      },
    };
  };
}
