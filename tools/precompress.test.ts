import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkPrecompressed,
  gzipSibling,
  main,
  MIN_BYTES,
  precompress,
  transferSize,
} from './precompress.ts';

const BIG_JS = `export const a = "${'salon '.repeat(400)}";\n`;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-precompress-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function write(files: Record<string, string | Buffer>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

describe('gzipSibling and transferSize', () => {
  it('compresses text files above 1 KB only, and only when gzip is smaller', () => {
    expect(gzipSibling('a.js', Buffer.from(BIG_JS))).toBeDefined();
    expect(gzipSibling('a.js', Buffer.alloc(MIN_BYTES, 'a'))).toBeUndefined();
    expect(gzipSibling('a.png', Buffer.from(BIG_JS))).toBeUndefined();
    expect(gzipSibling('a.woff2', Buffer.from(BIG_JS))).toBeUndefined();
    expect(gzipSibling('a.json', randomBytes(2000))).toBeUndefined();
  });

  it('counts the .gz when there is one, the file otherwise', () => {
    const big = Buffer.from(BIG_JS);
    expect(transferSize('a.js', big)).toBe(gzipSibling('a.js', big)?.length);
    expect(transferSize('a.js', Buffer.from('small'))).toBe(5);
  });
});

describe('precompress and checkPrecompressed', () => {
  it('writes .gz siblings that the check accepts', () => {
    write({
      'index.html': '<!doctype html>',
      'assets/a.js': BIG_JS,
      '.vite/manifest.json': BIG_JS,
    });
    const { written, problems } = precompress(dir);
    expect(problems).toEqual([]);
    expect(written).toEqual([join('.vite', 'manifest.json.gz'), join('assets', 'a.js.gz')]);
    expect(gunzipSync(readFileSync(join(dir, 'assets/a.js.gz'))).toString()).toBe(BIG_JS);
    expect(existsSync(join(dir, 'index.html.gz'))).toBe(false);
    expect(checkPrecompressed(dir)).toEqual([]);
  });

  it('refuses Brotli files and writes none', () => {
    write({ 'assets/a.js': BIG_JS, 'assets/a.js.br': 'x' });
    expect(precompress(dir).problems).toEqual([
      `${join('assets', 'a.js.br')}: a Brotli file; the build is gzip only (04 §1.5 B5)`,
    ]);
    expect(checkPrecompressed(dir)).toEqual([
      `${join('assets', 'a.js.br')}: a Brotli file; the build is gzip only (04 §1.5 B5)`,
    ]);
  });

  it('reports missing, stale and unexpected .gz files', () => {
    write({
      'missing.js': BIG_JS,
      'stale.js': BIG_JS,
      'stale.js.gz': 'not gzip',
      'small.js': 'tiny',
      'small.js.gz': 'x',
      'orphan.css.gz': 'x',
    });
    expect(checkPrecompressed(dir)).toEqual([
      'missing.js: no .gz sibling (run pnpm build)',
      'orphan.css.gz: unexpected (no source, or a source that needs none)',
      'small.js.gz: unexpected (no source, or a source that needs none)',
      "stale.js.gz: stale, it doesn't match its source",
    ]);
  });
});

describe('main', () => {
  it('writes, then checks, with exit codes', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    write({ 'a.js': BIG_JS });
    expect(main(['--check', dir])).toBe(1);
    expect(main([dir])).toBe(0);
    expect(main(['--check', dir])).toBe(0);
    write({ 'a.js.br': 'x' });
    expect(main([dir])).toBe(1);
    expect(main(['--check', dir])).toBe(1);
    expect(main(['--fast', dir])).toBe(2);
    expect(main([dir, dir])).toBe(2);
    expect(out).toHaveBeenCalledWith('precompress: 1 .gz file(s) written\n');
    expect(err).toHaveBeenCalledWith(expect.stringContaining('Brotli'));
  });
});
