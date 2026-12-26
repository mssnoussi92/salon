// One file of tmdb-share.ts and the companion's own readers, for infra/bin/tmdb-share.sh:
//
//   node server/companion/bench/tmdb-share-build.ts <file to write>
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import { stretchConfig } from '../rolldown.config.ts';

export async function buildShare(file: string): Promise<void> {
  const input = fileURLToPath(new URL('tmdb-share.ts', import.meta.url));
  await build({
    ...stretchConfig,
    input,
    output: { file, format: 'esm', minify: false, comments: { jsdoc: false } },
  });
}

if (import.meta.main) {
  const [file] = process.argv.slice(2);
  if (file === undefined) throw new Error('say which file to write');
  await buildShare(file);
}
