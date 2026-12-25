// A build's worker as the release has it, for the tests that make many builds; run-build.test.ts starts
// it from source. From source each start reads the TypeScript of @salon/core again, 1.3 s of the
// processor's time against 0.2 s: on a busy machine three builds outlast a test (CHORE-FLAKE-17, 21).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkerOptions } from 'node:worker_threads';
import { build } from 'rolldown';
import { afterAll } from 'vitest';
import { workerConfig } from '../../../rolldown.config.ts';
import type * as Threads from 'node:worker_threads';

/** For `vi.mock` of `node:worker_threads`: any worker started is this one, bundled once for the file. */
export async function withReleaseWorker(real: typeof Threads): Promise<typeof Threads> {
  const release = mkdtempSync(join(tmpdir(), 'salon-index-worker-'));
  afterAll(() => {
    rmSync(release, { recursive: true, force: true });
  });
  const file = join(release, 'index-worker.mjs');
  await build({ ...workerConfig, output: { ...workerConfig.output, file } });
  class Bundled extends real.Worker {
    constructor(_source: string | URL, options?: WorkerOptions) {
      super(file, options);
    }
  }
  return { ...real, Worker: Bundled };
}
