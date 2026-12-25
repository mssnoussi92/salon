// The data worker in a real Chromium (CORE-07c; 04 §6.1 browser mode; on the desktop, GA-1's
// check: a dedicated worker with IndexedDB inside it). The real entry (data-worker.ts), with
// platform-web's fetch transport and web Clock (CORE-04d), against QA-02's mock provider, started
// by the platform-web project's global setup. Vite serves the entry as a module worker here; the
// build makes it a classic one (04 §1.5 B3), which `pnpm build:check` and the Chromium 79
// self-test cover. Placeholders only: the mock's account is USER / PASS on a loopback address.
import { createLogger, type AppLogger } from '@salon/core/app';
import type { OpenSessionRequest } from '@salon/core/data';
import {
  AppFailure,
  accountIdFromBytes,
  libraryKeyOf,
  sourceKeyOf,
  type AppError,
} from '@salon/core/domain';
import { MB } from '@salon/core/ports';
import { connectDataWorker } from '@salon/core/worker';
import { afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A mock provider's base URL per suite (`http://127.0.0.1:<port>`). */
    mockProviders: Readonly<Record<string, string>>;
  }
}

const ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(12));
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const LIMITS = { maxCategoryBytes: 32 * MB };
/** OD-08's starting TV limit (START_MAX_CATEGORY_BYTES.tv), below the mock's 6 MB huge category. */
const TV_LIMITS = { maxCategoryBytes: 4 * MB };
const LIVE_CATEGORY = '9101';
/** QA-04's `HUGE_CATEGORY_ID` (`XTREAM_IDS.hugeVodCategory`): above every profile's limit. */
const HUGE_CATEGORY = '1999';

function mockUrl(): string {
  const url = inject('mockProviders')['data-worker'];
  if (url === undefined) throw new Error('no mock provider for the data-worker suite');
  return url;
}

function session(baseUrl: string): OpenSessionRequest {
  return {
    accountId: ACCOUNT,
    libraryKey: LIBRARY,
    sourceType: 'xtream',
    config: { baseUrl },
    secrets: { username: 'USER', password: 'PASS' },
  };
}

const workers: Worker[] = [];
afterEach(() => {
  for (const worker of workers.splice(0)) worker.terminate();
});

/** The real entry, as main.ts starts it (but as a module worker: see the header). */
function realWorker(): Worker {
  const worker = new Worker(new URL('./data-worker.ts', import.meta.url), { type: 'module' });
  workers.push(worker);
  return worker;
}

const mainLogger = (): AppLogger =>
  createLogger({ thread: 'main', clock: { now: () => Date.now() } });

/** The rejection of `promise`, which must be an AppFailure. */
async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(caught).toBeInstanceOf(AppFailure);
  return (caught as AppFailure).error;
}

/** Deletes `salon-cache`, so every run starts from an empty cache. */
function deleteCache(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('salon-cache');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error('salon-cache could not be deleted'));
  });
}

/** The provider calls the mock answered, in order (never a URL: the mock logs none). */
async function mockCalls(url: string): Promise<string[]> {
  const state = (await (await fetch(`${url}/__mock/state`)).json()) as {
    readonly requests: readonly { readonly call: string }[];
  };
  return state.requests.map((request) => request.call);
}

beforeAll(deleteCache);

// Each test counts its own provider calls.
beforeEach(async () => {
  await fetch(`${mockUrl()}/__mock/reset`, { method: 'POST', body: '{}' });
});

describe('the data worker in Chromium', () => {
  it('the real entry boots, checks the account and builds a stream URL with no request', async () => {
    const url = mockUrl();
    const log = mainLogger();
    const client = connectDataWorker(realWorker(), { limits: LIMITS, log });
    await expect(client.openSession(session(url))).resolves.toMatchObject({
      kinds: ['live', 'movie', 'series'],
    });
    await expect(client.checkAccount(ACCOUNT)).resolves.toMatchObject({ state: 'active' });
    const source = await client.resolvePlayback(
      ACCOUNT,
      { kind: 'movie', id: '92001', container: 'mp4' },
      { liveFormat: 'm3u8' },
    );
    expect(source).toMatchObject({ mode: 'vod', container: 'mp4' });
    expect(source.url).toBe(`${url}/movie/USER/PASS/92001.mp4`);
    await client.closeSession(ACCOUNT);
    expect(await failureOf(client.checkAccount(ACCOUNT))).toEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
    // The account check only: the stream URL is built without a network call (ADR-0008 §4).
    expect(await mockCalls(url)).toEqual(['account']);
    // The worker's entries reached the main logger, redacted on both sides.
    const fromWorker = log.entries().filter((entry) => entry.thread === 'worker');
    expect(fromWorker.map((entry) => entry.message)).toContain('data session opened');
    expect(JSON.stringify(log.entries())).not.toContain('PASS');
  });

  it('loads a category from the mock provider, then serves it from salon-cache', async () => {
    const url = mockUrl();
    const log = mainLogger();
    const first = connectDataWorker(realWorker(), { limits: LIMITS, log });
    await first.openSession(session(url));
    const categories = await first.catalogue(ACCOUNT).categories('live');
    expect(categories.origin).toBe('network');
    expect(categories.data.map((category) => category.id)).toContain(LIVE_CATEGORY);
    // The part that loads with the first list has read each name (US-72).
    for (const { about } of categories.data) expect(about?.themes).not.toHaveLength(0);
    const channels = await first.catalogue(ACCOUNT).items('live', LIVE_CATEGORY);
    expect(channels.origin).toBe('network');
    expect(channels.data.length).toBeGreaterThan(0);
    expect(JSON.stringify(channels.data)).not.toContain('PASS');
    first.close();

    // Another worker, as after a reload: the same lists from IndexedDB, no request.
    const second = connectDataWorker(realWorker(), { limits: LIMITS, log });
    await second.openSession(session(url));
    await expect(second.catalogue(ACCOUNT).categories('live')).resolves.toMatchObject({
      origin: 'cache',
      data: categories.data,
    });
    await expect(second.catalogue(ACCOUNT).items('live', LIVE_CATEGORY)).resolves.toMatchObject({
      origin: 'cache',
      data: channels.data,
    });
    expect(await mockCalls(url)).toEqual(['get_live_categories', 'get_live_streams']);
    expect(JSON.stringify(log.entries())).not.toContain('PASS');
  });

  it('a category above the profile’s limit fails CATEGORY_TOO_LARGE, then at once', async () => {
    const url = mockUrl();
    const client = connectDataWorker(realWorker(), { limits: TV_LIMITS });
    await client.openSession(session(url));
    const error = await failureOf(client.catalogue(ACCOUNT).items('movie', HUGE_CATEGORY));
    expect([error.code, error.op]).toEqual(['CATEGORY_TOO_LARGE', 'load-category']);
    expect(error.approxBytes).toBeGreaterThan(TV_LIMITS.maxCategoryBytes);
    // The oversize marker refuses the next visit at once, with no request (ADR-0004 §7).
    const again = await failureOf(client.catalogue(ACCOUNT).items('movie', HUGE_CATEGORY));
    expect(again.code).toBe('CATEGORY_TOO_LARGE');
    expect(await mockCalls(url)).toEqual(['get_vod_streams']);
  });

  it('a worker that can’t load closes the client: its calls reject with UNKNOWN', async () => {
    const worker = new Worker('/no-such-data-worker.js');
    workers.push(worker);
    const onFailed = vi.fn();
    const client = connectDataWorker(worker, { limits: LIMITS, onFailed });
    expect(await failureOf(client.openSession(session('http://provider.example:8080')))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
    });
    expect(onFailed).toHaveBeenCalledTimes(1);
  });
});
