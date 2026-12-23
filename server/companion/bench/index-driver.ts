// How the benchmark asks a companion for an index (QA-15): the small interface CMP-03a must fill.
// Until then a STUB does the work (stub/). It runs inside the real companion process, so what is
// measured holds the bundle, Fastify and the worker, and nothing of it is in the bundle: `--import`
// loads it beside, and the benchmark talks to it over the process's own channel.
//
// CMP-03a replaces `stubDriver` by one that uses the API (`POST /api/v1/index/builds`, its state, a
// first search) with no `nodeArgs`, and removes stub/.
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import config from '../rolldown.config.ts';
import type { Account, Companion } from './processes.ts';
import type { StubReply, StubRequest } from './stub/hook.ts';

export interface IndexDriver {
  /** Arguments for Node before the bundle. */
  readonly nodeArgs: readonly string[];
  /** Builds the account's index; resolves when its rows file is written and the worker has ended. */
  build(companion: Companion, account: Account): Promise<{ readonly rows: number }>;
  /** Makes that index the resident one, read from its rows file, in place of any other. */
  load(companion: Companion): Promise<{
    readonly rows: number;
    /** From the request to the index being usable, as the companion measures it. */
    readonly ms: number;
  }>;
  /** Removes what it left on the disk. */
  close(): void;
}

async function ask({ process }: Companion, request: StubRequest) {
  const over = new AbortController();
  try {
    process.send(request);
    const [reply] = (await Promise.race([
      once(process, 'message', over),
      once(process, 'exit', over).then(() => [{ error: 'the companion ended' }]),
    ])) as [StubReply];
    if ('error' in reply) throw new Error(`${request.op}: ${reply.error}`);
    return reply;
  } finally {
    over.abort();
  }
}

export async function stubDriver(): Promise<IndexDriver> {
  const dir = mkdtempSync(join(tmpdir(), 'salon-companion-memory-'));
  const source = (name: string) => fileURLToPath(new URL(`./stub/${name}.ts`, import.meta.url));
  // As the companion's own bundle: Node's type stripping would count in the measures.
  await build({
    ...config,
    input: { hook: source('hook'), 'build-worker': source('build-worker') },
    output: { dir, format: 'esm', entryFileNames: '[name].mjs' },
  });
  const file = join(dir, 'stub.rows.json.gz');
  return {
    nodeArgs: ['--import', join(dir, 'hook.mjs')],
    build: (companion, account) => ask(companion, { op: 'build', input: { ...account, file } }),
    load: (companion) => ask(companion, { op: 'load', file }),
    close() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
