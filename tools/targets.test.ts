import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, toViteTargets, viteTargets } from './targets.ts';

describe('toViteTargets', () => {
  it('keeps the oldest version of each engine, lower ends of ranges, without trailing .0', () => {
    const browsers = [
      'chrome 80',
      'chrome 79',
      'and_chr 143',
      'edge 156',
      'firefox 159',
      'ios_saf 16.6-16.7',
      'ios_saf 16.0',
      'safari 17',
      'safari 16.4',
    ];
    expect(toViteTargets(browsers)).toEqual([
      'chrome79',
      'edge156',
      'firefox159',
      'ios16',
      'safari16.4',
    ]);
  });

  it('refuses a browser family it cannot map, an unreadable version, or nothing', () => {
    expect(() => toViteTargets(['samsung 29'])).toThrow('has no Vite engine');
    expect(() => toViteTargets(['chrome all'])).toThrow("can't read the version");
    expect(() => toViteTargets([])).toThrow('selects no browser');
  });
});

describe('viteTargets', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reads the repository .browserslistrc: Chromium 79 and Safari 16 (04 §1.5 B1)', () => {
    expect(viteTargets()).toEqual(expect.arrayContaining(['chrome79', 'ios16', 'safari16']));
  });

  it('reads another config file, and ignores a BROWSERSLIST environment variable', () => {
    dir = mkdtempSync(join(tmpdir(), 'salon-targets-'));
    const config = join(dir, '.browserslistrc');
    writeFileSync(config, '# a comment\nchrome >= 120\n');
    vi.stubEnv('BROWSERSLIST', 'chrome >= 130');
    expect(viteTargets(config)).toEqual(['chrome120']);
  });

  it('prints the targets from the command line', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(main()).toBe(0);
    expect(out).toHaveBeenCalledWith(expect.stringContaining('chrome79\n'));
  });
});
