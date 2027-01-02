// When the home server asks the film database (CMP-06; US-73 AC5; OD-31; docs/briefs/CMP-06.md §5,
// "When"), on a clock of the test's own. The stretches are stand-ins that end as each test says.
import type { IndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILL_AGAIN_MS } from '../search-index/fill-file.ts';
import type { IndexFile } from '../search-index/types.ts';
import { SERVES_DAYS } from './answer.ts';
import { createPasses, MOST_FILLED_MS } from './passes.ts';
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
  ...{ failed: [], failuresInRow: 0, waitsInRow: 0 },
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
    ...{ clock, startStretch, dir: '/index', cacheFile: '/tmdb/titles.bin' },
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
        ...{ dir: '/index', cacheFile: '/tmdb/titles.bin', indexes: [A], token: TOKEN },
        ...{ checkGenres: true, failed: [], failuresInRow: 0, waitsInRow: 0 },
      },
    ]);
    await end(endOf({ why: 'hour', failed: ['x'], failuresInRow: 2, waitsInRow: 1 }));
    expect(started).toHaveLength(2);
    // What failed isn't asked twice in a pass, and its failures go on counting.
    expect(started[1]).toMatchObject({ failed: ['x'], failuresInRow: 2, waitsInRow: 1 });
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
    await end(endOf({ why: 'refused' }));
    await passes.pause();
    clock.pass(13 * HOUR);
    expect(started).toHaveLength(1);
    passes.resume();
    expect(started[1]).toMatchObject({ token: TOKEN });
  });
});

describe('a pass ends', () => {
  it.each(['limited', 'refused', 'disk'] as const)(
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

  it('five times “wait”, the last one long: 01:00 doesn’t ask before it is over', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'limited', waitMs: 15 * HOUR, failed: ['x'], failuresInRow: 5 }));
    clock.pass(13 * HOUR);
    expect(started[1]?.token).toBeUndefined();
    await end(endOf({}, { asked: 0 }));
    clock.pass(2 * HOUR);
    expect(started[2]).toMatchObject({ token: TOKEN, failed: [], failuresInRow: 0 });
  });

  it('five times “wait”, the last one over by day: only 01:00 starts the next one', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(endOf({ why: 'limited', waitMs: HOUR, failuresInRow: 5 }));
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

describe('five failures in a row: the way may be cut', () => {
  const MINUTE = 60_000;
  const cut = (counts: Partial<StretchCounts> = { asked: 0 }, more = {}) =>
    endOf({ why: 'failures', failed: ['x'], failuresInRow: 5, ...more }, counts);

  it('goes on by itself after 5 minutes, then 15, then each hour, where it was', async () => {
    const { clock, passes, started, lines, end } = setup();
    passes.open();
    await end(cut({ asked: 40 }));
    for (const [at, minutes] of [5, 15, 60, 60].entries()) {
      expect(lines.at(-1)).toMatchObject({
        ...{ level: 'warn', fields: { why: 'failures', restMs: minutes * MINUTE } },
      });
      clock.pass(minutes * MINUTE - 1);
      expect(started).toHaveLength(at + 1);
      clock.pass(1);
      expect(started).toHaveLength(at + 2);
      expect(started.at(-1)).toMatchObject({ token: TOKEN, failed: ['x'], failuresInRow: 5 });
      await end(cut());
    }
  });

  it('an answer makes the next pause the shortest again', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(cut());
    clock.pass(5 * MINUTE);
    await end(cut());
    clock.pass(15 * MINUTE);
    expect(started).toHaveLength(3);
    await end(cut({ asked: 900 }));
    clock.pass(5 * MINUTE);
    expect(started).toHaveLength(4);
  });

  it('a build meanwhile asks nothing, and one at the end of the pause only puts it off', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(cut());
    await passes.pause();
    passes.resume(A);
    expect(started[1]?.token).toBeUndefined();
    await end(endOf({}, { asked: 0 }));
    await passes.pause();
    clock.pass(5 * MINUTE);
    expect(started).toHaveLength(2);
    passes.resume();
    expect(started[2]).toMatchObject({ token: TOKEN });
  });

  it('TMDB’s own wait is kept when it is the longer one', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(cut({ asked: 0 }, { waitMs: 20 * MINUTE, waitsInRow: 1 }));
    clock.pass(20 * MINUTE - 1);
    expect(started).toHaveLength(1);
    clock.pass(1);
    expect(started).toHaveLength(2);
    expect(started[1]).toMatchObject({ token: TOKEN, waitsInRow: 1 });
  });

  it('a refused key or a full disk ends that too, and 01:00 begins a new pass', async () => {
    for (const why of ['refused', 'disk'] as const) {
      const { clock, passes, started, end } = setup();
      passes.open();
      await end(cut());
      clock.pass(5 * MINUTE);
      await end(endOf({ why }, { asked: 0 }));
      clock.pass(6 * HOUR);
      expect(started, why).toHaveLength(2);
      clock.pass(7 * HOUR);
      expect(started[2], why).toMatchObject({ token: TOKEN, failed: [], failuresInRow: 0 });
    }
  });

  it('the companion stops: no try is left', async () => {
    const { clock, passes, started, end } = setup();
    passes.open();
    await end(cut());
    await passes.close();
    clock.pass(DAY);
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

it('a file whose facts nothing could take out for 10 days is removed (US-73 AC4)', async () => {
  const { clock, files, passes, end } = setup({ indexes: [A, B] });
  const file = files.get(A) as IndexFile;
  files.set(A, { ...file, filledAt: NOON - 12 * HOUR - 9 * DAY });
  passes.open();
  await end('broken-off');
  expect(files.has(A)).toBe(true);
  clock.pass(13 * HOUR);
  await end('broken-off');
  expect([...files.keys()]).toEqual([B]);
});

it('a night that fails removes no file: it is written again two nights before (US-73 AC4)', () => {
  // And with the 170 days that a fact has at most on its first day there, none is there for 180.
  expect(SERVES_DAYS * DAY + MOST_FILLED_MS).toBe(180 * DAY);
  expect(MOST_FILLED_MS - FILL_AGAIN_MS).toBe(2 * DAY);
});

it.each<[string, StretchEnd | BrokenOff]>([
  ['its answers saved', endOf({ why: 'stopped' })],
  ['or not in time', 'broken-off'],
])(
  'after days without the server, a build that stops the first stretch removes no file: %s',
  async (_, stopped) => {
    const { files, passes, started, end } = setup({ indexes: [A, B] });
    for (const [indexId, file] of files) files.set(indexId, { ...file, filledAt: NOON - 12 * DAY });
    passes.open();
    const isPaused = passes.pause();
    await end(stopped);
    await isPaused;
    expect([...files.keys()]).toEqual([A, B]);
    // The next one, right after the build, writes them again; the one that it couldn't is removed.
    passes.resume(A);
    expect(started).toHaveLength(2);
    files.set(A, { ...(files.get(A) as IndexFile), filledAt: NOON });
    await end();
    expect([...files.keys()]).toEqual([A]);
  },
);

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
