// tools/check-companion-build: the shape of dist/companion that the server relies on (CMP-01;
// docs/06 §3.5, §5.2; ADR-0016 §2). A build gate, after check-web-build:
//   - version.json is the web build's own: salon-activate deploys both parts under one buildId and
//     waits until /api/v1/health reports it.
//   - node_modules holds real files (rsync drops links that lead outside) and nothing of the
//     workspace or of this laptop (pnpm's notes hold its paths).
//   - it starts with the packages beside it and settings like the server's, answers
//     /api/v1/health with that buildId, and stops on SIGTERM.
//   - index-worker.mjs and tmdb-worker.mjs, which it starts by these names for an index build (CMP-03a)
//     and for the film database (CMP-06), run alone, and do nothing with a heap that nobody bounded.
//
//   node tools/check-companion-build.ts [dir] [web dir]    default dist/companion and dist/web
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { DEFAULT_DIR as WEB_DIR } from './precompress.ts';

export const COMPANION_DIR = fileURLToPath(new URL('../dist/companion', import.meta.url));

/** Each with the word it says when its heap has no limit. */
const WORKERS = { 'index-worker.mjs': '"heap-limit"', 'tmdb-worker.mjs': '"unbounded"' } as const;
const PARTS = [...Object.keys(WORKERS), 'node_modules', 'server.mjs', 'version.json'].sort();
const START_WITHIN_MS = 15_000;
const HOST = '192.0.2.11:8080';

function buildIdOf(file: string): string | undefined {
  try {
    const { buildId } = JSON.parse(readFileSync(file, 'utf8')) as { buildId?: unknown };
    return typeof buildId === 'string' ? buildId : undefined;
  } catch {
    return undefined;
  }
}

/** What is wrong with the files; empty when they are as the server needs them. */
export function checkFiles(dir: string, webDir: string): string[] {
  const missing = PARTS.filter((name) => !existsSync(join(dir, name)));
  if (missing.length > 0) return missing.map((name) => `${name} is missing (run pnpm build)`);

  const problems = readdirSync(dir)
    .filter((name) => !PARTS.includes(name))
    .map((name) => `${name}: not a part of the companion`);
  const buildId = buildIdOf(join(dir, 'version.json'));
  if (buildId === undefined || buildId !== buildIdOf(join(webDir, 'version.json'))) {
    problems.push('version.json: not the buildId of the web build (run pnpm build)');
  }
  const modules = join(dir, 'node_modules');
  for (const name of readdirSync(modules)) {
    if (name.startsWith('.') || name === '@salon') {
      problems.push(`node_modules/${name}: must not be deployed`);
    }
  }
  for (const entry of readdirSync(modules, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      problems.push(`${relative(dir, join(entry.parentPath, entry.name))}: a link`);
    }
  }
  return problems;
}

/** The buildId that health reports, asked as Caddy asks: loopback, the channel's Host. */
async function healthBuildId(port: number): Promise<unknown> {
  const ask = request({
    host: '127.0.0.1',
    port,
    path: '/api/v1/health',
    headers: { host: HOST, 'x-forwarded-for': '127.0.0.1' },
    timeout: 5000,
  });
  ask.on('timeout', () => ask.destroy(new Error('no answer')));
  ask.end();
  const [answer] = (await once(ask, 'response')) as [NodeJS.ReadableStream];
  let text = '';
  for await (const chunk of answer) text += String(chunk);
  return (JSON.parse(text) as { buildId?: unknown }).buildId;
}

/** Starts the bundle as salon-companion@staging does; the problems, empty when it works. */
export async function checkStart(dir: string): Promise<string[]> {
  const state = mkdtempSync(join(tmpdir(), 'salon-companion-check-'));
  const key = join(state, 'index-hmac.key');
  writeFileSync(key, Buffer.alloc(32, 1));
  const child = spawn(process.execPath, [join(dir, 'server.mjs')], {
    // Nothing of this shell's environment, NODE_OPTIONS and NODE_PATH above all.
    env: {
      NODE_ENV: 'production',
      SALON_INSTANCE: 'staging',
      SALON_LISTEN_HOST: '127.0.0.1',
      SALON_LISTEN_PORT: '0',
      SALON_LAN_CIDRS: '192.0.2.0/24',
      SALON_TAILNET_CIDRS: '100.64.0.0/10,fd7a:115c:a1e0::/48',
      SALON_ALLOWED_HOSTS: HOST,
      SALON_APP_ORIGINS: `http://${HOST}`,
      SALON_TRUSTED_PROXY: '127.0.0.1',
      SALON_INDEX_DIR: join(state, 'index'),
      SALON_INDEX_DISK_BUDGET_MB: '200',
      SALON_INDEX_HMAC_KEY_FILE: key,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ended = once(child, 'exit') as Promise<[number | null, string | null]>;
  const timer = setTimeout(() => child.kill('SIGKILL'), START_WITHIN_MS);
  try {
    let log = '';
    let reported: unknown;
    for await (const chunk of child.stdout) {
      log += String(chunk);
      const port = /listening at http:\/\/127\.0\.0\.1:(\d+)/.exec(log)?.[1];
      if (port === undefined || reported !== undefined) continue;
      reported = (await healthBuildId(Number(port))) ?? null;
      child.kill('SIGTERM');
    }
    const [code, signal] = await ended;
    if (reported === undefined) return ['server.mjs does not start'];
    const problems: string[] = [];
    if (reported !== buildIdOf(join(dir, 'version.json'))) {
      problems.push('/api/v1/health does not report the buildId of version.json');
    }
    if (code !== 0) problems.push(`SIGTERM ends it with ${String(code ?? signal)}, not 0`);
    return problems;
  } catch (error) {
    return [`/api/v1/health: ${(error as Error).message}`];
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    rmSync(state, { recursive: true, force: true });
  }
}

/**
 * Runs a worker without the limits that the companion gives it, so that it must end at once, and say
 * so. It is given no account and no key: there is nothing it could ask.
 */
export async function checkWorker(dir: string, name: keyof typeof WORKERS): Promise<string[]> {
  const worker = new Worker(join(dir, name), { env: {}, stdout: true, stderr: true });
  let said = '';
  worker.on('message', (message) => (said += JSON.stringify(message)));
  worker.on('error', ({ name }) => (said += name));
  const timer = setTimeout(() => void worker.terminate(), START_WITHIN_MS);
  await new Promise((resolve) => worker.once('exit', resolve));
  clearTimeout(timer);
  return said.includes(WORKERS[name])
    ? []
    : [`${name} does not refuse a heap without a limit: ${said || 'it says nothing'}`];
}

export async function main(args: readonly string[]): Promise<number> {
  const [dir = COMPANION_DIR, webDir = WEB_DIR, ...rest] = args;
  if (rest.length > 0) {
    process.stderr.write('usage: node tools/check-companion-build.ts [dir] [web dir]\n');
    return 2;
  }
  const files = checkFiles(dir, webDir);
  const problems =
    files.length > 0
      ? files
      : [
          ...(await checkWorker(dir, 'index-worker.mjs')),
          ...(await checkWorker(dir, 'tmdb-worker.mjs')),
          ...(await checkStart(dir)),
        ];
  if (problems.length === 0) {
    const buildId = buildIdOf(join(dir, 'version.json')) ?? '';
    process.stdout.write(`companion build: ${buildId} starts and reports its buildId\n`);
    return 0;
  }
  process.stderr.write(
    `companion build: ${problems.length} problem(s)\n  ${problems.join('\n  ')}\n`,
  );
  return 1;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
