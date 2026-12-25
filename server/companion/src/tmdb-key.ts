// The film database's key (CMP-06; docs/06 §3.5, §3.8; ADR-0024 §9): whether it is where it should be,
// and what TMDB said of it. The owner types it on the server with salon-tmdb-key, which asks TMDB
// whether it is good. A backup doesn't have it: after a restore it is missing, and the start's
// warning, `health` and Diagnostics say so.
//
// It is read when a stretch of a pass starts (modules/tmdb/passes.ts), and kept nowhere here.
import { accessSync, constants, readFileSync, statSync } from 'node:fs';

/**
 * `present`: a file that this companion can read, and that isn't empty. `refused`: TMDB said no to it,
 * the last time it was asked.
 */
export type TmdbKeyState = 'present' | 'missing' | 'refused';

export interface TmdbKey {
  state(): TmdbKeyState;
  /** Undefined while it is missing. */
  read(): string | undefined;
  /** TMDB said no to it. A new key comes with a restart. */
  refused(): void;
  /** It answered. */
  accepted(): void;
}

function isThere(file: string): boolean {
  try {
    accessSync(file, constants.R_OK);
    const found = statSync(file);
    return found.isFile() && found.size > 0;
  } catch {
    return false;
  }
}

export function createTmdbKey(file: string): TmdbKey {
  let isRefused = false;
  return {
    state: () => (!isThere(file) ? 'missing' : isRefused ? 'refused' : 'present'),
    read() {
      try {
        // A file ends with a line, and a header can't.
        return readFileSync(file, 'utf8').trim() || undefined;
      } catch {
        return undefined;
      }
    },
    refused() {
      isRefused = true;
    },
    accepted() {
      isRefused = false;
    },
  };
}
