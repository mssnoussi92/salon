// The indexes that stay in memory (CMP-03b, R1 to R13; CMP-08, R14 to R20; DESIGN.md §12; ADR-0011 §6), on real files.
// Invented names only.
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { IndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectGarbage } from './collect-garbage.ts';
import { item, putIndex, searchFor, sortIndex } from './index.test-support.ts';
import { indexFileOf, openIndexFile, type OpenIndex, type TitlesIndex } from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { createResidents, RESIDENT_BYTES } from './residents.ts';
import type { IndexFiles } from './types.ts';

vi.mock('./collect-garbage.ts', { spy: true });

const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map((digit) => digit.repeat(32)) as [
  IndexId,
  IndexId,
  IndexId,
  IndexId,
  IndexId,
];

let dir: string;
let files: IndexFiles;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-residents-'));
  files = createIndexFiles({ dir, budgetBytes: 1024 ** 2, now: () => Date.now() });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const put = (indexId: IndexId, name: string, builtAt?: number): Promise<void> =>
  putIndex(files, indexId, [item('movie', '1', name)], builtAt === undefined ? {} : { builtAt });

function residentsOf({
  budgetBytes = RESIDENT_BYTES,
  isOnlyOneAllowed = (): boolean => false,
} = {}) {
  const lines: [message: string, fields: LogFields | undefined][] = [];
  const log = (message: string, fields?: LogFields) => void lines.push([message, fields]);
  const residents = createResidents({
    ...{ dir, files, isOnlyOneAllowed, budgetBytes },
    log: { info: log, warn: log },
  });
  /** Which files were opened since the last call, by their first digit. */
  const opened = () =>
    lines
      .splice(0)
      .filter(([message]) => message === 'index opened')
      .map(([, fields]) => String(fields?.['index'])[0])
      .join('');
  return { residents, lines, opened };
}

/** The names of the films that an index finds for `Phare`. */
async function names({ search, itemsAt }: OpenIndex) {
  const found = await itemsAt((search(searchFor('phare')).movie ?? []).map(({ at }) => at));
  return found.ok ? { ok: true as const, value: found.value.map(({ name }) => name) } : found;
}

/** The names of all its films, as a page gives them. */
async function page({ positionsIn, itemsAt }: TitlesIndex) {
  const found = await itemsAt([...positionsIn('movie', '1')]);
  return found.ok ? { ok: true as const, value: found.value.map(({ name }) => name) } : found;
}

/** What it takes in memory with its words, and without them. */
async function sizesOf(indexId: IndexId): Promise<readonly [whole: number, titles: number]> {
  const index = await openIndexFile(indexFileOf(dir, indexId));
  if (!index.ok) throw new Error(index.error);
  return [index.value.bytes, index.value.titles.bytes];
}

describe('the indexes in memory', () => {
  it('R1 a household’s accounts are opened once each, and not again for the next searches', async () => {
    const household = [A, B, C, D, E];
    for (const id of household) await put(id, `Phare ${id.slice(0, 1)}`);
    const { residents, opened } = residentsOf();
    expect([residents.count(), residents.bytes()]).toEqual([0, 0]);
    const ask = () => Promise.all(household.map((id) => residents.use(id, 'search', names)));
    const answers = household.map((id) => [`Phare ${id.slice(0, 1)}`]);
    expect(await ask()).toEqual(answers);
    expect(opened()).toBe('abcde');
    expect(residents.count()).toBe(5);
    expect(await ask()).toEqual(answers);
    expect(opened()).toBe('');
  });

  it('R2 two requests at a time, in the order they came', async () => {
    await put(A, 'Phare');
    await put(B, 'Phare');
    const { residents } = residentsOf();
    const started: string[] = [];
    const ends: (() => void)[] = [];
    const work = (name: string) => async () => {
      started.push(name);
      await new Promise<void>((resolve) => ends.push(resolve));
      return { ok: true as const, value: name };
    };
    const asked = [A, B, A, B].map((id, at) => residents.use(id, 'search', work(String(at))));
    await expect.poll(() => started).toEqual(['0', '1']);
    // The third waits for the first, not for the second.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toEqual(['0', '1']);
    ends[0]?.();
    await expect.poll(() => started).toEqual(['0', '1', '2']);
    ends[1]?.();
    await expect.poll(() => started).toEqual(['0', '1', '2', '3']);
    ends.forEach((end) => end());
    expect(await Promise.all(asked)).toEqual(['0', '1', '2', '3']);
  });

  it('R18 while a build needs the room, an index is opened once nobody reads another', async () => {
    await put(A, 'Phare Un');
    await put(B, 'Phare Deux');
    const { residents, opened } = residentsOf({ isOnlyOneAllowed: () => true });
    let end = (): void => undefined;
    const slow = residents.use(A, 'search', async (index) => {
      await new Promise<void>((resolve) => (end = resolve));
      return names(index);
    });
    await expect.poll(opened).toBe('a');
    const next = residents.use(B, 'search', names);
    // The one that is read stays until then: it would go before the next file is opened.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([opened(), residents.count()]).toEqual(['', 1]);
    end();
    expect(await Promise.all([slow, next])).toEqual([['Phare Un'], ['Phare Deux']]);
    expect([opened(), residents.count()]).toEqual(['b', 1]);
  });

  it('R20 what the openings leave is collected once, when nobody asks any more', async () => {
    for (const id of [A, B, C]) await put(id, 'Phare');
    const { residents, opened } = residentsOf();
    const collected = vi.mocked(collectGarbage).mockClear().mock.calls;
    const ask = (...ids: IndexId[]) =>
      Promise.all(ids.map((id) => residents.use(id, 'search', names)));
    await ask(A, B);
    expect([opened(), collected.length]).toEqual(['ab', 1]);
    // Also when the last of them finds its index open; and nothing was opened, nothing is collected.
    await ask(C, A);
    expect([opened(), collected.length]).toEqual(['c', 2]);
    await ask(A, B, C);
    expect([opened(), collected.length]).toEqual(['', 2]);
  });

  it('R19 a file written again under one request holds up no other', async () => {
    await put(A, 'Phare Un');
    await put(B, 'Phare Deux');
    const { residents } = residentsOf();
    let isFirst = true;
    const first = residents.use(A, 'search', async (index) => {
      if (isFirst) await put(A, 'Phare Neuf');
      isFirst = false;
      return names(index);
    });
    const others = [B, A, B].map((id) => residents.use(id, 'search', names));
    expect(await Promise.all([first, ...others])).toEqual([
      ['Phare Neuf'],
      ['Phare Deux'],
      ['Phare Neuf'],
      ['Phare Deux'],
    ]);
  });

  it('R3 over the budget the words of the longest unused go first', async () => {
    for (const id of [A, B, C]) await put(id, 'Phare');
    const [whole, titles] = await sizesOf(A);
    const { residents, opened } = residentsOf({ budgetBytes: 3 * whole - 1 });
    for (const id of [A, B, A, C]) await residents.use(id, 'search', names);
    expect(opened()).toBe('abc');
    expect([residents.count(), residents.bytes()]).toEqual([3, 2 * whole + titles]);
    // Those of B went; A, used since, kept its own.
    await residents.use(A, 'search', names);
    expect(opened()).toBe('');
    // A page needs none, and is a use as a search is.
    expect(await residents.use(B, 'titles', page)).toEqual(['Phare']);
    expect(opened()).toBe('');
    await residents.use(B, 'search', names);
    expect(opened()).toBe('b');
    expect(residents.bytes()).toBe(2 * whole + titles);
    // C was the longest unused.
    await residents.use(A, 'search', names);
    expect(opened()).toBe('');
    await residents.use(C, 'search', names);
    expect(opened()).toBe('c');
  });

  it('R14 an index goes when no other has words left, the longest unused first', async () => {
    for (const id of [A, B, C, D]) await put(id, 'Phare');
    const [whole, titles] = await sizesOf(A);
    const { residents, opened } = residentsOf({ budgetBytes: 3 * titles });
    for (const id of [A, B, C, A, D]) await residents.use(id, 'titles', page);
    expect(opened()).toBe('abcd');
    expect([residents.count(), residents.bytes()]).toEqual([3, 3 * titles]);
    for (const id of [C, A, D]) await residents.use(id, 'titles', page);
    expect(opened()).toBe('');
    await residents.use(B, 'titles', page);
    expect(opened()).toBe('b');

    // One with its words: no room is left for the titles of two others.
    expect(whole).toBeGreaterThan(titles);
    await residents.use(C, 'search', names);
    expect(opened()).toBe('c');
    expect(residents.bytes()).toBeLessThanOrEqual(3 * titles);
    expect(residents.count()).toBeLessThan(3);
  });

  it('R15 twenty accounts asked together, again and again, are opened once each', async () => {
    const household = Array.from({ length: 20 }, (_, at) => at.toString(16).padStart(32, 'f'));
    for (const id of household) await put(id as IndexId, `Phare ${id.slice(-2)}`);
    const [whole, titles] = await sizesOf(household[0] as IndexId);
    // All of their titles, and the words of one.
    const { residents, lines } = residentsOf({ budgetBytes: 19 * titles + whole });
    const ask = <T>(one: (id: IndexId) => Promise<T>) =>
      Promise.all(household.map((id) => one(id as IndexId)));
    const answers = household.map((id) => [`Phare ${id.slice(-2)}`]);
    const openedFor = () => lines.splice(0).map(([, fields]) => fields?.['for']);
    const pages = () => ask((id) => residents.use(id, 'titles', page));
    const searches = () => ask((id) => residents.use(id, 'search', names));

    for (const opened of [household.map(() => 'titles'), [], []]) {
      expect(await pages()).toEqual(answers);
      expect(openedFor()).toEqual(opened);
    }
    // The words come and go; no index does.
    expect(await searches()).toEqual(answers);
    expect(openedFor()).toEqual(household.map(() => 'search'));
    expect([residents.count(), residents.bytes()]).toEqual([20, 19 * titles + whole]);
    expect(await pages()).toEqual(answers);
    expect(openedFor()).toEqual([]);
  });

  it('R4 one that is over the budget alone is searched, and stays alone', async () => {
    for (const id of [A, B]) await put(id, 'Phare');
    const { residents, opened } = residentsOf({ budgetBytes: 1 });
    for (const id of [A, B, B]) expect(await residents.use(id, 'search', names)).toEqual(['Phare']);
    expect(opened()).toBe('ab');
    expect(residents.count()).toBe(1);
  });

  it('R5 a new build takes the place of the index in memory at the next search', async () => {
    await put(A, 'Phare Un', 1);
    const { residents, opened } = residentsOf();
    expect(await residents.use(A, 'search', names)).toEqual(['Phare Un']);
    await put(A, 'Phare Deux', 2);
    expect(await residents.use(A, 'search', names)).toEqual(['Phare Deux']);
    expect(opened()).toBe('aa');
    expect(residents.count()).toBe(1);
  });

  it('R13 a file that got the rail’s two lists, and not one fact, is read again too', async () => {
    await put(A, 'Phare', 1);
    const { residents, opened } = residentsOf();
    const isSorted = ({ rail }: TitlesIndex) =>
      Promise.resolve({ ok: true as const, value: rail()?.isSorted });
    expect(await residents.use(A, 'search', isSorted)).toBe(false);
    // Neither date of the file says it: `builtAt` is its build's, and no `filledAt` comes of nothing.
    await sortIndex(files, dir, A);
    expect(files.get(A)).toMatchObject({ builtAt: 1, filledAt: undefined });
    for (let times = 0; times < 2; times += 1) {
      expect(await residents.use(A, 'search', isSorted)).toBe(true);
    }
    expect(opened()).toBe('aa');
    expect(residents.count()).toBe(1);
  });

  it('R6 keeps one at most while a build needs the room, and lets all go on demand', async () => {
    for (const id of [A, B, C]) await put(id, 'Phare');
    let isBuilding = false;
    const { residents, opened } = residentsOf({ isOnlyOneAllowed: () => isBuilding });
    for (const id of [A, B, C]) await residents.use(id, 'search', names);
    residents.clear();
    expect([residents.count(), residents.bytes(), opened()]).toEqual([0, 0, 'abc']);
    isBuilding = true;
    for (const id of [A, B, B]) {
      expect(await residents.use(id, 'search', names)).toEqual(['Phare']);
      expect(residents.count()).toBe(1);
    }
    expect(opened()).toBe('ab');
  });

  // A build's worker switches the same flag as it starts: this one never stops doing so.
  it('R11 opens and lets go while another thread switches the flags of the process', async () => {
    for (const id of [A, B]) await put(id, 'Phare');
    const { residents, opened } = residentsOf({ budgetBytes: 1 });
    const other = new Worker(
      `const { setFlagsFromString } = require('node:v8');
      require('node:worker_threads').parentPort.postMessage('started');
      for (;;) setFlagsFromString('--no-expose-gc');`,
      { eval: true },
    );
    try {
      await once(other, 'message');
      for (let turn = 0; turn < 4; turn += 1) {
        for (const id of [A, B])
          expect(await residents.use(id, 'search', names)).toEqual(['Phare']);
        residents.clear();
      }
    } finally {
      await other.terminate();
    }
    expect(opened()).toBe('ab'.repeat(4));
  });
});

describe('an index that is not there', () => {
  it('R7 gives nothing, and is let go when its file is gone', async () => {
    const { residents, lines } = residentsOf();
    expect(await residents.use(A, 'search', names)).toBeUndefined();
    expect(lines).toEqual([]);
    await put(A, 'Phare');
    await residents.use(A, 'search', names);
    // As the clean-up does after 30 days.
    await files.lost(A, 'broken');
    expect(await residents.use(A, 'search', names)).toBeUndefined();
    expect(residents.count()).toBe(0);
  });

  it('R8 a damaged file goes, whether it shows at its opening or at a title', async () => {
    const { residents, lines } = residentsOf();
    const lost = ['index file lost', { index: 'aaaaaaaa', problem: 'broken' }];
    await put(A, 'Phare');
    const path = indexFileOf(dir, A);
    const whole = readFileSync(path);
    writeFileSync(path, whole.subarray(0, -1));
    expect(await residents.use(A, 'search', names)).toBeUndefined();
    expect([lines.at(-1), readdirSync(dir), files.count()]).toEqual([lost, [], 0]);

    await put(A, 'Phare');
    // The last block, without the end of its last line: the matcher is whole.
    const damaged = Buffer.from(readFileSync(path));
    damaged.fill(0, damaged.length - 12);
    writeFileSync(path, damaged);
    expect(await residents.use(A, 'search', names)).toBeUndefined();
    expect([lines.at(-1), readdirSync(dir), residents.count()]).toEqual([lost, [], 0]);
  });

  // A process that may read everything has no unreadable file.
  it.skipIf(process.getuid?.() === 0)(
    'R9 a file the disk refuses is forgotten, not removed',
    async () => {
      await put(A, 'Phare');
      chmodSync(indexFileOf(dir, A), 0);
      const { residents, lines } = residentsOf();
      expect(await residents.use(A, 'search', names)).toBeUndefined();
      expect(lines).toEqual([['index file lost', { index: 'aaaaaaaa', problem: 'unreadable' }]]);
      expect([files.count(), readdirSync(dir)]).toEqual([0, [`${A}.rows`]]);
    },
  );

  it('R9 never takes the file that a build has just put in its place', async () => {
    await put(A, 'Phare Un', 1);
    const { residents } = residentsOf();
    const failing = async () => {
      await put(A, 'Phare Deux', 2);
      return { ok: false as const, error: 'broken' as const };
    };
    expect(await residents.use(A, 'search', failing)).toBeUndefined();
    expect(await residents.use(A, 'search', names)).toEqual(['Phare Deux']);
  });

  it('R16 what was read of a file that is replaced meanwhile is read again, of the new one', async () => {
    await put(A, 'Phare Un', 1);
    const { residents, lines, opened } = residentsOf();
    let times = 0;
    const replacedOnce = (writing: () => Promise<void>) => async (index: TitlesIndex) => {
      times += 1;
      if (times === 1) await writing();
      return page(index);
    };
    const build = replacedOnce(() => put(A, 'Phare Deux', 2));
    expect(await residents.use(A, 'titles', build)).toEqual(['Phare Deux']);
    expect([times, opened()]).toEqual([2, 'aa']);

    times = 0;
    const stretch = replacedOnce(() => sortIndex(files, dir, A));
    expect(await residents.use(A, 'titles', stretch)).toEqual(['Phare Deux']);
    expect([times, opened()]).toEqual([2, 'a']);
    // A good file is not lost by it.
    expect(lines).toEqual([]);
    expect([files.count(), residents.count()]).toEqual([1, 1]);

    // One that has gone meanwhile gives nothing.
    const clean = async (index: TitlesIndex) => {
      await files.lost(A, 'broken');
      return page(index);
    };
    expect(await residents.use(A, 'titles', clean)).toBeUndefined();
    expect(residents.count()).toBe(0);
  });

  it('R17 a search adds the words to what is open, and keeps what its rail has worked out', async () => {
    await put(A, 'Phare Un', 1);
    const { residents, lines } = residentsOf();
    const rail = (index: TitlesIndex) =>
      Promise.resolve({ ok: true as const, value: index.rail() });
    const first = await residents.use(A, 'titles', rail);
    expect(first?.isSorted).toBe(false);
    expect(await residents.use(A, 'search', names)).toEqual(['Phare Un']);
    expect(await residents.use(A, 'titles', rail)).toBe(first);
    expect(lines.splice(0).map(([, fields]) => fields?.['for'])).toEqual(['titles', 'search']);

    // A build puts another file there before the words are read: the search is of that one.
    residents.clear();
    await residents.use(A, 'titles', rail);
    const late = files.get(A);
    await put(A, 'Phare Deux', 2);
    // The file is there a moment before this is known of it.
    vi.spyOn(files, 'get').mockReturnValueOnce(late);
    expect(await residents.use(A, 'search', names)).toEqual(['Phare Deux']);
    expect(files.count()).toBe(1);
  });

  it('R12 a title asked for by mistake fails that request, and the good file stays', async () => {
    await put(A, 'Phare');
    const { residents, lines, opened } = residentsOf();
    for (const at of [1, undefined as unknown as number]) {
      await expect(residents.use(A, 'search', ({ itemsAt }) => itemsAt([at]))).rejects.toThrow(
        RangeError,
      );
    }
    expect(lines.map(([message]) => message)).toEqual(['index opened']);
    expect([readdirSync(dir), files.count()]).toEqual([[`${A}.rows`], 1]);
    expect(await residents.use(A, 'search', names)).toEqual(['Phare']);
    expect(opened()).toBe('a');
  });

  it('R10 what fails unexpectedly fails alone: the next request has its turn', async () => {
    await put(A, 'Phare');
    const { residents } = residentsOf();
    const bad = residents.use(A, 'search', () => Promise.reject(new Error('a test')));
    const good = residents.use(A, 'search', names);
    await expect(bad).rejects.toThrow('a test');
    expect(await good).toEqual(['Phare']);
  });
});
