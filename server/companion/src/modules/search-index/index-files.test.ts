// The folder of the finished files (CMP-03a; CMP-03b; DESIGN.md §10; US-37 AC4; M12 to M14), on the disk. The
// time is the test's own. Invented names only.
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IndexId } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createIndexFileMaker, indexFileOf, partFileOf } from './index-file.ts';
import { createIndexFiles, UNUSED_MS, USE_EVERY_MS } from './index-files.ts';

const MB = 1024 * 1024;
const NOW = 1_798_000_000_000;
/** The disk's own time, which the 1 s of Vitest is too short for on a busy machine. */
const SOON = { timeout: 20_000 };
const [A, B, C] = ['a', 'b', 'c'].map((digit) => digit.repeat(32)) as [IndexId, IndexId, IndexId];

let dir: string;
let now: number;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-index-files-'));
  now = NOW;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const filesOf = (budgetBytes = 10 * MB) => createIndexFiles({ dir, budgetBytes, now: () => now });
const names = (): string[] => readdirSync(dir).sort();
const usedAt = (indexId: IndexId): number =>
  Math.round(statSync(indexFileOf(dir, indexId)).mtimeMs);

/** A finished file of `titles` titles, last used so long ago. */
async function put(indexId: IndexId, { titles = 1, ago = 0 } = {}): Promise<number> {
  const maker = createIndexFileMaker([]);
  for (let at = 0; at < titles; at += 1) {
    const name = `Phare ${at}`;
    maker.add('movie', { kind: 'movie', id: String(at), name, title: name, categoryIds: [] });
  }
  const path = indexFileOf(dir, indexId);
  await maker.write(path, NOW - ago);
  utimesSync(path, (NOW - ago) / 1000, (NOW - ago) / 1000);
  return statSync(path).size;
}

describe('the first sweep', () => {
  it('M12 knows each finished file, and removes parts and files that never get better', async () => {
    await put(A, { titles: 3 });
    writeFileSync(partFileOf(dir, A), 'the start of one');
    writeFileSync(partFileOf(dir, B), '');
    writeFileSync(indexFileOf(dir, B), '{"format":3}\n');
    writeFileSync(indexFileOf(dir, C), 'cut');
    for (const name of ['notes.txt', 'x.rows', `${A}.rows.bak`]) writeFileSync(join(dir, name), '');
    const files = filesOf();
    expect(files.count()).toBe(0);
    expect((await files.sweep()).toSorted()).toEqual([A, B]);
    expect(files.count()).toBe(1);
    expect(files.get(A)).toMatchObject({ builtAt: NOW, counts: { live: 0, movie: 3, series: 0 } });
    expect(names()).toEqual([`${A}.rows`, `${A}.rows.bak`, 'notes.txt', 'x.rows'].sort());
  });

  // A process that may read everything has no unreadable file.
  it.skipIf(process.getuid?.() === 0)(
    'leaves a file that the disk does not let it read',
    async () => {
      await put(A);
      chmodSync(indexFileOf(dir, A), 0);
      const files = filesOf();
      await files.sweep();
      expect(files.get(A)).toBeUndefined();
      expect(names()).toEqual([`${A}.rows`]);
    },
  );
});

describe('a build', () => {
  it('has an empty part from its start, which becomes the file, with its size', async () => {
    const size = await put(A);
    const files = filesOf();
    const part = files.begin(B);
    expect([part, statSync(part).size, statSync(part).mode & 0o777]).toEqual([
      partFileOf(dir, B),
      0,
      0o600,
    ]);
    writeFileSync(part, 'x'.repeat(size));
    const counts = { live: 1, movie: 2, series: 3 };
    expect(await files.keep(B, { builtAt: NOW, counts })).toBe(size);
    expect(files.get(B)).toMatchObject({ builtAt: NOW, counts });
    expect(names()).toEqual([`${A}.rows`, `${B}.rows`]);
  });

  it('goes on when its empty part cannot be written, and is not kept without a part', async () => {
    const files = filesOf();
    rmSync(dir, { recursive: true });
    expect(files.begin(A)).toBe(partFileOf(dir, A));
    const file = { builtAt: NOW, counts: { live: 1, movie: 0, series: 0 } };
    await expect(files.keep(A, file)).rejects.toThrow('ENOENT');
    expect(files.count()).toBe(0);
  });
});

describe('a file that a search could not read', () => {
  it('goes when it is damaged, and is only forgotten when the disk refused it', async () => {
    for (const id of [A, B, C]) await put(id);
    const files = filesOf();
    await files.sweep();
    await files.lost(A, 'broken');
    await files.lost(B, 'unreadable');
    expect([files.get(A), files.get(B), files.count()]).toEqual([undefined, undefined, 1]);
    expect(names()).toEqual([`${B}.rows`, `${C}.rows`]);
    await files.sweep();
    expect(files.count()).toBe(2);
  });
});

describe('the clean-up', () => {
  it('M13 a file unused for 30 days goes; a use starts them again', async () => {
    await put(A, { ago: UNUSED_MS - 1 });
    await put(B, { ago: UNUSED_MS - 1 });
    const files = filesOf();
    await files.sweep();
    expect(files.count()).toBe(2);
    files.used(B);
    files.used(C);
    now += 1;
    await files.sweep();
    expect(names()).toEqual([`${B}.rows`]);
    // On the disk too, for the next start.
    await expect.poll(() => usedAt(B), SOON).toBe(NOW);
    now = NOW + UNUSED_MS;
    const next = filesOf();
    await next.sweep();
    expect([next.count(), names()]).toEqual([0, []]);
  });

  it('M13 writes a use down once an hour at most', async () => {
    await put(A);
    await put(B);
    const files = filesOf();
    await files.sweep();
    now += USE_EVERY_MS - 1;
    files.used(A);
    now += 1;
    files.used(A);
    await expect.poll(() => usedAt(A), SOON).toBe(NOW + USE_EVERY_MS);
    // B is due a minute later, and A is not: B's use, asked last, is on the disk without A's.
    now += 60_000;
    files.used(A);
    files.used(B);
    await expect.poll(() => usedAt(B), SOON).toBe(now);
    expect(usedAt(A)).toBe(NOW + USE_EVERY_MS);
  });

  it('M14 over the disk budget the longest unused goes first, never the one just built', async () => {
    const size = await put(A, { ago: 1_000 });
    await put(B, { ago: 3_000 });
    await put(C, { ago: 2_000 });
    const enough = filesOf(3 * size);
    await enough.sweep();
    expect(names()).toHaveLength(3);
    const two = filesOf(3 * size - 1);
    await two.sweep(A);
    expect(names()).toEqual([`${A}.rows`, `${C}.rows`]);
    // The one just built, though it is the longest unused and alone above the budget.
    await filesOf(size - 1).sweep(C);
    expect(names()).toEqual([`${C}.rows`]);
    expect(existsSync(indexFileOf(dir, C))).toBe(true);
  });
});
