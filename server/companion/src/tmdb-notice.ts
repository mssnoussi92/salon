// TMDB's terms ask for its notice and its logo in the app that uses it (CMP-06; US-73 AC6; ADR-0024
// §9). So a release whose About doesn't have both asks nothing, key or no key: build.ts looks for them
// in the web build of the same release, and writes what it finds into the server's bundle.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Word for word, as its terms have it (docs/briefs/CMP-06.md §9). */
const TMDB_NOTICE =
  'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

/** The logo's file, `tmdb-logo-<hash>.svg` once built: no image is inlined (apps/web/vite.config.ts). */
const LOGO = /^tmdb.*\.(?:svg|png|webp)$/;

/** Whether this web build has both: a script that says the notice, and the logo. */
export function hasTmdbNotice(webDir: string): boolean {
  const names = readdirSync(webDir, { recursive: true, encoding: 'utf8' });
  return (
    names.some((name) => LOGO.test(basename(name))) &&
    names.some(
      (name) =>
        name.endsWith('.js') && readFileSync(join(webDir, name), 'utf8').includes(TMDB_NOTICE),
    )
  );
}

/** Put there by build.ts. From source there is no web build to look at: nothing is asked. */
declare const SALON_HAS_TMDB_NOTICE: boolean | undefined;
export const IS_NOTICE_BUILT =
  typeof SALON_HAS_TMDB_NOTICE !== 'undefined' && SALON_HAS_TMDB_NOTICE === true;
