// Where the answers of the film database are (CMP-06; docs/06 §3.5): a folder beside the indexes',
// `/var/lib/salon/<instance>/tmdb` on the server, and nowhere else. The backups leave it out, and
// `salon-tmdb-key --remove` deletes it.
import { existsSync, mkdirSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CompanionConfig } from '../../config.ts';

const CACHE_FILE = 'answers.bin';

export function tmdbFolder({ index }: Pick<CompanionConfig, 'index'>) {
  const dir = join(dirname(index.dir), 'tmdb');
  const cacheFile = join(dir, CACHE_FILE);
  return {
    cacheFile,
    hasCache: (): boolean => existsSync(cacheFile),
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
      for (const file of [cacheFile, `${cacheFile}.part`]) await rm(file, { force: true });
      await rmdir(dir).catch(() => undefined);
    },
  };
}
