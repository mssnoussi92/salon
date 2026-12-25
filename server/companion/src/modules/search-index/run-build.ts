// Runs a build in its worker, from the main thread (CMP-03a; DESIGN.md §6; ADR-0011 §1): its share of
// the memory, its time, and its end. To stop one it ends the worker (worker-end.ts), which closes the
// connection and frees the login at once: a message would wait until the list in hand is parsed.
import { rm } from 'node:fs/promises';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { appError } from '@salon/core/domain';
import type { Clock, Logger } from '@salon/core/ports';
import {
  HEAP_MB,
  type BuildEnd,
  type BuildStep,
  type StartBuild,
  type WorkerInput,
  type WorkerMessage,
} from './types.ts';
import { createEndSwitch, endWorker } from './worker-end.ts';

/** 03 §7.2: the whole build, whatever the provider does. */
export const BUILD_TIMEOUT_MS = 5 * 60_000;

/** Beside this file, from source as in the bundle (rolldown.config.ts). */
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './index-worker.ts' : './index-worker.mjs',
  import.meta.url,
);

export interface RunBuildDeps {
  readonly clock: Pick<Clock, 'after'>;
  /** The companion's own, which redacts again. */
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

const nothing = (): void => undefined;

export function createStartBuild({ clock, log }: RunBuildDeps): StartBuild {
  return (input, onStep) => {
    const { partFile } = input;
    // The unit's flag is for the main thread, whose heap has had its limit since the start. Left on,
    // it would replace the worker's own (docs/briefs/QA-15.md §8).
    setFlagsFromString('--max-old-space-size=0');
    const endSwitch = createEndSwitch();
    const worker = new Worker(WORKER, {
      workerData: { ...input, endSwitch } satisfies WorkerInput,
      resourceLimits: {
        maxOldGenerationSizeMb: HEAP_MB.old,
        maxYoungGenerationSizeMb: HEAP_MB.young,
      },
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
    });
    worker.stdout.resume();
    worker.stderr.resume();

    let isStopped = false;
    /** The last one heard: a worker that ends without a word was still in it. */
    let step: BuildStep = 'categories';
    const failure = (code: 'UNKNOWN' | 'PROVIDER_UNREACHABLE', details?: string): BuildEnd => {
      const op = step === 'categories' ? 'load-categories' : 'load-category';
      return { ok: false, error: appError(code, op, details === undefined ? {} : { details }) };
    };
    /** undefined until the worker says how it ended, or something ends it. */
    let end: BuildEnd | undefined;
    const cancelLimit = clock.after(BUILD_TIMEOUT_MS, () => {
      end = failure('PROVIDER_UNREACHABLE', 'timeout');
      endWorker(worker, endSwitch);
    });
    worker.on('message', (message: WorkerMessage) => {
      if (message.type === 'step') onStep((step = message.step));
      else if (message.type === 'log') log[message.level](message.message, message.fields);
      else end = message.end;
    });
    // A worker can throw anything, `null` too.
    worker.on('error', (error: NodeJS.ErrnoException | null) => {
      if (error?.code === 'ERR_WORKER_OUT_OF_MEMORY') end = failure('UNKNOWN', 'out-of-memory');
    });
    const ended = new Promise<BuildEnd | 'stopped'>((resolve) => {
      worker.once('exit', () => {
        cancelLimit();
        // Without a word it crashed, and its message, which may hold anything, isn't repeated.
        const result = isStopped ? 'stopped' : (end ?? failure('UNKNOWN'));
        if (result !== 'stopped' && result.ok) resolve(result);
        else
          void rm(partFile, { force: true })
            .catch(nothing)
            .then(() => {
              resolve(result);
            });
      });
    });
    return {
      ended,
      stop() {
        isStopped = true;
        endWorker(worker, endSwitch);
      },
    };
  };
}
