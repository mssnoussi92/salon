// The companion's bundle (CMP-01; ADR-0016 §2, 04 §5.2): our code and the parts of @salon/core it
// uses in one file. The packages in `dependencies` stay outside; build.ts puts them beside it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BuildOptions } from 'rolldown';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { dependencies } = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

const config: BuildOptions = {
  input: here('./src/main.ts'),
  platform: 'node',
  external: Object.keys(dependencies),
  transform: { target: 'node26' },
  // Any warning fails the build, an import nobody declared among them (04 §7.6 G8).
  onLog(level, log) {
    if (level === 'warn') throw new Error(`rolldown: ${log.message}`);
  },
  output: {
    file: here('../../dist/companion/server.mjs'),
    format: 'esm',
    // Readable stack frames in the journal; the size doesn't matter here.
    minify: false,
  },
};

export default config;
