// The film database's key (CMP-06; docs/06 §3.5, §3.8; ADR-0024 §9): whether it is where it should be,
// and what TMDB said of it. The owner types it on the server with salon-tmdb-key, which asks TMDB
// whether it is good. A backup doesn't have it: after a restore it is missing, and the start's
// warning, `health` and Diagnostics say so.
//
// It is read when a stretch of a pass starts (modules/tmdb/passes.ts), at each question of a page about
// its actors (modules/people/people.ts) and when its state is asked, and kept nowhere here.
import { readFileSync } from 'node:fs';

/**
 * `present`: a file that this companion can read, and that isn't blank. `refused`: TMDB said no to it,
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

export function createTmdbKey(file: string): TmdbKey {
  let isRefused = false;
  const read = (): string | undefined => {
    try {
      // A file ends with a line, and a header can't.
      return readFileSync(file, 'utf8').trim() || undefined;
    } catch {
      return undefined;
    }
  };
  return {
    state: () => (read() === undefined ? 'missing' : isRefused ? 'refused' : 'present'),
    read,
    refused() {
      isRefused = true;
    },
    accepted() {
      isRefused = false;
    },
  };
}
