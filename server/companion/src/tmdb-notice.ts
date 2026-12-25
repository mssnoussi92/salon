// TMDB's terms ask for its notice in the app that uses it (CMP-06; US-73 AC6; ADR-0024 §9). So a release
// whose About doesn't have it asks nothing, key or no key: build.ts looks for the words in the web build
// of the same release, and writes what it finds into the server's bundle.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Word for word, as its terms have it (docs/briefs/CMP-06.md §9). */
export const TMDB_NOTICE =
  'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

/** Whether a script of this web build says it. */
export const hasTmdbNotice = (webDir: string): boolean =>
  readdirSync(webDir, { recursive: true, encoding: 'utf8' }).some(
    (name) =>
      name.endsWith('.js') && readFileSync(join(webDir, name), 'utf8').includes(TMDB_NOTICE),
  );

/** Put there by build.ts. From source there is no web build to look at: nothing is asked. */
declare const SALON_HAS_TMDB_NOTICE: boolean | undefined;
export const IS_NOTICE_BUILT =
  typeof SALON_HAS_TMDB_NOTICE !== 'undefined' && SALON_HAS_TMDB_NOTICE === true;
