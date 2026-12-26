// The companion's three bundles (CMP-01, CMP-03a, CMP-06; ADR-0016 §2, 04 §5.2): the server, and beside
// it the worker of an index build and that of the film database. Each is our code and the parts of
// @salon/core it uses in one file: as entries of one build they would share another, with a hash for a
// name. The packages in `dependencies` stay outside; build.ts puts them beside the server.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BuildOptions } from 'rolldown';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { dependencies } = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

const bundle = (
  input: string,
  file: string,
  define: Readonly<Record<string, string>> = {},
): BuildOptions => ({
  input: here(input),
  platform: 'node',
  external: Object.keys(dependencies),
  transform: { target: 'node26', define },
  // The advice about slow plugins is about a loaded machine, not the code (apps/web/vite.config.ts).
  checks: { bundlerTimings: false },
  // Any other warning fails the build, an import nobody declared among them (04 §7.6 G8).
  onLog(level, log) {
    if (level === 'warn') throw new Error(`rolldown: ${log.message}`);
  },
  output: {
    file: here(`../../dist/companion/${file}`),
    format: 'esm',
    // Readable stack frames in the journal; the size doesn't matter here.
    minify: false,
    // SEC-08 reads the release: what a comment shows as an example, `http://host`, is no host of ours.
    comments: { jsdoc: false },
  },
});

/** run-build.ts looks for this name beside itself. */
export const workerConfig = bundle(
  './src/modules/search-index/index-worker.ts',
  'index-worker.mjs',
);
/** And run-stretch.ts for this one. */
export const stretchConfig = bundle('./src/modules/tmdb/tmdb-worker.ts', 'tmdb-worker.mjs');

/** `hasTmdbNotice`: what build.ts found in the web build of the same release (src/tmdb-notice.ts). */
export const serverConfig = (hasTmdbNotice: boolean): BuildOptions =>
  bundle('./src/main.ts', 'server.mjs', { SALON_HAS_TMDB_NOTICE: String(hasTmdbNotice) });
