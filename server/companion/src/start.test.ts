// The process: a real loopback socket, the build's ID from version.json, and the entry itself, run
// from source as systemd runs the bundle (SIGTERM ends it with 0).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readBuildInfo } from './build-info.ts';
import { start } from './start.ts';
import { BUILD, LAN_CLIENT, LAN_HOST, STAGING_ENV } from './test-support.ts';

const ENV = { ...STAGING_ENV, SALON_LISTEN_PORT: '0' };
const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));

let dir: string;
let versionFile: URL;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-companion-'));
  versionFile = pathToFileURL(join(dir, 'version.json'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** `GET` with the Host Caddy passes on; fetch can't set one. */
async function get(port: number, path: string): Promise<unknown> {
  const ask = request({
    host: '127.0.0.1',
    port,
    path,
    headers: { host: LAN_HOST, 'x-forwarded-for': LAN_CLIENT },
  });
  ask.end();
  const [answer] = (await once(ask, 'response')) as [NodeJS.ReadableStream];
  let text = '';
  for await (const chunk of answer) text += String(chunk);
  return JSON.parse(text);
}

describe('start', () => {
  it('listens on loopback, reports the build beside it, and closes', async () => {
    writeFileSync(versionFile, JSON.stringify({ ...BUILD, builtAt: 'x', mode: 'production' }));
    const lines: string[] = [];
    const companion = await start({ env: ENV, log: { write: (l) => lines.push(l) }, versionFile });
    expect(await get(companion.port, '/api/v1/health')).toMatchObject({ buildId: BUILD.buildId });
    companion.crashed(new Error('PASS'));
    await companion.close();
    await expect(get(companion.port, '/api/v1/health')).rejects.toThrow('ECONNREFUSED');
    const log = lines.join('');
    expect(log).toContain('companion started');
    expect(log).toContain('companion crashed');
    expect(log).not.toContain('PASS');
  });

  it('needs the version.json on the server, not on the laptop', async () => {
    const log = { write: () => true };
    await expect(start({ env: ENV, log, versionFile })).rejects.toThrow('version.json is missing');
    const companion = await start({ env: { ...ENV, SALON_INSTANCE: 'dev' }, log, versionFile });
    expect(await get(companion.port, '/api/v1/capabilities')).toMatchObject({ buildId: 'dev' });
    await companion.close();
  });
});

describe('the key of the film database (CMP-06)', () => {
  const WARNING = 'the key of the film database is missing';

  /**
   * Starts with these settings: what `health` says, now and after `then`, and the log. No index is
   * there, so nothing is asked, whatever the key.
   */
  async function run(
    more: Record<string, string>,
    then: () => void = () => undefined,
    hasTmdbNotice = true,
  ) {
    const lines: string[] = [];
    const env = { ...ENV, SALON_INSTANCE: 'dev', ...more };
    const log = { write: (line: string) => lines.push(line) };
    const companion = await start({ env, log, versionFile, hasTmdbNotice });
    const first = await get(companion.port, '/api/v1/health');
    then();
    const second = await get(companion.port, '/api/v1/health');
    await companion.close();
    return { first, second, log: lines.join('') };
  }

  it('is nowhere while SALON_TMDB is off', async () => {
    const { first, log } = await run({ SALON_TMDB: '0', SALON_TMDB_TOKEN_FILE: join(dir, 'no') });
    expect(first).not.toHaveProperty('tmdbKey');
    expect(log).not.toContain('film database');
  });

  it('missing: the start says so, and health until it is there', async () => {
    const file = join(dir, 'tmdb.token');
    const settings = { SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: file };
    const { first, second, log } = await run(settings, () => {
      writeFileSync(file, 'PASS\n');
    });
    expect(first).toMatchObject({ status: 'ok', tmdbKey: 'missing' });
    expect(second).toMatchObject({ tmdbKey: 'present' });
    expect(log).toContain(WARNING);
    expect(log).toContain('"level":"warn"');
    expect(log).not.toContain(dir);

    const later = await run(settings);
    expect(later.first).toMatchObject({ tmdbKey: 'present' });
    expect(later.log).not.toContain('film database');
    expect(JSON.stringify(later.first)).not.toContain('PASS');
  });

  it('a build whose About lacks the notice or the logo says that it asks nothing (US-73 AC6)', async () => {
    const file = join(dir, 'tmdb.token');
    writeFileSync(file, 'PASS\n');
    const settings = { SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: file };
    const { first, log } = await run(settings, undefined, false);
    expect(first).toMatchObject({ tmdbKey: 'present' });
    expect(log).toContain(
      "About lacks the film database's notice or logo: this build asks it nothing",
    );
  });

  it('an empty file and a folder are no key', async () => {
    writeFileSync(join(dir, 'empty'), '');
    for (const file of [join(dir, 'empty'), dir]) {
      const { first } = await run({ SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: file });
      expect(first).toMatchObject({ tmdbKey: 'missing' });
    }
  });
});

describe('readBuildInfo', () => {
  it.each(['', 'null', '[]', '{"buildId":1,"version":"0.2.0"}'])('refuses %j', (text) => {
    writeFileSync(versionFile, text);
    expect(readBuildInfo(versionFile)).toBeUndefined();
  });
});

describe('main', () => {
  const run = (env: Record<string, string>) =>
    spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'pipe', 'pipe'] });

  it('stops on SIGTERM with 0', async () => {
    const child = run({ ...ENV, SALON_INSTANCE: 'dev' });
    let out = '';
    for await (const chunk of child.stdout) {
      out += String(chunk);
      if (out.includes('companion started')) child.kill('SIGTERM');
    }
    if (child.exitCode === null) await once(child, 'exit');
    expect(child.exitCode).toBe(0);
  }, 20_000);

  it.each([
    ['SALON_LAN_CIDRS', 'nowhere', 'is not a list of networks (a.b.c.d/len)'],
    // M16 (CMP-03a). A folder is no key.
    [
      'SALON_INDEX_HMAC_KEY_FILE',
      tmpdir(),
      'is not a file this user can read, with a key of 32 bytes or more',
    ],
    ['SALON_INDEX_DISK_BUDGET_MB', '', 'is missing'],
  ])(
    'says what is wrong with %s and ends with 1',
    async (name, value, problem) => {
      const child = run({ ...ENV, [name]: value });
      let err = '';
      for await (const chunk of child.stderr) err += String(chunk);
      if (child.exitCode === null) await once(child, 'exit');
      expect(err).toBe(`companion: not started: ${name} ${problem}\n`);
      expect(child.exitCode).toBe(1);
    },
    20_000,
  );
});
