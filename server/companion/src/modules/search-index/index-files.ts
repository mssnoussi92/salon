// The folder of the finished index files (CMP-03a; DESIGN.md §10; US-37 AC4): which are there, read
// once from their first lines, and the clean-up. A file's modification time is its last use, so
// nothing else has to be kept beside it. A file nobody here made is left alone.
import { writeFileSync } from 'node:fs';
import { readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { parseIndexId, type IndexId } from '@salon/core/domain';
import { fillFileOf, indexFileOf, keepPart, partFileOf, readIndexHeader } from './index-file.ts';
import type { IndexFile, IndexFiles } from './types.ts';

/** US-37 AC4: "It's deleted after 30 days without use." */
export const UNUSED_MS = 30 * 24 * 60 * 60_000;
/** A use is written down once an hour at most. */
export const USE_EVERY_MS = 60 * 60_000;
/** To fill a file takes seconds. What has stood beside one for so long was left behind. */
const FILLING_MS = 10 * 60_000;

export interface IndexFilesDeps {
  /** It is there: config.ts opened it. */
  readonly dir: string;
  readonly budgetBytes: number;
  readonly now: () => number;
}

interface KnownFile extends IndexFile {
  readonly bytes: number;
  usedAt: number;
}

export function createIndexFiles({ dir, budgetBytes, now }: IndexFilesDeps): IndexFiles {
  const known = new Map<IndexId, KnownFile>();

  const remove = async (indexId: IndexId): Promise<void> => {
    known.delete(indexId);
    await rm(indexFileOf(dir, indexId), { force: true });
  };

  /** What a filling left behind; not one that writes now. */
  async function dropLeft(filling: string): Promise<void> {
    const { mtimeMs } = await stat(filling).catch(() => ({ mtimeMs: Infinity }));
    if (now() - mtimeMs >= FILLING_MS) await rm(filling, { force: true });
  }

  async function learn(indexId: IndexId): Promise<void> {
    const path = indexFileOf(dir, indexId);
    const header = await readIndexHeader(path);
    if (header.ok) {
      const { builtAt, rules, counts, filledAt } = header.value;
      const { size, mtimeMs } = await stat(path);
      known.set(indexId, { builtAt, rules, counts, filledAt, bytes: size, usedAt: mtimeMs });
      // What the disk refuses to read may be good. The others never get better.
    } else if (header.error !== 'unreadable') await remove(indexId);
  }

  return {
    get: (indexId) => known.get(indexId),
    all: () => [...known],

    begin(indexId) {
      const part = partFileOf(dir, indexId);
      try {
        writeFileSync(part, '', { mode: 0o600 });
      } catch {
        // The build will say what is wrong with the disk.
      }
      return part;
    },

    async keep(indexId, { builtAt, rules, counts }) {
      await keepPart(dir, indexId);
      const { size } = await stat(indexFileOf(dir, indexId));
      known.set(indexId, { builtAt, rules, counts, bytes: size, usedAt: now() });
      return size;
    },

    used(indexId) {
      const file = known.get(indexId);
      const at = now();
      if (file === undefined || at - file.usedAt < USE_EVERY_MS) return;
      file.usedAt = at;
      // Without it the file goes a little early, and is built again.
      utimes(indexFileOf(dir, indexId), at / 1000, at / 1000).catch(() => undefined);
    },

    async lost(indexId, problem) {
      if (problem === 'unreadable') known.delete(indexId);
      else await remove(indexId);
    },

    async fill(indexId, { builtAt, filledAt }) {
      const filling = fillFileOf(dir, indexId);
      if (known.get(indexId)?.builtAt !== builtAt) return rm(filling, { force: true });
      const { size } = await stat(filling);
      const path = indexFileOf(dir, indexId);
      await rename(filling, path);
      const file = known.get(indexId);
      // The clean-up has removed it meanwhile.
      if (file === undefined) return rm(path, { force: true });
      known.set(indexId, { ...file, filledAt, bytes: size });
      // Nobody used it: its 30 days go on.
      await utimes(path, file.usedAt / 1000, file.usedAt / 1000);
    },

    async forgetFilled() {
      for (const [indexId, { filledAt }] of known) {
        if (filledAt !== undefined) await remove(indexId);
      }
      for (const name of await readdir(dir)) {
        if (/^[0-9a-f]+\.fill$/.test(name)) await rm(join(dir, name), { force: true });
      }
    },

    async sweep(justBuilt) {
      const parts: IndexId[] = [];
      for (const name of await readdir(dir)) {
        const [, stem = '', kind] = /^([^.]+)\.(rows|part|fill)$/.exec(name) ?? [];
        const indexId = parseIndexId(stem);
        if (indexId === null) continue;
        if (kind === 'fill') await dropLeft(fillFileOf(dir, indexId));
        else if (kind === 'part') {
          parts.push(indexId);
          await rm(partFileOf(dir, indexId), { force: true });
        } else if (!known.has(indexId)) await learn(indexId);
      }
      let bytes = 0;
      for (const file of known.values()) bytes += file.bytes;
      const longestUnusedFirst = [...known].sort(([, a], [, b]) => a.usedAt - b.usedAt);
      for (const [indexId, file] of longestUnusedFirst) {
        const isUnused = now() - file.usedAt >= UNUSED_MS;
        if (indexId === justBuilt || (!isUnused && bytes <= budgetBytes)) continue;
        bytes -= file.bytes;
        await remove(indexId);
      }
      return parts;
    },

    count: () => known.size,
  };
}
