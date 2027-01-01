import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkAndroidBuild, main } from './check-android-build.ts';

const ID = '20261208-0016-c56328f';
const INDEX = [
  '<!doctype html>',
  '<html lang="en"><head>',
  '<script type="module" crossorigin src="/assets/index-a.js"></script>',
  '<link rel="stylesheet" crossorigin href="/assets/index-b.css">',
  '</head><body><div id="app"></div></body></html>',
].join('\n');
const BUILD = {
  'version.json': JSON.stringify({
    version: '0.0.0',
    buildId: ID,
    builtAt: '2026-12-08T00:16:42.000Z',
    mode: 'production',
  }),
  'index.html': INDEX,
  'assets/index-a.js': 'start(window.SalonNative)',
  'assets/index-b.css': '',
  'assets/licences.json': '{"packages":[]}',
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-android-build-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function write(files: Record<string, string>): void {
  for (const [path, content] of Object.entries({ ...BUILD, ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

it('accepts the page as the APK packs it', () => {
  write({});
  expect(checkAndroidBuild(dir)).toEqual({ buildId: ID, mode: 'production', problems: [] });
});

it.each([
  ['a source map', { 'assets/index-a.js.map': '{}' }, 'assets/index-a.js.map: not in an APK'],
  [
    'the name of a map',
    { 'assets/b.js': 'x()\n//# sourceMappingURL=b.js.map' },
    'assets/b.js: names a source map',
  ],
  ['a compressed copy', { 'assets/index-a.js.gz': '' }, 'assets/index-a.js.gz: not in an APK'],
  ['a second page', { 'check/index.html': '' }, 'check/index.html: a second page'],
  ['the web’s page', { 'assets/index-a.js': 'start()' }, 'no file names SalonNative'],
  [
    'an inline script',
    { 'index.html': INDEX.replace('</head>', '<script>x()</script></head>') },
    'an inline script',
  ],
  [
    'a style attribute',
    { 'index.html': INDEX.replace('id="app"', 'id="app" style="color:red"') },
    'a style="…" attribute',
  ],
  [
    'the web’s paths',
    { 'index.html': INDEX.replace('/assets/index-b.css', `/r/${ID}/assets/index-b.css`) },
    'is not in the build',
  ],
])('refuses %s', (_name, files: Record<string, string>, problem) => {
  write(files);
  expect(checkAndroidBuild(dir).problems).toEqual([expect.stringContaining(problem)]);
});

it('sets the exit code', () => {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  expect(main([join(dir, 'gone')])).toBe(1);
  expect(err).toHaveBeenCalledWith(expect.stringContaining('is missing: build first'));
  write({});
  expect(main([dir])).toBe(0);
  expect(out).toHaveBeenCalledWith(`android build: ${ID} (production) has the expected layout\n`);
  expect(main([dir, dir])).toBe(2);
});
