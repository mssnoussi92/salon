// One build at a time, and the rules that need days, a refusal or a full disk (CMP-03a; DESIGN.md §3,
// §9 to §11; M5, M7, M13, M19, M20). The worker and the folder are the test's
// own; the real ones are in module.test.ts. Only the timers and the date are fake. Invented names.
import { BlockList } from 'node:net';
import { appError, type AppError, type IndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLEAN_EVERY_MS, createIndexBuilds } from './builds.ts';
import { RULES } from './rows.ts';
import { REST_MS, REUSE_MS } from './rules.ts';
import { DAY_MS } from './server-days.ts';
import type {
  BuildEnd,
  BuildInput,
  BuildRequest,
  BuildStep,
  IndexAnswer,
  IndexBuilds,
  IndexFile,
  IndexFiles,
  ServerDays,
} from './types.ts';

const NOW = 1_798_000_000_000;
const DAY = 24 * 60 * 60_000;
const COUNTS = { live: 1, movie: 2, series: 3 };
const rule = { ownNetworks: [new BlockList()], allowLoopback: false };

const request = (more: Partial<BuildRequest['secrets']> = {}): BuildRequest => ({
  type: 'xtream',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USERNAME-ONE', password: 'PASSWORD-ONE', ...more },
});
const good = (): BuildEnd => ({
  ...{ ok: true, builtAt: Date.now(), rules: RULES, counts: COUNTS },
  skipped: 4,
});
const bad = (code: AppError['code'], more: Partial<AppError> = {}): BuildEnd => ({
  ok: false,
  error: { ...appError(code, 'load-category'), ...more },
});

/** The index's own answer: a person's request gets no other. */
const answered = (one: ReturnType<IndexBuilds['ask']>): IndexAnswer | undefined =>
  one === undefined || 'dayLeftMs' in one ? undefined : one;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: NOW,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

interface Started {
  readonly input: BuildInput;
  readonly step: (step: BuildStep) => void;
  /** Lets the build end, and everything that follows. */
  readonly end: (end: BuildEnd) => Promise<void>;
  stops: number;
}

async function setup({ parts = [] as IndexId[], isDiskGood = true } = {}) {
  const kept = new Map<IndexId, IndexFile>();
  const used: IndexId[] = [];
  const sweeps: (IndexId | undefined)[] = [];
  const files: IndexFiles = {
    get: (id) => kept.get(id),
    begin: (id) => `${id}.part`,
    keep(id, { builtAt, rules, counts }) {
      if (!isDiskGood) return Promise.reject(new Error('EIO: a path'));
      kept.set(id, { builtAt, rules, counts });
      return Promise.resolve(123);
    },
    used: (id) => void used.push(id),
    lost: () => Promise.resolve(),
    sweep(id) {
      sweeps.push(id);
      return isDiskGood ? Promise.resolve(parts) : Promise.reject(new Error('EIO: a path'));
    },
    count: () => kept.size,
    all: () => [...kept],
    fill: () => Promise.resolve(),
    forgetFilled: () => Promise.resolve(),
  };
  const usedAt = new Map<string, number>();
  const days: ServerDays = {
    open: () => undefined,
    leftOf: (server) => Math.max(0, (usedAt.get(server) ?? -Infinity) + DAY_MS - Date.now()),
    use: (server) => void usedAt.set(server, Date.now()),
  };
  const started: Started[] = [];
  const lines: { message: string; fields: LogFields | undefined }[] = [];
  const line = (message: string, fields?: LogFields) => void lines.push({ message, fields });
  const builds = createIndexBuilds({
    key: Buffer.alloc(32, 7),
    rule,
    files,
    days,
    startBuild(input, step) {
      const { promise: ended, resolve } = Promise.withResolvers<BuildEnd | 'stopped'>();
      const one: Started = {
        input,
        step,
        async end(end) {
          resolve(end);
          // Not a fake timer: only what is already decided happens meanwhile.
          await new Promise(setImmediate);
          expect(builds.count()).toBe(0);
        },
        stops: 0,
      };
      started.push(one);
      return {
        ended,
        stop() {
          one.stops += 1;
          resolve('stopped');
        },
      };
    },
    now: Date.now,
    log: { info: line, warn: line },
  });
  await builds.open();
  /** Asks, and gives the build that it started. */
  const start = (given = request()): Started => {
    expect(answered(builds.ask(given))?.state).toBe('building');
    return started.at(-1) as Started;
  };
  return { builds, files, start, started, lines, used, sweeps };
}

describe('a failure', () => {
  it('M5 is answered for 5 minutes with its code, then the next request builds', async () => {
    const { builds, start, started } = await setup();
    await start().end(bad('PROVIDER_DOWN', { httpStatus: 503 }));
    const failed = { state: 'failed', error: 'PROVIDER_DOWN' };
    expect(builds.ask(request())).toMatchObject(failed);
    // Whatever the password: it isn't what failed.
    expect(builds.ask(request({ password: 'PASSWORD-TWO' }))).toMatchObject(failed);
    vi.advanceTimersByTime(REST_MS - 1);
    expect(builds.ask(request())).toMatchObject(failed);
    expect(started).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(builds.ask(request())).toMatchObject({ state: 'building' });
    expect(started).toHaveLength(2);
  });

  it('M20 after AUTH_REFUSED the same login rests, and another one builds at once', async () => {
    const { builds, start } = await setup();
    await start().end(bad('AUTH_REFUSED', { httpStatus: 401 }));
    const refused = { state: 'failed', error: 'AUTH_REFUSED' };
    const id = answered(builds.ask(request()))?.indexId as IndexId;
    expect(builds.ask(request())).toMatchObject(refused);

    const corrected = start(request({ password: 'PASSWORD-TWO' }));
    expect(corrected.input.secrets.password).toBe('PASSWORD-TWO');
    expect(builds.answerFor(id)?.state).toBe('building');
    await corrected.end(good());
    // The wrong password now gets the index: a fresh one is no access check (DESIGN.md §2).
    expect(builds.ask(request())).toMatchObject({ indexId: id, state: 'ready' });
  });

  it('M20 a corrected login waits for another account’s build like any request', async () => {
    const { builds, start } = await setup();
    await start().end(bad('AUTH_REFUSED'));
    start(request({ username: 'USERNAME-TWO' }));
    expect(builds.ask(request({ password: 'PASSWORD-TWO' }))).toBeUndefined();
    expect(builds.ask(request())).toMatchObject({ state: 'failed', error: 'AUTH_REFUSED' });
  });

  it('of a disk that does not keep the file is one like the others', async () => {
    const { builds, start, lines } = await setup({ isDiskGood: false });
    await start().end(good());
    expect(builds.ask(request())).toMatchObject({ state: 'failed', error: 'UNKNOWN' });
    expect(lines.map(({ message, fields }) => [message, fields?.['details']])).toEqual([
      ['index clean-up failed', undefined],
      ['index build started', undefined],
      ['index build ended', 'not-kept'],
      ['index clean-up failed', undefined],
    ]);
  });
});

describe('a build that nobody asked for (US-72)', () => {
  const byItself = { onceADay: true };
  const two = request({ username: 'USERNAME-TWO' });
  const elsewhere: BuildRequest = {
    ...request(),
    config: { baseUrl: 'http://other.example:8080' },
  };

  it('is one a day for all the accounts of a server, however it ended', async () => {
    const { builds, started } = await setup();
    expect(builds.ask(request(), byItself)).toMatchObject({ state: 'building' });
    await started[0]?.end(bad('PROVIDER_DOWN'));
    expect(builds.ask(two, byItself)).toEqual({ dayLeftMs: DAY_MS });
    expect(builds.ask(elsewhere, byItself)).toMatchObject({ state: 'building' });
    // Not "later" while another one runs: it would be waited for in vain.
    vi.setSystemTime(NOW + DAY_MS - 1);
    expect(builds.ask(two, byItself)).toEqual({ dayLeftMs: 1 });
    vi.setSystemTime(NOW + DAY_MS);
    expect(builds.ask(two, byItself)).toBeUndefined();
    await started[1]?.end(good());
    expect(builds.ask(two, byItself)).toMatchObject({ state: 'building' });
  });

  it('comes after an index that a person asked for, not after a build that gave none', async () => {
    const { builds, start } = await setup();
    await start().end(bad('PROVIDER_DOWN'));
    const own = start(two);
    // One that runs may still fail: "later".
    expect(builds.ask(request({ username: 'USERNAME-THREE' }), byItself)).toBeUndefined();
    vi.setSystemTime(NOW + 90_000);
    await own.end(good());
    expect(builds.ask(request({ username: 'USERNAME-THREE' }), byItself)).toEqual({
      dayLeftMs: DAY_MS,
    });
  });

  it('is answered as ever when nothing would be started', async () => {
    const { builds, started } = await setup();
    builds.ask(request(), byItself);
    expect(builds.ask(request(), byItself)).toMatchObject({ state: 'building' });
    await started[0]?.end(good());
    expect(builds.ask(request(), byItself)).toMatchObject({ state: 'ready' });
  });

  it('a person’s own is never refused', async () => {
    const { builds, started, start } = await setup();
    builds.ask(request(), byItself);
    await started[0]?.end(good());
    expect(start(two).input.secrets.username).toBe('USERNAME-TWO');
  });
});

describe('what a build is given', () => {
  it('is the account, the rule for addresses and a part of its own', async () => {
    const { builds, start } = await setup();
    const { input } = start();
    const { indexId = '' } = answered(builds.ask(request())) ?? {};
    const index = indexId.slice(0, 8);
    expect(input).toEqual({ ...request(), ...rule, index, partFile: `${indexId}.part` });
  });

  it('M19 the counts of the last file, unless that is 7 days old or more', async () => {
    const { start } = await setup();
    const first = start();
    expect(first.input).not.toHaveProperty('last');
    await first.end(good());
    vi.setSystemTime(NOW + 7 * DAY - 1);
    const second = start();
    expect(second.input.last).toEqual(COUNTS);
    await second.end(bad('UNKNOWN', { details: 'no-title' }));
    vi.setSystemTime(NOW + 7 * DAY + REST_MS);
    vi.advanceTimersByTime(REST_MS);
    expect(start().input).not.toHaveProperty('last');
  });
});

describe('stop', () => {
  it('M7 leaves a build alone while it is being saved', async () => {
    const { builds, start } = await setup();
    const one = start();
    const id = answered(builds.ask(request()))?.indexId as IndexId;
    one.step('saving');
    await builds.stop(id);
    expect(one.stops).toBe(0);
    expect(builds.answerFor(id)).toMatchObject({ state: 'building', step: 'saving' });
    // The companion's own end doesn't wait for it.
    await builds.close();
    expect(one.stops).toBe(1);
    expect(builds.count()).toBe(0);
  });
});

describe('the folder', () => {
  it('is cleaned at the start, after every build and once a day, but not during one', async () => {
    const { builds, start, sweeps } = await setup();
    expect(sweeps).toEqual([undefined]);
    const one = start();
    const id = answered(builds.ask(request()))?.indexId;
    vi.advanceTimersByTime(CLEAN_EVERY_MS);
    expect(sweeps).toHaveLength(1);
    await one.end(good());
    expect(sweeps).toEqual([undefined, id]);
    vi.advanceTimersByTime(CLEAN_EVERY_MS);
    expect(sweeps).toEqual([undefined, id, undefined]);
    await start().end(bad('PROVIDER_DOWN'));
    expect(sweeps).toHaveLength(4);
    expect(sweeps[3]).toBeUndefined();
    await builds.close();
    vi.advanceTimersByTime(2 * CLEAN_EVERY_MS);
    expect(sweeps).toHaveLength(4);
  });

  it('M13 hears of each request for a build, whatever its answer', async () => {
    const { builds, start, used } = await setup();
    await start().end(good());
    vi.setSystemTime(NOW + REUSE_MS - 1);
    const id = answered(builds.ask(request()))?.indexId;
    start(request({ username: 'USERNAME-TWO' }));
    vi.setSystemTime(NOW + REUSE_MS);
    expect(builds.ask(request())).toBeUndefined();
    expect(used.filter((one) => one === id)).toHaveLength(3);
  });
});

it('writes one line when a build starts and one when it ends, whatever its end', async () => {
  const { builds, start, lines } = await setup();
  const one = start();
  const index = answered(builds.ask(request()))?.indexId.slice(0, 8);
  one.step('movie');
  vi.setSystemTime(NOW + 90_112);
  await one.end(bad('PROVIDER_UNREACHABLE', { httpStatus: 504, details: 'timeout' }));
  expect(lines).toEqual([
    { message: 'index build started', fields: { index } },
    {
      message: 'index build ended',
      fields: {
        ...{ index, ok: false, ms: 90_112, step: 'movie' },
        ...{ code: 'PROVIDER_UNREACHABLE', details: 'timeout', status: 504 },
      },
    },
  ]);
  expect(JSON.stringify(lines)).not.toMatch(/ONE|provider\.example/);
});
