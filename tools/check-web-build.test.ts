import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkWebBuild, main } from './check-web-build.ts';

const ID = '20261208-0016-c56328f';
const VERSION = {
  version: '0.0.0',
  buildId: ID,
  builtAt: '2026-12-08T00:16:42.000Z',
  mode: 'production',
};
/** tools/licences.ts's file, with a made-up package. */
const LICENCES = {
  packages: [
    { name: 'some-lib', version: '1.2.3', license: 'MIT', copyright: ['Copyright (c) A. Author'] },
  ],
};
const INDEX = [
  '<!doctype html>',
  '<!-- a comment with <script>inline()</script> is ignored -->',
  '<html lang="en"><head>',
  `<script type="module" crossorigin src="/r/${ID}/assets/index-a.js"></script>`,
  `<link rel="stylesheet" crossorigin href="/r/${ID}/assets/index-b.css">`,
  '<link rel="icon" href="/favicon.svg">',
  '</head><body><div id="app"></div></body></html>',
].join('\n');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-web-build-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function write(files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

function writeBuild(overrides: Record<string, string> = {}) {
  write({
    'version.json': JSON.stringify(VERSION),
    'index.html': INDEX,
    'assets/index-a.js': '',
    'assets/index-b.css': '',
    'assets/licences.json': JSON.stringify(LICENCES),
    'favicon.svg': '<svg/>',
    ...overrides,
  });
}

describe('checkWebBuild', () => {
  it('accepts the expected layout', () => {
    writeBuild();
    expect(checkWebBuild(dir)).toEqual({ buildId: ID, mode: 'production', problems: [] });
  });

  it('reports a missing build', () => {
    expect(checkWebBuild(dir).problems).toEqual([
      'version.json is missing',
      'index.html is missing',
      'assets/licences.json is missing (tools/licences.ts, US-54)',
    ]);
  });

  it.each([
    ['not JSON', '{', 'assets/licences.json is not valid JSON'],
    ['an array', '[]', 'assets/licences.json: not an object'],
    ['no package list', '{"packages":{}}', '`packages` is not a list'],
    [
      'a package without its licence',
      JSON.stringify({ packages: [{ name: 'some-lib', version: '1.2.3', copyright: [] }] }),
      'package 0 lacks a name, a version, a licence or its copyright lines',
    ],
    [
      'copyright lines that are not text',
      JSON.stringify({ packages: [{ ...LICENCES.packages[0], copyright: [1] }] }),
      'package 0 lacks',
    ],
  ])('the licence list with %s (US-54)', (_name, content, problem) => {
    writeBuild({ 'assets/licences.json': content });
    expect(checkWebBuild(dir).problems).toEqual([expect.stringContaining(problem)]);
  });

  it('accepts a build that ships no package at all', () => {
    writeBuild({ 'assets/licences.json': '{"packages":[]}' });
    expect(checkWebBuild(dir).problems).toEqual([]);
  });

  it.each([
    ['not JSON', '{', 'version.json is not valid JSON'],
    ['an array', '[]', 'version.json is not an object'],
    ['no version', { ...VERSION, version: '' }, '`version` is missing'],
    ['a bad buildId', { ...VERSION, buildId: '2026-12-08-abc' }, '`buildId` is not YYYYMMDD-HHMM'],
    ['a bad builtAt', { ...VERSION, builtAt: 'yesterday' }, '`builtAt` is not an ISO 8601 time'],
    ['another minute', { ...VERSION, builtAt: '2026-12-08T00:17:00Z' }, 'UTC minute of `builtAt`'],
    ['an unknown mode', { ...VERSION, mode: 'development' }, '`mode` is neither'],
  ])('version.json with %s', (_name, content, problem) => {
    writeBuild({ 'version.json': typeof content === 'string' ? content : JSON.stringify(content) });
    expect(checkWebBuild(dir).problems).toEqual([expect.stringContaining(problem)]);
  });

  it('compares the buildId with builtAt in UTC, whatever offset builtAt is written with', () => {
    writeBuild({
      'version.json': JSON.stringify({ ...VERSION, builtAt: '2026-12-08T01:16:00+01:00' }),
    });
    expect(checkWebBuild(dir).problems).toEqual([]);
  });

  it.each([
    ['an inline script', '<script>start()</script>', 'an inline script'],
    [
      'a script with a body',
      `<script src="/r/${ID}/assets/index-a.js">x()</script>`,
      'an inline script',
    ],
    ['a style element', '<style>body{}</style>', 'a <style> element'],
    ['a style attribute', '<div style="color:red"></div>', 'a style="…" attribute'],
    ['an event handler', '<body onload="start()">', 'an on…="…" handler'],
    ['another origin', '<script src="http://cdn.example/x.js"></script>', 'is not on our origin'],
    ['a protocol-relative URL', '<link href="//cdn.example/x.css">', 'is not on our origin'],
    ['a missing asset', `<link href="/r/${ID}/assets/gone.css">`, 'is not in the build'],
    ['a missing root file', '<link href="/apple-touch-icon.png">', 'is not in the build'],
    ['an unversioned asset', '<script src="/assets/index-a.js"></script>', 'is not under /r/'],
    ['another build', '<script src="/r/20250101-0000-abcdef0/a.js"></script>', 'is not under /r/'],
  ])('index.html with %s', (_name, html, problem) => {
    writeBuild({ 'index.html': INDEX.replace('</head>', `${html}</head>`) });
    expect(checkWebBuild(dir).problems).toEqual([expect.stringContaining(problem)]);
  });
});

describe('main', () => {
  it('sets the exit code', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(main([dir])).toBe(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('version.json is missing'));
    writeBuild();
    expect(main([dir])).toBe(0);
    expect(out).toHaveBeenCalledWith(`web build: ${ID} (production) has the expected layout\n`);
    expect(main([dir, dir])).toBe(2);
  });
});
