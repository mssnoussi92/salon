import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findTooNew } from './check-css-floor.ts';
import { main, toLightningCssTargets, toViteTargets, viteTargets } from './targets.ts';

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

describe('toLightningCssTargets', () => {
  it('writes each version as major << 16 | minor << 8 | patch, under Lightning CSS names', () => {
    expect(
      toLightningCssTargets([
        'chrome79',
        'edge156',
        'firefox159',
        'ios16',
        'opera90',
        'safari16.4',
      ]),
    ).toEqual({
      chrome: 79 << 16,
      edge: 156 << 16,
      firefox: 159 << 16,
      ios_saf: 16 << 16,
      opera: 90 << 16,
      safari: (16 << 16) | (4 << 8),
    });
    expect(toLightningCssTargets(['safari16.4.1'])).toEqual({ safari: (16 << 16) | (4 << 8) | 1 });
  });

  it('keeps the oldest version of a browser named twice', () => {
    expect(toLightningCssTargets(['chrome120', 'chrome79', 'chrome88'])).toEqual({
      chrome: 79 << 16,
    });
  });

  it('refuses a target it cannot map', () => {
    expect(() => toLightningCssTargets(['es2019'])).toThrow('has no Lightning CSS browser');
    expect(() => toLightningCssTargets(['node22'])).toThrow('has no Lightning CSS browser');
    expect(() => toLightningCssTargets(['chrome'])).toThrow('has no Lightning CSS browser');
  });

  describe('in a Vite build of a CSS Module (BUG-CSS-IS-1)', () => {
    let dir: string | undefined;
    afterEach(() => {
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    });

    /** rows.module.css's focused-row rule: a selector list holding :global(). */
    const ROWS = [
      ":root[data-ui='tv'] .episode:global(.is-focused) .secondary,",
      ":root[data-ui='tv'] .channel:global(.is-focused) .secondary {",
      '  color: inherit;',
      '}',
    ].join('\n');

    /** Builds the module with apps/web/vite.config.ts's CSS settings; returns the CSS it wrote. */
    async function builtCss(lightningcss: { targets?: object }): Promise<string> {
      dir = mkdtempSync(join(tmpdir(), 'salon-css-targets-'));
      writeFileSync(join(dir, 'index.html'), '<script type="module" src="/main.js"></script>');
      writeFileSync(join(dir, 'main.js'), "import s from './rows.module.css';\nconsole.log(s);\n");
      writeFileSync(join(dir, 'rows.module.css'), ROWS);
      const out = join(dir, 'out');
      await build({
        root: dir,
        configFile: false,
        logLevel: 'silent',
        css: { transformer: 'lightningcss', lightningcss },
        build: { outDir: out, target: viteTargets() },
      });
      return readdirSync(out, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.css'))
        .map((file) => readFileSync(join(out, file), 'utf8'))
        .join('');
    }

    it("without them, Vite's default targets write the list as :is(…) (the bug)", async () => {
      expect(findTooNew(await builtCss({}))).toEqual([
        expect.stringMatching(/^:is\(\) needs Chromium 88/),
      ]);
    });

    it('with the .browserslistrc targets, the list stays plain and Chromium 79 reads it', async () => {
      const css = await builtCss({ targets: toLightningCssTargets(viteTargets()) });
      expect(findTooNew(css)).toEqual([]);
      expect(css).toMatch(/\.is-focused [^,{]*secondary,[^{]*\.is-focused [^,{]*secondary\{/);
    });
  });
});
