// The companion's build gate against small builds: the files, then stand-ins for its two workers and for
// server.mjs that start, answer and stop as each case asks. The real bundles are checked by
// `pnpm build:check` itself.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkFiles, checkStart, checkWorker, main } from './check-companion-build.ts';

const ID = '20261221-1000-abcdef1';
const SERVER = (health: string, onTerm = 'process.exit(0)') => `
import { createServer } from 'node:http';
const server = createServer((request, answer) => {
  if (request.headers.host !== process.env.SALON_ALLOWED_HOSTS) answer.writeHead(421);
  answer.end(${health});
});
server.listen(0, process.env.SALON_LISTEN_HOST, () => {
  console.log('listening at http://127.0.0.1:' + server.address().port);
});
process.on('SIGTERM', () => ${onTerm});
`;
const GOOD = SERVER(`JSON.stringify({ buildId: '${ID}' })`);
const WORKER = `
import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ type: 'end', end: { ok: false, error: { details: 'heap-limit' } } });
`;
const STRETCH = `
import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ type: 'unbounded' });
`;

let base: string;
let dir: string;
let web: string;

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-companion-build-'));
  dir = join(base, 'companion');
  web = join(base, 'web');
  const version = JSON.stringify({ version: '0.0.0', buildId: ID });
  write(join(web, 'version.json'), version);
  write(join(dir, 'version.json'), version);
  write(join(dir, 'server.mjs'), GOOD);
  write(join(dir, 'index-worker.mjs'), WORKER);
  write(join(dir, 'tmdb-worker.mjs'), STRETCH);
  write(join(dir, 'node_modules/fastify/package.json'), '{}');
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

describe('checkFiles', () => {
  it('accepts the five parts', () => {
    expect(checkFiles(dir, web)).toEqual([]);
  });

  it('names every missing part', () => {
    expect(checkFiles(join(base, 'none'), web)).toEqual([
      'index-worker.mjs is missing (run pnpm build)',
      'node_modules is missing (run pnpm build)',
      'server.mjs is missing (run pnpm build)',
      'tmdb-worker.mjs is missing (run pnpm build)',
      'version.json is missing (run pnpm build)',
    ]);
  });

  it('refuses the buildId of another build, and none', () => {
    const problem = 'version.json: not the buildId of the web build (run pnpm build)';
    write(join(dir, 'version.json'), '{"buildId":"20261220-1000-abcdef1"}');
    expect(checkFiles(dir, web)).toEqual([problem]);
    write(join(dir, 'version.json'), 'not JSON');
    write(join(web, 'version.json'), 'not JSON');
    expect(checkFiles(dir, web)).toEqual([problem]);
  });

  it("refuses links, workspace code, pnpm's notes and anything else beside the parts", () => {
    write(join(dir, 'notes.txt'), '');
    write(join(dir, 'node_modules/.modules.yaml'), '');
    write(join(dir, 'node_modules/@salon/core/index.ts'), '');
    symlinkSync('../fastify', join(dir, 'node_modules/@salon/link'));
    expect(checkFiles(dir, web).sort()).toEqual([
      'node_modules/.modules.yaml: must not be deployed',
      'node_modules/@salon/link: a link',
      'node_modules/@salon: must not be deployed',
      'notes.txt: not a part of the companion',
    ]);
  });
});

describe.each(['index-worker.mjs', 'tmdb-worker.mjs'] as const)('checkWorker, %s', (name) => {
  it('runs it, and hears that it refuses a heap without a limit', async () => {
    expect(await checkWorker(dir, name)).toEqual([]);
  });

  it.each([
    ['starts a build', `import 'node:fs';`, 'it says nothing'],
    ['needs a file that is not there', `import './chunk-1.mjs';`, 'Error'],
  ])('says when it %s', async (_case, code, said) => {
    write(join(dir, name), code);
    const [problem, ...others] = await checkWorker(dir, name);
    expect(problem).toContain(`${name} does not refuse a heap without a limit: `);
    expect(problem).toContain(said);
    expect(others).toEqual([]);
  });
});

describe('checkStart', () => {
  it('starts it, reads its buildId and stops it', async () => {
    expect(await checkStart(dir)).toEqual([]);
  });

  it.each([
    ['does not start', 'process.exit(1);', 'server.mjs does not start'],
    [
      'reports another build',
      SERVER(`'{"buildId":"other"}'`),
      '/api/v1/health does not report the buildId of version.json',
    ],
    [
      'fails on SIGTERM',
      SERVER(`JSON.stringify({ buildId: '${ID}' })`, 'process.exit(3)'),
      'SIGTERM ends it with 3, not 0',
    ],
    ['answers no JSON', SERVER(`'<html>'`), '/api/v1/health: '],
  ])('says when it %s', async (_name, code, problem) => {
    write(join(dir, 'server.mjs'), code);
    const problems = await checkStart(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(problem);
  });
});

describe('main', () => {
  it('ends with 0, 1 or 2', async () => {
    let out = '';
    let err = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((text) => Boolean((out += String(text))));
    vi.spyOn(process.stderr, 'write').mockImplementation((text) => Boolean((err += String(text))));
    expect(await main([dir, web])).toBe(0);
    expect(out).toBe(`companion build: ${ID} starts and reports its buildId\n`);
    rmSync(join(dir, 'server.mjs'));
    expect(await main([dir, web])).toBe(1);
    expect(err).toContain('1 problem(s)\n  server.mjs is missing');
    expect(await main([dir, web, 'more'])).toBe(2);
  });
});
