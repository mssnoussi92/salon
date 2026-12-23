// STUB of CMP-03a's index module (QA-15): loaded into the companion's main thread with `--import`,
// it starts the build's worker and holds the one resident index, when the benchmark asks.
import { setFlagsFromString } from 'node:v8';
import { Worker, type ResourceLimits } from 'node:worker_threads';
import type { BuildInput } from './build-worker.ts';
import { readRows, type Row } from './rows.ts';

export type StubRequest =
  | { readonly op: 'build'; readonly input: BuildInput }
  | { readonly op: 'load'; readonly file: string };
export type StubReply = { readonly rows: number; readonly ms: number } | { readonly error: string };

/**
 * The build's own heap (ADR-0011 §1): with V8's defaults, 96 MB for the young generation among
 * them, the build peaks above 300 MB (docs/briefs/QA-15.md §8).
 */
const BUILD_LIMITS: ResourceLimits = { maxOldGenerationSizeMb: 150, maxYoungGenerationSizeMb: 24 };

let resident: readonly Row[] = [];

function build(input: BuildInput): Promise<number> {
  // Node: "If the command-line argument --max-old-space-size is set, it overrides this setting", and
  // the unit sets it, for the main thread: a runaway build would not stop at its own limit. The main
  // thread's heap has had its limit since the start; clearing the flag now gives the worker its own.
  setFlagsFromString('--max-old-space-size=0');
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./build-worker.mjs', import.meta.url), {
      workerData: input,
      resourceLimits: BUILD_LIMITS,
    });
    let rows = 0;
    worker.once('message', (count: number) => {
      rows = count;
    });
    worker.once('error', reject);
    worker.once('exit', () => {
      resolve(rows);
    });
  });
}

async function load(file: string): Promise<number> {
  resident = []; // at most one resident index (ADR-0011 §6)
  resident = await readRows(file);
  return resident.length;
}

async function answer(request: StubRequest): Promise<StubReply> {
  const from = performance.now();
  try {
    const rows = await (request.op === 'build' ? build(request.input) : load(request.file));
    return { rows, ms: performance.now() - from };
  } catch (error) {
    // The code, or the kind of error: a message could quote the account.
    const { code, name } = error as { code?: string; name?: string };
    return { error: code ?? name ?? 'failed' };
  }
}

process.on('message', (request: StubRequest) => {
  void answer(request).then((reply) => process.send?.(reply));
});
