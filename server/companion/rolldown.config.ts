// The companion's two bundles (CMP-01, CMP-03a; ADR-0016 §2, 04 §5.2): the server, and the worker of
// an index build beside it. Each is our code and the parts of @salon/core it uses in one file: as
// two entries of one build they would share a third, with a hash for a name. The packages in
// `dependencies` stay outside; build.ts puts them beside the server.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BuildOptions } from 'rolldown';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { dependencies } = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

const bundle = (input: string, file: string): BuildOptions => ({
  input: here(input),
  platform: 'node',
  external: Object.keys(dependencies),
  transform: { target: 'node26' },
  // Any warning fails the build, an import nobody declared among them (04 §7.6 G8).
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
export default bundle('./src/main.ts', 'server.mjs');
