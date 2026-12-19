import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createLogger } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { buildStamp, isBuildMode, toBuildMode, versionJson } from './version-json.ts';

const AT = new Date('2026-12-08T00:16:42.123Z');
const STAMP = buildStamp({ version: '0.1.0', at: AT, sha: 'c56328f' });

describe('buildStamp and toBuildMode', () => {
  it('takes the buildId and builtAt from one clock reading', () => {
    expect(STAMP).toEqual({
      version: '0.1.0',
      buildId: '20261208-0016-c56328f',
      builtAt: '2026-12-08T00:16:42.123Z',
    });
  });

  it('accepts production and test only (ADR-0009 §4)', () => {
    expect(isBuildMode('production')).toBe(true);
    expect(isBuildMode('development')).toBe(false);
    expect(toBuildMode('test')).toBe('test');
    expect(() => toBuildMode('staging')).toThrow('build mode "staging"');
  });
});

describe('versionJson', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  async function buildWith(mode: string) {
    dir = mkdtempSync(join(tmpdir(), 'salon-version-json-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>');
    await build({
      root: dir,
      mode,
      configFile: false,
      logLevel: 'silent',
      customLogger: createLogger('silent'),
      plugins: [versionJson(STAMP)],
      build: { outDir: join(dir, 'out') },
    });
    return join(dir, 'out');
  }

  it('writes version.json with the mode at the root of the build, next to index.html', async () => {
    const out = await buildWith('test');
    expect(JSON.parse(readFileSync(join(out, 'version.json'), 'utf8'))).toEqual({
      ...STAMP,
      mode: 'test',
    });
    expect(existsSync(join(out, 'assets', 'version.json'))).toBe(false);
  });

  it('refuses to build in another mode', async () => {
    expect(versionJson(STAMP).apply).toBe('build');
    await expect(buildWith('development')).rejects.toThrow('build mode "development"');
  });
});
