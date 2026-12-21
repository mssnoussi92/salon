import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGETS, main, measureBudgets, type Manifest } from './check-budgets.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-budgets-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** Incompressible bytes, so the measured size is the file size. */
const bytes = (n: number) => randomBytes(n);

function write(files: Record<string, string | Buffer>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

const MANIFEST: Manifest = {
  'index.html': {
    file: 'assets/index.js',
    src: 'index.html',
    isEntry: true,
    imports: ['_vendor.js'],
    css: ['assets/index.css'],
    assets: ['assets/data-worker.js', 'assets/logo.svg'],
  },
  // A static import of the entry: its CSS is entry CSS (index.html links it).
  '_vendor.js': { file: 'assets/vendor.js', css: ['assets/vendor.css'] },
  'src/settings.ts': {
    file: 'assets/settings.js',
    name: 'settings',
    src: 'src/settings.ts',
    isDynamicEntry: true,
    imports: ['_vendor.js', '_forms.js'],
    css: ['assets/settings.css'],
  },
  '_forms.js': { file: 'assets/forms.js' },
};

function writeBuild(sizes: Partial<Record<string, number>> = {}) {
  const size = (file: string, fallback: number) => bytes(sizes[file] ?? fallback);
  write({
    'index.html': '<!doctype html>',
    'assets/index.js': size('assets/index.js', 1000),
    'assets/vendor.js': size('assets/vendor.js', 2000),
    'assets/data-worker.js': size('assets/data-worker.js', 3000),
    'assets/index.css': size('assets/index.css', 400),
    'assets/vendor.css': size('assets/vendor.css', 300),
    'assets/settings.css': size('assets/settings.css', 200),
    'assets/logo.svg': size('assets/logo.svg', 500),
    'assets/settings.js': size('assets/settings.js', 700),
    'assets/forms.js': size('assets/forms.js', 800),
  });
}

describe('measureBudgets', () => {
  it('counts the entry, its static imports and the data worker as the first download', () => {
    writeBuild();
    const { measures, problems } = measureBudgets(dir, MANIFEST);
    expect(problems).toEqual([]);
    expect(measures).toEqual([
      { label: 'first-download JS', bytes: 6000, budget: BUDGETS.firstDownloadJs },
      // the entry's and its static imports' stylesheets; the lazy screen's is not one of them
      { label: 'entry CSS', bytes: 400 + 300, budget: BUDGETS.entryCss },
      { label: 'CSS, all files', bytes: 400 + 300 + 200, budget: BUDGETS.css },
      { label: 'images', bytes: 500, budget: BUDGETS.images },
      { label: 'first load', bytes: 15 + 6000 + 400 + 300 + 500, budget: BUDGETS.firstLoad },
      // the shared vendor chunk is already in the first download
      { label: 'lazy settings', bytes: 1500, budget: BUDGETS.lazyChunk },
    ]);
  });

  it('fails each budget that is exceeded', () => {
    writeBuild({
      'assets/index.js': 150_001,
      'assets/index.css': 15_001,
      'assets/settings.css': 30_000,
      'assets/logo.svg': 50_001,
      'assets/forms.js': 60_001,
    });
    const { problems } = measureBudgets(dir, MANIFEST);
    expect(problems).toEqual([
      expect.stringMatching(/^first-download JS: .* over the 150\.0 KB budget/),
      expect.stringMatching(/^entry CSS: 15\.3 KB is over the 15\.0 KB budget/),
      expect.stringMatching(/^CSS, all files: 45\.3 KB is over the 45\.0 KB budget/),
      expect.stringMatching(/^images: .* over the 50\.0 KB budget/),
      expect.stringMatching(/^lazy settings: .* over the 60\.0 KB budget/),
    ]);
  });

  it('holds the entry CSS and all the CSS to their own budgets (CHORE-BUDGET-1)', () => {
    expect(BUDGETS.entryCss).toBe(15_000);
    expect(BUDGETS.css).toBe(45_000);
    const problems = (sizes: Partial<Record<string, number>>) => {
      writeBuild(sizes);
      return measureBudgets(dir, MANIFEST).problems;
    };
    // At the limits: entry 14,700 + 300; all 15,000 + 30,000.
    expect(problems({ 'assets/index.css': 14_700, 'assets/settings.css': 30_000 })).toEqual([]);
    // One byte more in the entry breaks both lines.
    expect(problems({ 'assets/index.css': 14_701, 'assets/settings.css': 30_000 })).toEqual([
      expect.stringMatching(/^entry CSS: 15\.0 KB is over the 15\.0 KB budget/),
      expect.stringMatching(/^CSS, all files: 45\.0 KB is over the 45\.0 KB budget/),
    ]);
    // A lazy screen's CSS counts toward all the CSS only, not toward the entry or its chunk.
    expect(problems({ 'assets/settings.css': 44_301 })).toEqual([
      expect.stringMatching(/^CSS, all files: 45\.0 KB is over the 45\.0 KB budget/),
    ]);
    // An entry CSS file over today's whole-CSS ceiling fails the entry line only.
    expect(problems({ 'assets/vendor.css': 30_000 })).toEqual([
      expect.stringMatching(/^entry CSS: 30\.4 KB is over the 15\.0 KB budget/),
    ]);
  });

  it('counts a stylesheet two first-download chunks list once', () => {
    writeBuild();
    const shared: Manifest = {
      ...MANIFEST,
      '_vendor.js': { file: 'assets/vendor.js', css: ['assets/vendor.css', 'assets/index.css'] },
    };
    expect(measureBudgets(dir, shared).measures).toContainEqual({
      label: 'entry CSS',
      bytes: 400 + 300,
      budget: BUDGETS.entryCss,
    });
  });

  it('measures About’s licence list when the build has one (US-54)', () => {
    writeBuild();
    write({ 'assets/licences.json': bytes(900) });
    expect(measureBudgets(dir, MANIFEST).measures).toContainEqual({
      label: 'licence list',
      bytes: 900,
      budget: BUDGETS.licences,
    });
    write({ 'assets/licences.json': bytes(5001) });
    expect(measureBudgets(dir, MANIFEST).problems).toEqual([
      expect.stringMatching(/^licence list: 5\.0 KB is over the 5\.0 KB budget/),
    ]);
  });

  it('measures a dynamic import whose chunk Vite lists as shared (CHORE-BUDGET-2)', () => {
    writeBuild({ 'assets/forms.js': 60_001 });
    // The film page's module in a chunk the series page imports statically: no isDynamicEntry.
    const merged: Manifest = {
      ...MANIFEST,
      'index.html': {
        file: 'assets/index.js',
        isEntry: true,
        imports: ['_vendor.js'],
        dynamicImports: ['src/settings.ts', '_forms.js'],
      },
      '_forms.js': { file: 'assets/forms.js', name: 'forms' },
    };
    const { measures, problems } = measureBudgets(dir, merged);
    expect(measures).toContainEqual({
      label: 'lazy forms',
      bytes: 60_001,
      budget: BUDGETS.lazyChunk,
    });
    expect(problems).toContainEqual(expect.stringMatching(/^lazy forms: 60\.0 KB is over/));
    // Measured once, though it is also a dynamic entry's static import.
    expect(measures.filter((m) => m.label === 'lazy forms')).toHaveLength(1);
  });

  it('keeps playback engines out of the first download and gives them no lazy limit', () => {
    writeBuild({ 'assets/forms.js': 200_000 });
    const engine = 'node_modules/.pnpm/hls.js@1.7.4/node_modules/hls.js/dist/hls.mjs';
    const lazyEngine: Manifest = {
      ...MANIFEST,
      '_forms.js': { file: 'assets/forms.js', src: engine },
    };
    const lazy = measureBudgets(dir, lazyEngine);
    expect(lazy.problems).toEqual([]);
    expect(lazy.measures.at(-1)).toEqual({
      label: 'lazy settings (playback engine)',
      bytes: 700 + 200_000,
      budget: undefined,
    });

    writeBuild();
    const eager: Manifest = {
      ...MANIFEST,
      '_vendor.js': { file: 'assets/vendor.js', src: engine },
    };
    expect(measureBudgets(dir, eager).problems).toEqual([
      '_vendor.js: a playback engine is in the first download (PRD §5.1, US-43 AC2)',
    ]);
  });
});

describe('main', () => {
  it('prints the table and sets the exit code', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(main([dir])).toBe(2);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('pnpm build'));
    expect(main([dir, dir])).toBe(2);

    writeBuild();
    write({ '.vite/manifest.json': JSON.stringify(MANIFEST) });
    expect(main([dir])).toBe(0);
    expect(out).toHaveBeenCalledWith(expect.stringContaining('first-download JS'));

    expect(out).toHaveBeenCalledWith(expect.stringMatching(/entry CSS +0\.7 KB \/ 15\.0 KB/));
    expect(out).toHaveBeenCalledWith(expect.stringMatching(/CSS, all files +0\.9 KB \/ 45\.0 KB/));

    writeBuild({ 'assets/index.css': 15_001 });
    expect(main([dir])).toBe(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('entry CSS: 15.3 KB is over'));
  });
});
