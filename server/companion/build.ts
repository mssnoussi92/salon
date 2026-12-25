// Builds dist/companion (CMP-01; ADR-0016 §2, docs/06 §5.2): what scripts/deploy.sh uploads and
// salon-activate moves to companion/releases/<buildId>/.
//   server.mjs        the bundle (rolldown.config.ts)
//   index-worker.mjs  the worker of an index build (CMP-03a), a bundle of its own
//   tmdb-worker.mjs   the worker that asks the film database (CMP-06), another one
//   node_modules/     fastify, @fastify/rate-limit and what they need, at the lockfile's versions
//   version.json      the web build's own: one release, one buildId, which /api/v1/health reports
// `pnpm build` runs it after the web build, in which it looks for TMDB's notice (src/tmdb-notice.ts).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';
import { serverConfig, stretchConfig, workerConfig } from './rolldown.config.ts';
import { hasTmdbNotice } from './src/tmdb-notice.ts';

const DIST = fileURLToPath(new URL('../../dist', import.meta.url));
const OUT = join(DIST, 'companion');
const VERSION = join(DIST, 'web/version.json');

/** pnpm's own notes about the install; the first two hold paths of this laptop. */
const PNPM_FILES = ['.modules.yaml', '.pnpm-workspace-state-v1.json', '.pnpm', '.bin'];

if (!existsSync(VERSION)) {
  throw new Error('dist/web/version.json is missing: build the web app first (pnpm build)');
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// `hoisted`: plain folders, no links, so rsync copies what Node will read.
const deployed = mkdtempSync(join(DIST, '.companion-'));
try {
  const { status } = spawnSync(
    'pnpm',
    ['--filter', '@salon/companion', 'deploy', '--prod', '--config.node-linker=hoisted', deployed],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  if (status !== 0) throw new Error('pnpm deploy failed');
  for (const name of PNPM_FILES) {
    rmSync(join(deployed, 'node_modules', name), { recursive: true, force: true });
  }
  renameSync(join(deployed, 'node_modules'), join(OUT, 'node_modules'));
} finally {
  rmSync(deployed, { recursive: true, force: true });
}

const hasNotice = hasTmdbNotice(join(DIST, 'web'));
await build(serverConfig(hasNotice));
await build(workerConfig);
await build(stretchConfig);
copyFileSync(VERSION, join(OUT, 'version.json'));
process.stdout.write(
  'companion: dist/companion is built' +
    (hasNotice ? '\n' : ', and asks TMDB nothing: About lacks its notice or its logo (CMP-06)\n'),
);
