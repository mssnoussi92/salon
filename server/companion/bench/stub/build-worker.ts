// STUB of CMP-03a's index build (QA-15), in its own `worker_threads` worker as ADR-0011 §1 asks:
// the three full lists one after another through the Xtream source with role `server` (one
// `JSON.parse` of each whole answer), a compact row for each title, one gzip file. It leaves out
// what costs little memory: the category lists and their language tags, the index's identity, the
// outbound guard.
import { parentPort, workerData } from 'node:worker_threads';
import { createRequestScheduler } from '@salon/core/data';
import { CATALOGUE_KINDS, fail } from '@salon/core/domain';
import type { Clock, HttpTransport, Logger, SourceDeps } from '@salon/core/ports';
import { createXtreamProvider } from '@salon/core/sources/xtream';
import { rowOf, writeRows, type Row } from './rows.ts';

export interface BuildInput {
  readonly baseUrl: string;
  readonly username: string;
  readonly password: string;
  readonly file: string;
}

/**
 * The answer as one text, decoded while it is read, as the real transport must to stop at its size
 * limit (03 §7.2). `response.text()` holds all the bytes beside the text (docs/briefs/QA-15.md §8).
 */
async function textOf(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  const body: AsyncIterable<Uint8Array> | null = response.body;
  if (body === null) return text;
  for await (const chunk of body) text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

/** The server's transport as a stub. The scheduler retries every failure. */
const transport: HttpTransport = {
  kind: 'fetch',
  canSetRestrictedHeaders: true,
  async send({ url, timeoutMs, op }) {
    const unreachable = () => {
      throw fail('PROVIDER_UNREACHABLE', op);
    };
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) }).catch(
      unreachable,
    );
    return {
      status: response.status,
      finalUrl: response.url,
      text: () => textOf(response).catch(unreachable),
    };
  },
};

const clock: Clock = {
  now: Date.now,
  monotonic: () => performance.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => {
      clearTimeout(timer);
    };
  },
};
const ignore = () => undefined;
const log: Logger = { debug: ignore, info: ignore, warn: ignore, error: ignore };
// As the data runtime does (03 §3.3). A list keeps this thread busy for seconds, so the provider
// may close the idle connection meanwhile: the next request then needs the scheduler's retry.
const http = createRequestScheduler({ transport, clock, log });
const deps: SourceDeps = { http, clock, log, role: 'server' };

const { baseUrl, username, password, file } = workerData as BuildInput;
const source = createXtreamProvider({ config: { baseUrl }, secrets: { username, password } }, deps);
const rows: Row[] = [];
for (const kind of CATALOGUE_KINDS) {
  for await (const page of source.listAllItems?.(kind) ?? []) {
    for (const item of page) rows.push(rowOf(kind, item));
  }
}
await writeRows(file, rows);
parentPort?.postMessage(rows.length);
