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
