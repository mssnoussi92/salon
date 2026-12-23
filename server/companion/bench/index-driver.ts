// How the benchmark has the companion build an index, over its API as a device does (QA-15; CMP-03a),
// and has the finished file made resident (resident.ts).
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { IndexStatus } from '@salon/core/ports';
import { build } from 'rolldown';
import config from '../rolldown.config.ts';
import { LAN_CLIENT, LAN_HOST, STAGING_ENV } from '../src/test-support.ts';
import type { Account, Companion } from './processes.ts';
import type { Opened } from './resident.ts';

const ASK_EVERY_MS = 200;

/** Asks as Caddy passes a device's request on: a `GET`, or a `POST` with this body. */
async function ask({ port }: Companion, path: string, body?: object): Promise<IndexStatus> {
  const call = request({
    host: '127.0.0.1',
    port,
    path: `/api/v1/index/${path}`,
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: LAN_HOST,
      'x-forwarded-for': LAN_CLIENT,
      'content-type': 'application/json',
    },
  });
  call.end(body === undefined ? undefined : JSON.stringify(body));
  const [answer] = (await once(call, 'response')) as [NodeJS.ReadableStream];
  return (await json(answer)) as IndexStatus;
}

export interface BuiltIndex {
  readonly titles: number;
  readonly file: string;
}

/** Resolves once the file is there and the build's worker has ended. */
export async function buildIndex(companion: Companion, account: Account): Promise<BuiltIndex> {
  const { baseUrl, username, password } = account;
  const secrets = { username, password };
  let status = await ask(companion, 'builds', { type: 'xtream', config: { baseUrl }, secrets });
  while (status.state === 'building') {
    await pause(ASK_EVERY_MS);
    status = await ask(companion, status.indexId);
  }
  const { indexId, state, error = 'no error', counts } = status;
  if (state !== 'ready' || counts === undefined) throw new Error(`the build: ${state}, ${error}`);
  return {
    titles: counts.live + counts.movie + counts.series,
    file: join(STAGING_ENV.SALON_INDEX_DIR, `${indexId}.rows`),
  };
}

export interface Resident {
  /** Arguments for Node before the companion's bundle. */
  readonly nodeArgs: readonly string[];
  /** Opens this file in place of the one before; `ms` is what the companion measured. */
  open(
    companion: Companion,
    file: string,
  ): Promise<{ readonly titles: number; readonly ms: number }>;
  close(): void;
}

export async function residentIndex(): Promise<Resident> {
  const dir = mkdtempSync(join(tmpdir(), 'salon-companion-memory-'));
  const file = join(dir, 'resident.mjs');
  // As the companion's own bundle: Node's type stripping would count in the measures.
  const input = fileURLToPath(new URL('./resident.ts', import.meta.url));
  await build({ ...config, input, output: { file, format: 'esm' } });
  return {
    nodeArgs: ['--import', file],
    async open({ process }, path) {
      const over = new AbortController();
      try {
        process.send(path);
        const [reply] = (await Promise.race([
          once(process, 'message', over),
          once(process, 'exit', over).then(() => [{ error: 'the companion ended' }]),
        ])) as [Opened];
        if ('error' in reply) throw new Error(`the index file: ${reply.error}`);
        return reply;
      } finally {
        over.abort();
      }
    },
    close() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
