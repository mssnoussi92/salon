// Where the answers of the film database are (CMP-06, CMP-08; docs/06 §3.5): a folder beside the indexes',
// `/var/lib/salon/<instance>/tmdb` on the server, and nowhere else. The backups leave it out, and
// `salon-tmdb-key --remove` deletes it.
import { existsSync, mkdirSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CompanionConfig } from '../../config.ts';
import { CACHE_FILES } from './cache.ts';

export function tmdbFolder({ index }: Pick<CompanionConfig, 'index'>) {
  const dir = join(dirname(index.dir), 'tmdb');
  const [cacheFile, before] = CACHE_FILES.map((name) => join(dir, name)) as [string, string];
  return {
    cacheFile,
    /** One of them: after a new release there is only the file of the one before. */
    hasCache: (): boolean => existsSync(cacheFile) || existsSync(before),
    /** Rejects nothing: a stretch says that it can't save. */
    make(): void {
      try {
        mkdirSync(dir, { mode: 0o700, recursive: true });
      } catch {
        // The first stretch ends with `disk`.
      }
    },
    /** With the setting off. Only what is ours: the folder goes when nothing else is in it. */
    async remove(): Promise<void> {
      for (const file of [cacheFile, before]) {
        for (const one of [file, `${file}.part`]) await rm(one, { force: true });
      }
      await rmdir(dir).catch(() => undefined);
    },
  };
}
