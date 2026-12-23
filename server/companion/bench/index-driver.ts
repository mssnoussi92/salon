// How the benchmark has the companion build an index, over its API as a device does (QA-15; CMP-03a),
// and has the finished file made resident (resident.ts).
import { once } from 'node:events';
import { request } from 'node:http';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { IndexStatus } from '@salon/core/ports';
import { build } from 'rolldown';
import config from '../rolldown.config.ts';
import { LAN_CLIENT, LAN_HOST } from '../src/env.test-support.ts';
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

/** Resolves once the file is there and the build's worker has ended. */
export async function buildIndex(
  companion: Companion,
  account: Account,
): Promise<{ readonly indexId: string; readonly titles: number }> {
  const { baseUrl, username, password } = account;
  const secrets = { username, password };
  let status = await ask(companion, 'builds', { type: 'xtream', config: { baseUrl }, secrets });
  while (status.state === 'building') {
    await pause(ASK_EVERY_MS);
    status = await ask(companion, status.indexId);
  }
  const { indexId, state, error = 'no error', counts } = status;
  if (state !== 'ready' || counts === undefined) throw new Error(`the build: ${state}, ${error}`);
  return { indexId, titles: counts.live + counts.movie + counts.series };
}

/**
 * Writes resident.ts as the companion's own bundle, because Node's type stripping would count in the
 * measures. Gives the arguments for Node before the companion's bundle.
 */
export async function bundleResident(dir: string): Promise<readonly string[]> {
  const input = fileURLToPath(new URL('./resident.ts', import.meta.url));
  const file = join(dir, 'resident.mjs');
  await build({ ...config, input, output: { file, format: 'esm' } });
  return ['--import', file];
}

/** Opens this file in place of the one before. */
export async function openIndex({ process }: Companion, file: string) {
  const over = new AbortController();
  try {
    process.send(file);
    const [reply] = (await Promise.race([
      once(process, 'message', over),
      once(process, 'exit', over).then(() => [{ error: 'the companion ended' }]),
    ])) as [Opened];
    if ('error' in reply) throw new Error(`the index file: ${reply.error}`);
    return reply;
  } finally {
    over.abort();
  }
}
