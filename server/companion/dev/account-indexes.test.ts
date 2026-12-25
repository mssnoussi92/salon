// The device's side of the index builds on the real companion (CORE-16, the indexes): the service of
// @salon/core/app behind `pnpm companion:dev`, on loopback, with the mock provider's three accounts.
// What needs five minutes, or a lost answer, is tested on a stand-in with its own clock
// (packages/core/src/app/search/account-indexes.test.ts). Placeholders and invented names only.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAccountIndexes,
  createCompanionClient,
  createIndexCalls,
  writable,
  type AccountIndexes,
  type AccountView,
  type SearchLimits,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type Account,
  type AccountId,
  type SourceSecrets,
} from '@salon/core/domain';
import type { HttpTransport, LogFields, Logger, PlaybackState } from '@salon/core/ports';
import { startMockAccounts, type MockProvider } from '@salon/test-fixtures/mock-provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/modules/search-index/clock.ts';
import { startDev, type DevServer } from './dev.ts';

/** Three builds one after another, in every test here: from source they outlast it on a busy machine. */
vi.mock(import('node:worker_threads'), async (original) => {
  const { withReleaseWorker } =
    await import('../src/modules/search-index/release-worker.test-support.ts');
  return withReleaseWorker(await original());
});

vi.setConfig({ testTimeout: 120_000 });
/** Until it is so: the time only ends a hang. */
const SOON = { timeout: 50_000, interval: 20 };
/** The companion answers a device 300 times a minute: at 50 ms, a busy machine used them up. */
const ASK_MS = 200;
const PLAYING: PlaybackState = { s: 'releasing', reason: 'zap' };

const undo: (() => unknown)[] = [];
/** The companion's own lines about builds, over its restarts. */
const lines: Record<string, unknown>[] = [];
let dir: string;
let mocks: MockProvider[];
let dev: DevServer;

const serve = (port = 0): Promise<DevServer> =>
  startDev({
    port,
    dir,
    companion: true,
    log: {
      write: (line: string) => {
        const said = JSON.parse(line) as Record<string, unknown>;
        if (said.module === 'index') lines.push(said);
        return true;
      },
    },
  });

beforeEach(async () => {
  lines.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'salon-indexes-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Salon</title>');
  undo.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  mocks = await startMockAccounts(['a', 'b', 'c']);
  for (const mock of mocks) undo.push(() => mock.close());
  dev = await serve();
  undo.push(() => dev.close());
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

/** The browser's: any status is an answer, everything else is a failure without one. */
const http: Pick<HttpTransport, 'send'> = {
  async send({ url, method = 'GET', headers = {}, body = null, timeoutMs, op }) {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const answer = await fetch(url, { method, headers, body, signal });
      const text = await answer.text();
      const wait = answer.headers.get('retry-after');
      return {
        status: answer.status,
        finalUrl: url,
        ...(wait === null ? {} : { retryAfterMs: Number(wait) * 1_000 }),
        text: () => Promise.resolve(text),
      };
    } catch {
      throw fail('PROVIDER_UNREACHABLE', op);
    }
  },
};

const accountOf = (mock: MockProvider, n: number): Account => {
  const sourceKey = sourceKeyOf('xtream', { scheme: 'http', host: '127.0.0.1', port: mock.port });
  const status = { state: 'active', checkedAt: 0 } as const;
  return {
    id: accountIdFromBytes(new Uint8Array(16).fill(n)),
    sourceType: 'xtream',
    nickname: `Example ${String(n)}`,
    config: { baseUrl: mock.url },
    sourceKey,
    libraryKey: libraryKeyOf(sourceKey),
    order: n,
    isActive: n === 0,
    status,
    createdAt: 0,
    updatedAt: 0,
  };
};
const viewOf = ({ id, sourceType, nickname, order, isActive, status }: Account): AccountView => ({
  ...{ id, sourceType, nickname, order, isActive, status },
  maskedHost: '',
  countdown: { band: 'never', minutesLeft: null },
  checkError: null,
  checking: false,
});

/** A device with the three accounts. The numbers it isn't given are the app's. */
async function device(limits: Partial<SearchLimits> = {}) {
  const baseUrl = `${dev.origins[0]}/api/v1`;
  const records = new Map<AccountId, Account>();
  const logins = new Map<AccountId, SourceSecrets>();
  for (const [n, mock] of mocks.entries()) {
    const account = accountOf(mock, n);
    records.set(account.id, account);
    logins.set(account.id, mock.credentials);
  }
  const ids = [...records.keys()];
  const said: string[] = [];
  const note = (message: string, fields?: LogFields): void => {
    said.push(`${message} ${JSON.stringify(fields)}`);
  };
  const log: Logger = { debug: note, info: note, warn: note, error: note };
  const client = createCompanionClient({
    http: { kind: 'fetch', canSetRestrictedHeaders: false, ...http },
    baseUrl,
    log,
  });
  await client.start();
  const playback = writable<PlaybackState>({ s: 'idle' });
  const indexes: AccountIndexes = createAccountIndexes({
    index: createIndexCalls({ http, baseUrl }),
    capabilities: client.capabilities,
    askCapabilities: () => client.start(),
    accounts: writable([...records.values()].map(viewOf)),
    account: (id) => records.get(id),
    keep: (id, ref) => {
      const next: { -readonly [K in keyof Account]: Account[K] } = {
        ...(records.get(id) as Account),
      };
      if (ref === null) delete next.indexRef;
      else next.indexRef = ref;
      records.set(id, next);
      return Promise.resolve();
    },
    secrets: { get: (id) => Promise.resolve(logins.get(id)) },
    playback,
    clock: systemClock,
    log,
    limits: { pollMs: ASK_MS, ...limits },
  });
  undo.push(() => {
    indexes.dispose();
  });
  const phases = (): string[] => indexes.plan.get().map(({ phase }) => phase.at);
  return { indexes, ids, playback, said, phases };
}

/** `started`, `ready`, `stopped` or the error of each build, in the companion's own words. */
const builds = (): string[] =>
  lines
    .filter(({ msg }) => msg === 'index build started' || msg === 'index build ended')
    .map(({ msg, ok, stopped, code }) => {
      if (msg === 'index build started') return 'started';
      return ok === true ? 'ready' : stopped === true ? 'stopped' : String(code);
    });
const noneRuns = (): Promise<void> =>
  expect
    .poll(
      async () => {
        const health = await fetch(`${dev.origins[0]}/api/v1/health`);
        return ((await health.json()) as { counts?: { indexBuilds: number } }).counts?.indexBuilds;
      },
      { ...SOON, interval: ASK_MS },
    )
    .toBe(0);
/** The films of account `n` are on their way for so long. */
const slowFilms = (n: number, latencyMs: number, times = 1): void => {
  mocks[n]?.use('ok', { route: 'get_vod_streams', latencyMs, times });
};
/** The first account's build waits for them, and the device knows. */
const readsFilms = (indexes: AccountIndexes): Promise<void> =>
  expect
    .poll(() => indexes.plan.get()[0]?.phase, SOON)
    .toMatchObject({ at: 'running', step: 'movie' });
const asked = (n: number): number => mocks[n]?.counters().apiRequests ?? 0;

describe('the accounts’ indexes on the real companion', () => {
  it('three builds, one after another, and nothing asked the next time Search opens', async () => {
    for (const n of [0, 1, 2]) slowFilms(n, 300);
    const { indexes, ids, phases, said } = await device();
    expect(lines).toEqual([]);
    indexes.follow(ids);
    await expect.poll(phases, SOON).toEqual(['running', 'waiting', 'waiting']);
    expect([asked(1), asked(2)]).toEqual([0, 0]);
    await expect.poll(phases, SOON).toEqual(['rest', 'rest', 'rest']);
    expect(builds()).toEqual(['started', 'ready', 'started', 'ready', 'started', 'ready']);
    const kept = ids.map((id) => indexes.refOf(id));
    expect(new Set(kept.map((ref) => ref?.indexId)).size).toBe(3);
    expect(kept.every((ref) => Date.now() - (ref?.builtAt ?? 0) < 60_000)).toBe(true);
    // Whole lists, asked by the server; no stream.
    expect(mocks.map((mock) => mock.counters().streamRequests)).toEqual([0, 0, 0]);
    indexes.leave();
    indexes.follow(ids);
    expect(phases()).toEqual(['rest', 'rest', 'rest']);
    // What the device logs says nothing of whose they are.
    const ofTheirs = [...kept.map((ref) => ref?.indexId ?? '?'), '127.0.0.1', 'USER', 'PASS'];
    expect(ofTheirs.filter((one) => said.join('\n').includes(one))).toEqual([]);
  });

  it('one refused by its provider: the next one is asked, and it isn’t asked again', async () => {
    mocks[0]?.use('refused-login', { route: 'api' });
    const { indexes, ids, phases } = await device();
    indexes.follow(ids);
    await expect.poll(phases, SOON).toEqual(['gave-up', 'rest', 'rest']);
    expect(indexes.plan.get()[0]?.phase).toEqual({ at: 'gave-up', error: 'AUTH_REFUSED' });
    expect(indexes.refOf(ids[0] as AccountId)).toBeNull();
    const before = asked(0);
    indexes.follow(ids);
    expect(phases()).toEqual(['gave-up', 'rest', 'rest']);
    // Opened again within the companion's five minutes: it says the same, and asks nobody.
    indexes.leave();
    indexes.follow(ids);
    await expect.poll(phases, SOON).toEqual(['gave-up', 'rest', 'rest']);
    expect(asked(0)).toBe(before);
    expect(builds()).toEqual(['started', 'AUTH_REFUSED', 'started', 'ready', 'started', 'ready']);
  });

  it('a film starts in the middle of a build: it is stopped, and the others wait for the film', async () => {
    slowFilms(0, 60_000);
    const { indexes, ids, phases, playback } = await device();
    indexes.follow(ids);
    await readsFilms(indexes);
    playback.set(PLAYING);
    expect(phases()).toEqual(['waiting', 'waiting', 'waiting']);
    await noneRuns();
    expect(builds()).toEqual(['started', 'stopped']);
    expect([asked(1), asked(2)]).toEqual([0, 0]);
    playback.set({ s: 'idle' });
    await expect.poll(phases, SOON).toEqual(['waiting', 'rest', 'rest']);
    expect(builds()).toEqual(['started', 'stopped', 'started', 'ready', 'started', 'ready']);
  });

  it('a film starts while `ensure` is in the air: its answer stops the build', async () => {
    slowFilms(0, 60_000);
    const { indexes, ids, phases, playback } = await device();
    const seen: (string | undefined)[] = [];
    indexes.plan.subscribe(([one]) => seen.push(one?.phase.at));
    indexes.follow(ids);
    // The login is read and the request leaves; no answer can come before this turn has ended.
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    playback.set(PLAYING);
    await expect.poll(builds, SOON).toEqual(['started', 'stopped']);
    await noneRuns();
    expect(seen).not.toContain('running');
    expect(phases()).toEqual(['waiting', 'waiting', 'waiting']);
  });

  it('a build that ended while Search was closed is there after a film, and no other is made', async () => {
    slowFilms(0, 2_000);
    const { indexes, ids, phases, playback } = await device();
    indexes.follow(ids.slice(0, 1));
    await readsFilms(indexes);
    indexes.leave();
    await expect.poll(builds, SOON).toEqual(['started', 'ready']);
    expect(indexes.refOf(ids[0] as AccountId)).toBeNull();
    // Nobody has told this device that it is over: `cancel` goes, and changes nothing.
    playback.set(PLAYING);
    playback.set({ s: 'idle' });
    indexes.follow(ids.slice(0, 1));
    await expect.poll(phases, SOON).toEqual(['rest']);
    expect(indexes.refOf(ids[0] as AccountId)).not.toBeNull();
    expect(builds()).toEqual(['started', 'ready']);
  });

  it('the companion is gone in the middle, then back: it is asked once more', async () => {
    slowFilms(0, 60_000);
    const { indexes, ids, phases } = await device();
    indexes.follow(ids.slice(0, 1));
    await readsFilms(indexes);
    const port = Number(new URL(dev.origins[0]).port);
    await dev.close();
    expect(builds()).toEqual(['started', 'stopped']);
    await new Promise((done) => setTimeout(done, 300));
    expect(phases()).toEqual(['running']);
    dev = await serve(port);
    await expect.poll(phases, SOON).toEqual(['rest']);
    expect(builds()).toEqual(['started', 'stopped', 'started', 'ready']);
    expect(indexes.refOf(ids[0] as AccountId)).not.toBeNull();
  });

  it('the companion is gone for good: the device stops asking, and nobody else is asked for', async () => {
    slowFilms(0, 60_000);
    const { indexes, ids, phases } = await device({ longestBuildMs: 2_000 });
    indexes.follow(ids);
    await expect.poll(phases, SOON).toEqual(['running', 'waiting', 'waiting']);
    await dev.close();
    await expect.poll(phases, SOON).toEqual(['gave-up', 'gave-up', 'gave-up']);
  });
});
