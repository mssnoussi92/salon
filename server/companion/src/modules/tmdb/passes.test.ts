// When the home server asks the film database (CMP-06; US-73 AC5; OD-31; docs/briefs/CMP-06.md §5,
// "When"), on a clock of the test's own. The stretches are stand-ins that end as each test says.
import type { IndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexFile } from '../search-index/types.ts';
import { createPasses } from './passes.ts';
import type { BrokenOff, StartStretch, StretchInput } from './run-stretch.ts';
import type { StretchCounts, StretchEnd } from './stretch.ts';
import { testClock, TOKEN } from './tmdb.test-support.ts';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOON = Date.parse('2026-12-25T12:00:00Z');
const [A, B] = ['a', 'b'].map((digit) => digit.repeat(32)) as [IndexId, IndexId];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const settled = () => new Promise((resolve) => setImmediate(resolve));

const endOf = (
  { why = 'done', ...more }: Partial<Omit<StretchEnd, 'counts'>> = {},
  counts: Partial<StretchCounts> = {},
): StretchEnd => ({
  why,
  failed: [],
  failuresInRow: 0,
  ...more,
  counts: { asked: 3, ...counts } as StretchCounts,
});

function setup({ hasKey = true, hasCache = true, indexes = [A] } = {}) {
  const clock = testClock(NOON);
  const files = new Map<IndexId, IndexFile>();
  for (const indexId of indexes) {
    files.set(indexId, { builtAt: NOON, counts: { live: 0, movie: 1, series: 0 } });
  }
  const key = { now: hasKey ? TOKEN : undefined, said: [] as string[] };
  const started: Omit<StretchInput, 'endSwitch'>[] = [];
  let running: { end: (end: StretchEnd | BrokenOff) => void; isStopped: boolean } | undefined;
  const startStretch: StartStretch = (input) => {
    // Never two at once.
    expect(running).toBeUndefined();
    started.push(input);
    let end!: (end: StretchEnd | BrokenOff) => void;
    const ended = new Promise<StretchEnd | BrokenOff>((resolve) => (end = resolve));
    const mine = { end, isStopped: false };
    running = mine;
    return { ended, stop: () => void (mine.isStopped = true) };
  };
  /** How often the answers on the disk were looked through here, without a worker. */
  let looked = 0;
  const lines: { level: string; message: string; fields: LogFields | undefined }[] = [];
  const logAs = (level: string) => (message: string, fields?: LogFields) => {
    lines.push({ level, message, fields });
  };
  const passes = createPasses({
    ...{ clock, startStretch, dir: '/index', cacheFile: '/tmdb/answers.bin' },
    hasCache: () => hasCache,
    dropOldAnswers: () => {
      looked += 1;
      return Promise.reject(new Error('the disk refuses'));
    },
    key: {
      read: () => key.now,
      refused: () => void key.said.push('refused'),
      accepted: () => void key.said.push('accepted'),
    },
    files: {
      all: () => [...files],
      lost: (indexId) => {
        files.delete(indexId);
        return Promise.resolve();
      },
    },
    log: { info: logAs('info'), warn: logAs('warn') },
  });
  return {
    ...{ clock, files, key, started, lines, passes },
    looked: () => looked,
    isRunning: () => running !== undefined,
    isStopped: () => running?.isStopped,
    /** The one that runs ends like this. */
    end: async (end: StretchEnd | BrokenOff = endOf()) => {
      const { end: tell } = running ?? {};
      running = undefined;
      tell?.(end);
      await settled();
    },
  };
}

describe('a pass starts', () => {
  it('with the companion, at any hour, and goes on by the hour until nothing is left', async () => {
    const { passes, started, end } = setup();
    passes.open();
    expect(started).toEqual([
      {
        ...{ dir: '/index', cacheFile: '/tmdb/answers.bin', indexes: [A], token: TOKEN },
        ...{ checkGenres: true, failed: [], failuresInRow: 0 },
      },
    ]);
    await end(endOf({ why: 'hour', failed: ['x'], failuresInRow: 2 }));
    expect(started).toHaveLength(2);
    // What failed isn't asked twice in a pass, and its failures go on counting.
    expect(started[1]).toMatchObject({ failed: ['x'], failuresInRow: 2 });
    await end();
    expect(started).toHaveLength(2);
  });

  it('every night at 01:00, for another chance at what failed', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ failed: ['x'] }));
    clock.pass(13 * HOUR - 1);
    expect(started).toHaveLength(1);
    clock.pass(1);
    expect(started).toHaveLength(2);
    expect(started[1]).toMatchObject({ failed: [], failuresInRow: 0 });
    await end();
    clock.pass(DAY);
    expect(started).toHaveLength(3);
  });

  it('one at a time: 01:00 during a stretch is a pass after it', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    clock.pass(13 * HOUR);
    expect(started).toHaveLength(1);
    await end(endOf({ why: 'failures', failuresInRow: 5, failed: ['x'] }));
    expect(started).toHaveLength(2);
    expect(started[1]).toMatchObject({ token: TOKEN, failed: [], failuresInRow: 0 });
    await end();
    expect(started).toHaveLength(2);
  });

  it('after a build, with its index first; and nothing runs beside a build', async () => {
    const { passes, started, end, isRunning, isStopped } = setup({ indexes: [A, B] });
    passes.open();
    let isGivenBack = false;
    const pause = passes.pause().then(() => (isGivenBack = true));
    expect(isStopped()).toBe(true);
    await settled();
    // The build waits for the worker's end, and so for its memory.
    expect(isGivenBack).toBe(false);
    await end(endOf({ why: 'stopped' }));
    await pause;
    expect(isRunning()).toBe(false);
    passes.resume(B);
    expect(started[1]).toMatchObject({ indexes: [B, A], token: TOKEN });
    // Two that want the machine: both have to give it back.
    const both = [passes.pause(), passes.pause()];
    await end(endOf({ why: 'stopped' }));
    await Promise.all(both);
    passes.resume();
    expect(started).toHaveLength(2);
    passes.resume();
    expect(started).toHaveLength(3);
  });

  it('a build at 01:00 only puts the night off', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'failures' }));
    await passes.pause();
    clock.pass(13 * HOUR);
    expect(started).toHaveLength(1);
    passes.resume();
    expect(started[1]).toMatchObject({ token: TOKEN });
  });
});

describe('a pass ends', () => {
  it.each(['failures', 'refused', 'disk'] as const)(
    'with %s: a build gets what is known and asks nothing, and 01:00 asks again',
    async (why) => {
      const { clock, passes, started, lines, end } = setup();
      passes.open();
      await end(endOf({ why }));
      expect(lines.at(-1)).toMatchObject({ level: 'warn', fields: { why } });
      expect(started).toHaveLength(1);
      await passes.pause();
      passes.resume(A);
      expect(started).toHaveLength(2);
      expect(started[1]?.token).toBeUndefined();
      await end(endOf({}, { asked: 0 }));
      clock.pass(13 * HOUR);
      expect(started[2]).toMatchObject({ token: TOKEN });
    },
  );

  it('a worker that broke off by itself too; but not one that a build had stopped', async () => {
    const { passes, started, end } = setup();
    passes.open();
    const pause = passes.pause();
    await end('broken-off');
    await pause;
    passes.resume();
    expect(started[1]).toMatchObject({ token: TOKEN });
    await end('heap-limit');
    await passes.pause();
    passes.resume();
    expect(started[2]?.token).toBeUndefined();
  });

  it('TMDB’s long wait is kept, also by a build, and the pass goes on after it', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'wait', waitMs: 3 * HOUR, failed: ['x'], failuresInRow: 1 }));
    clock.pass(HOUR);
    await passes.pause();
    passes.resume();
    expect(started[1]?.token).toBeUndefined();
    await end(endOf({}, { asked: 0 }));
    clock.pass(2 * HOUR);
    expect(started[2]).toMatchObject({ token: TOKEN, failed: ['x'], failuresInRow: 1 });
  });

  it('five failures and a long wait: 01:00 doesn’t ask before the wait is over', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'failures', waitMs: 15 * HOUR, failed: ['x'], failuresInRow: 5 }));
    clock.pass(13 * HOUR);
    expect(started[1]?.token).toBeUndefined();
    await end(endOf({}, { asked: 0 }));
    clock.pass(2 * HOUR);
    expect(started[2]).toMatchObject({ token: TOKEN, failed: [], failuresInRow: 0 });
  });

  it('five failures and a wait that ends by day: only 01:00 starts the next one', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'failures', waitMs: HOUR, failuresInRow: 5 }));
    clock.pass(HOUR);
    expect(started).toHaveLength(1);
    clock.pass(12 * HOUR);
    expect(started[1]).toMatchObject({ token: TOKEN });
  });

  it('the companion stops: it waits for the worker, and nothing starts any more', async () => {
    const { clock, passes, started, end, isStopped } = setup();
    passes.open();
    const closing = passes.close();
    expect(isStopped()).toBe(true);
    await end(endOf({ why: 'stopped' }));
    await closing;
    passes.resume(A);
    clock.pass(2 * DAY);
    expect(started).toHaveLength(1);
    expect(clock.waiting()).toBe(0);
  });
});

describe('the key', () => {
  it('refused is said, and so is one that TMDB takes again', async () => {
    const { clock, key, passes, end } = setup();
    passes.open();
    await end(endOf({ why: 'refused' }, { asked: 0 }));
    expect(key.said).toEqual(['refused']);
    clock.pass(13 * HOUR);
    await end();
    expect(key.said).toEqual(['refused', 'accepted']);
  });

  it('missing: nothing is asked, and each night looks at the ages all the same', async () => {
    const { clock, key, passes, started, end } = setup({ hasKey: false });
    passes.open();
    await end(endOf({}, { asked: 0 }));
    clock.pass(13 * HOUR);
    await end(endOf({}, { asked: 0 }));
    expect(started.map(({ token }) => token)).toEqual([undefined, undefined]);
    expect(key.said).toEqual([]);
    // Typed since, without a restart.
    key.now = TOKEN;
    clock.pass(DAY);
    expect(started[2]).toMatchObject({ token: TOKEN });
  });

  it('missing, with nothing kept and nothing in a file: no worker starts', () => {
    const { clock, files, passes, started } = setup({ hasKey: false, hasCache: false });
    passes.open();
    clock.pass(DAY);
    expect(started).toHaveLength(0);
    const file = files.get(A) as IndexFile;
    files.set(A, { ...file, filledAt: clock.now() });
    clock.pass(DAY);
    expect(started).toHaveLength(1);
  });

  it('without an index nothing is asked either, and the cache still loses its oldest', () => {
    const { passes, started } = setup({ indexes: [] });
    passes.open();
    expect(started).toHaveLength(1);
    expect(started[0]?.token).toBeUndefined();
  });
});

it('compares the genres once a night at most, and again when it couldn’t', async () => {
  const { clock, passes, started, end } = setup();
  passes.open();
  await end(endOf({ why: 'hour' }));
  expect(started[1]?.checkGenres).toBe(true);
  await end(endOf({ why: 'hour' }, { genresUnknown: 0, genresChanged: 0 }));
  expect(started[2]?.checkGenres).toBe(false);
  await end();
  clock.pass(13 * HOUR);
  expect(started[3]?.checkGenres).toBe(false);
  await end();
  clock.pass(DAY);
  expect(started[4]?.checkGenres).toBe(true);
});

it('a file whose facts nothing could take out for 30 days is removed (US-73 AC4)', async () => {
  const { clock, files, passes, end } = setup({ indexes: [A, B] });
  const file = files.get(A) as IndexFile;
  files.set(A, { ...file, filledAt: NOON - 12 * HOUR - 29 * DAY });
  passes.open();
  await end('broken-off');
  expect(files.has(A)).toBe(true);
  clock.pass(13 * HOUR);
  await end('broken-off');
  expect([...files.keys()]).toEqual([B]);
});

it('so is one whose facts are of a day to come: the clock was wrong', async () => {
  const { files, passes, end } = setup({ indexes: [A, B] });
  const file = files.get(A) as IndexFile;
  files.set(A, { ...file, filledAt: NOON + 2 * DAY });
  // A clock put right by a moment is no reason.
  files.set(B, { ...file, filledAt: NOON + 1_000 });
  passes.open();
  await end('broken-off');
  expect([...files.keys()]).toEqual([B]);
});

it.each<StretchEnd | BrokenOff>(['broken-off', 'heap-limit', endOf({ why: 'disk' })])(
  'the oldest answers go without a worker when it saved nothing, and only then (US-73 AC4)',
  async (unsaved) => {
    const { clock, passes, started, looked, end } = setup();
    passes.open();
    await end();
    expect(looked()).toBe(0);
    clock.pass(13 * HOUR);
    await end(unsaved);
    expect(looked()).toBe(1);
    // The disk refused, and the nights go on.
    clock.pass(DAY);
    expect(started).toHaveLength(3);
  },
);

it('logs a line a stretch, of numbers and codes', async () => {
  const { clock, passes, lines, end } = setup();
  passes.open();
  clock.pass(90_000);
  await end(endOf({ why: 'wait', waitMs: 7_000, failed: ['a-key'] }, { matched: 2 }));
  expect(lines).toEqual([
    {
      ...{ level: 'info', message: 'film database stretch ended' },
      fields: { ms: 90_000, why: 'wait', waitMs: 7_000, asked: 3, matched: 2 },
    },
  ]);
});
