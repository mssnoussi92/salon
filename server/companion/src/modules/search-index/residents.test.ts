// The indexes that stay in memory (CMP-03b, R1 to R13; DESIGN.md §12; ADR-0011 §6), on real files.
// Invented names only.
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { IndexId } from '@salon/core/domain';
import type { LogFields } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { item, putIndex, searchFor, sortIndex } from './index.test-support.ts';
import { indexFileOf, openIndexFile, type OpenIndex } from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { createResidents, RESIDENT_BYTES } from './residents.ts';
import type { IndexFiles } from './types.ts';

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

const sizeOf = async (indexId: IndexId): Promise<number> => {
  const index = await openIndexFile(indexFileOf(dir, indexId));
  return index.ok ? index.value.bytes : Number.NaN;
};

describe('the indexes in memory', () => {
  it('R1 a household’s accounts are opened once each, and not again for the next searches', async () => {
    const household = [A, B, C, D, E];
    for (const id of household) await put(id, `Phare ${id.slice(0, 1)}`);
    const { residents, opened } = residentsOf();
    expect([residents.count(), residents.bytes()]).toEqual([0, 0]);
    const ask = () => Promise.all(household.map((id) => residents.use(id, names)));
    const answers = household.map((id) => [`Phare ${id.slice(0, 1)}`]);
    expect(await ask()).toEqual(answers);
    expect(opened()).toBe('abcde');
    expect(residents.count()).toBe(5);
    expect(await ask()).toEqual(answers);
    expect(opened()).toBe('');
  });

  it('R2 one request at a time, in the order they came', async () => {
    await put(A, 'Phare');
    await put(B, 'Phare');
    const { residents } = residentsOf();
    const steps: string[] = [];
    const work = (name: string) => async () => {
      steps.push(`${name} starts`);
      await new Promise(setImmediate);
      steps.push(`${name} ends`);
      return { ok: true as const, value: name };
    };
    const asked = [residents.use(A, work('1')), residents.use(B, work('2'))];
    expect(await Promise.all([...asked, residents.use(A, work('3'))])).toEqual(['1', '2', '3']);
    expect(steps).toEqual(['1', '2', '3'].flatMap((name) => [`${name} starts`, `${name} ends`]));
  });

  it('R3 over the budget the longest unused goes first', async () => {
    for (const id of [A, B, C]) await put(id, 'Phare');
    const size = await sizeOf(A);
    const { residents, opened } = residentsOf({ budgetBytes: 3 * size - 1 });
    for (const id of [A, B, A, C]) await residents.use(id, names);
    expect(opened()).toBe('abc');
    expect([residents.count(), residents.bytes()]).toEqual([2, 2 * size]);
    // B went, and A, used since, stayed.
    await residents.use(A, names);
    expect(opened()).toBe('');
    await residents.use(B, names);
    expect(opened()).toBe('b');
    await residents.use(C, names);
    expect(opened()).toBe('c');
  });

  it('R4 one that is over the budget alone is searched, and stays alone', async () => {
    for (const id of [A, B]) await put(id, 'Phare');
    const { residents, opened } = residentsOf({ budgetBytes: 1 });
    for (const id of [A, B, B]) expect(await residents.use(id, names)).toEqual(['Phare']);
    expect(opened()).toBe('ab');
    expect(residents.count()).toBe(1);
  });

  it('R5 a new build takes the place of the index in memory at the next search', async () => {
    await put(A, 'Phare Un', 1);
    const { residents, opened } = residentsOf();
    expect(await residents.use(A, names)).toEqual(['Phare Un']);
    await put(A, 'Phare Deux', 2);
    expect(await residents.use(A, names)).toEqual(['Phare Deux']);
    expect(opened()).toBe('aa');
    expect(residents.count()).toBe(1);
  });

  it('R13 a file that got the rail’s two lists, and not one fact, is read again too', async () => {
    await put(A, 'Phare', 1);
    const { residents, opened } = residentsOf();
    const isSorted = ({ rail }: OpenIndex) =>
      Promise.resolve({ ok: true as const, value: rail()?.isSorted });
    expect(await residents.use(A, isSorted)).toBe(false);
    // Neither date of the file says it: `builtAt` is its build's, and no `filledAt` comes of nothing.
    await sortIndex(files, dir, A);
    expect(files.get(A)).toMatchObject({ builtAt: 1, filledAt: undefined });
    for (let times = 0; times < 2; times += 1) {
      expect(await residents.use(A, isSorted)).toBe(true);
    }
    expect(opened()).toBe('aa');
    expect(residents.count()).toBe(1);
  });

  it('R6 keeps one at most while a build needs the room, and lets all go on demand', async () => {
    for (const id of [A, B, C]) await put(id, 'Phare');
    let isBuilding = false;
    const { residents, opened } = residentsOf({ isOnlyOneAllowed: () => isBuilding });
    for (const id of [A, B, C]) await residents.use(id, names);
    residents.clear();
    expect([residents.count(), residents.bytes(), opened()]).toEqual([0, 0, 'abc']);
    isBuilding = true;
    for (const id of [A, B, B]) {
      expect(await residents.use(id, names)).toEqual(['Phare']);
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
        for (const id of [A, B]) expect(await residents.use(id, names)).toEqual(['Phare']);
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
    expect(await residents.use(A, names)).toBeUndefined();
    expect(lines).toEqual([]);
    await put(A, 'Phare');
    await residents.use(A, names);
    // As the clean-up does after 30 days.
    await files.lost(A, 'broken');
    expect(await residents.use(A, names)).toBeUndefined();
    expect(residents.count()).toBe(0);
  });

  it('R8 a damaged file goes, whether it shows at its opening or at a title', async () => {
    const { residents, lines } = residentsOf();
    const lost = ['index file lost', { index: 'aaaaaaaa', problem: 'broken' }];
    await put(A, 'Phare');
    const path = indexFileOf(dir, A);
    const whole = readFileSync(path);
    writeFileSync(path, whole.subarray(0, -1));
    expect(await residents.use(A, names)).toBeUndefined();
    expect([lines.at(-1), readdirSync(dir), files.count()]).toEqual([lost, [], 0]);

    await put(A, 'Phare');
    // The last block, without the end of its last line: the matcher is whole.
    const damaged = Buffer.from(readFileSync(path));
    damaged.fill(0, damaged.length - 12);
    writeFileSync(path, damaged);
    expect(await residents.use(A, names)).toBeUndefined();
    expect([lines.at(-1), readdirSync(dir), residents.count()]).toEqual([lost, [], 0]);
  });

  // A process that may read everything has no unreadable file.
  it.skipIf(process.getuid?.() === 0)(
    'R9 a file the disk refuses is forgotten, not removed',
    async () => {
      await put(A, 'Phare');
      chmodSync(indexFileOf(dir, A), 0);
      const { residents, lines } = residentsOf();
      expect(await residents.use(A, names)).toBeUndefined();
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
    expect(await residents.use(A, failing)).toBeUndefined();
    expect(await residents.use(A, names)).toEqual(['Phare Deux']);
  });

  it('R12 a title asked for by mistake fails that request, and the good file stays', async () => {
    await put(A, 'Phare');
    const { residents, lines, opened } = residentsOf();
    for (const at of [1, undefined as unknown as number]) {
      await expect(residents.use(A, ({ itemsAt }) => itemsAt([at]))).rejects.toThrow(RangeError);
    }
    expect(lines.map(([message]) => message)).toEqual(['index opened']);
    expect([readdirSync(dir), files.count()]).toEqual([[`${A}.rows`], 1]);
    expect(await residents.use(A, names)).toEqual(['Phare']);
    expect(opened()).toBe('a');
  });

  it('R10 what fails unexpectedly fails alone: the next request has its turn', async () => {
    await put(A, 'Phare');
    const { residents } = residentsOf();
    const bad = residents.use(A, () => Promise.reject(new Error('a test')));
    const good = residents.use(A, names);
    await expect(bad).rejects.toThrow('a test');
    expect(await good).toEqual(['Phare']);
  });
});
