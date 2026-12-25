import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { start } from '../src/start.ts';
import { appCsp, startDev, type DevServer } from './dev.ts';
import type * as Start from '../src/start.ts';

vi.mock(import('../src/start.ts'), { spy: true });

let base: string;
let dir: string;
let dev: DevServer | undefined;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-dev-'));
  dir = join(base, 'web');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Salon</title>');
  writeFileSync(join(dir, 'assets/app.js'), 'export {};');
  writeFileSync(join(base, 'outside.txt'), 'outside');
});
afterEach(async () => {
  await dev?.close();
  dev = undefined;
  rmSync(base, { recursive: true, force: true });
});

async function serve(companion: boolean): Promise<DevServer> {
  dev = await startDev({ port: 0, dir, companion, log: { write: () => true } });
  return dev;
}

describe('pnpm companion:dev', () => {
  it('serves the build as Caddy does, with the CSP of the server', async () => {
    const [origin] = (await serve(true)).origins;
    const page = await fetch(`${origin}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    const asset = await fetch(`${origin}/r/20261221-1000-abcdef1/assets/app.js`);
    expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await asset.text()).toBe('export {};');
    for (const path of ['/nothing', '/assets', '/..%2foutside.txt', '/%zz']) {
      expect((await fetch(origin + path)).status).toBe(404);
    }
  });

  it('passes /api/* to the companion, for both origins and no other', async () => {
    const { origins } = await serve(true);
    for (const origin of origins) {
      const answer = await fetch(`${origin}/api/v1/capabilities`, { headers: { origin } });
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({
        buildId: 'dev',
        appOrigins: { lan: origins[0], tailnet: origins[1] },
      });
    }
    const headers = { origin: 'http://rebind.example' };
    expect((await fetch(`${origins[0]}/api/v1/capabilities`, { headers })).status).toBe(403);
  });

  it('carries a handoff from one origin to the other (CMP-02)', async () => {
    const [tv, phone] = (await serve(true)).origins;
    const headers = { 'content-type': 'application/json' };
    const sessions = '/api/v1/handoff/sessions';
    const opened = await fetch(tv + sessions, { method: 'POST', headers, body: '{}' });
    const { code, pollToken } = (await opened.json()) as { code: string; pollToken: string };
    const poll = () =>
      fetch(`${tv}${sessions}/${code}`, { headers: { 'x-poll-token': pollToken } });
    expect((await poll()).status).toBe(204);

    const secrets = { username: 'USER', password: 'PASS' };
    const config = { baseUrl: 'http://provider.example:8080' };
    const accounts = ['One', 'Two'].map((nickname) => {
      return { sourceType: 'xtream', nickname, config, secrets };
    });
    const body = JSON.stringify({ v: 2, enc: 'none', accounts });
    const sent = await fetch(`${phone}${sessions}/${code}`, {
      method: 'PUT',
      headers: { ...headers, origin: phone },
      body,
    });
    expect(sent.status).toBe(204);
    expect(await (await poll()).text()).toBe(body);
    expect((await poll()).status).toBe(404);
  });

  it('answers 502 to /api/* until the companion listens, as Caddy does', async () => {
    const real = await vi.importActual<typeof Start>('../src/start.ts');
    let early: number | undefined;
    vi.mocked(start).mockImplementationOnce(async (options) => {
      const [origin] = (options.env['SALON_APP_ORIGINS'] ?? '').split(',');
      early = (await fetch(`${origin}/api/v1/capabilities`)).status;
      return real.start(options);
    });
    const [origin] = (await serve(true)).origins;
    expect(early).toBe(502);
    expect((await fetch(`${origin}/api/v1/capabilities`)).status).toBe(200);
  });

  it('says how long it keeps a connection itself, not how long the companion would', async () => {
    const [origin] = (await serve(true)).origins;
    const keptFor = async (path: string): Promise<string | null> =>
      (await fetch(`${origin}${path}`)).headers.get('keep-alive');
    expect(await keptFor('/')).toBe('timeout=5');
    expect(await keptFor('/api/v1/capabilities')).toBe('timeout=5');
  });

  it('answers 404 to /api/* without a companion, like static staging', async () => {
    const [origin] = (await serve(false)).origins;
    expect((await fetch(`${origin}/api/v1/capabilities`)).status).toBe(404);
  });
});

describe('appCsp', () => {
  it('fails loudly when the Caddyfile has no app CSP any more', () => {
    expect(() => appCsp('header X "y"')).toThrow('Content-Security-Policy');
  });
});
