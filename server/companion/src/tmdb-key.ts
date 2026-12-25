// Whether the film database's key is where it should be (CMP-06 PR 3; docs/06 §3.8; ADR-0024 §9).
// The owner types it on the server with salon-tmdb-key, which asks TMDB whether it is good. A backup
// doesn't have it: after a restore it is missing, and the start's warning, `health` and Diagnostics
// say so. Nothing here reads what the file holds.
import { accessSync, constants, statSync } from 'node:fs';

/** `present`: a file that this companion can read, and that isn't empty. */
export type TmdbKeyState = 'present' | 'missing';

export function tmdbKeyState(file: string): TmdbKeyState {
  try {
    accessSync(file, constants.R_OK);
    const found = statSync(file);
    return found.isFile() && found.size > 0 ? 'present' : 'missing';
  } catch {
    return 'missing';
  }
}
