import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUDGETS,
  LAZY_PARTS,
  main,
  measureBudgets,
  type LazyPart,
  type Manifest,
} from './check-budgets.ts';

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

/** The sizes alone: the parts kept out by name have tests of their own. */
const measured = (manifest = MANIFEST) => measureBudgets(dir, manifest, []);

describe('measureBudgets', () => {
  it('counts the entry, its static imports and the data worker as the first download', () => {
    writeBuild();
    const { measures, problems } = measured();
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
      'assets/settings.css': 49_000,
      'assets/logo.svg': 50_001,
      'assets/forms.js': 60_001,
    });
    const { problems } = measured();
    expect(problems).toEqual([
      expect.stringMatching(/^first-download JS: .* over the 150\.0 KB budget/),
      expect.stringMatching(/^entry CSS: 15\.3 KB is over the 15\.0 KB budget/),
      expect.stringMatching(/^CSS, all files: 64\.3 KB is over the 64\.0 KB budget/),
      expect.stringMatching(/^images: .* over the 50\.0 KB budget/),
      expect.stringMatching(/^lazy settings: .* over the 60\.0 KB budget/),
    ]);
  });

  it('holds the entry CSS and all the CSS to their own budgets (CHORE-BUDGET-1)', () => {
    expect(BUDGETS.entryCss).toBe(15_000);
    // Just above what the new look weighs once the old one is deleted (UI-20).
    expect(BUDGETS.css).toBe(64_000);
    const problems = (sizes: Partial<Record<string, number>>) => {
      writeBuild(sizes);
      return measured().problems;
    };
    // At the limits: entry 14,700 + 300; all 15,000 + 49,000.
    expect(problems({ 'assets/index.css': 14_700, 'assets/settings.css': 49_000 })).toEqual([]);
    // One byte more in the entry breaks both lines.
    expect(problems({ 'assets/index.css': 14_701, 'assets/settings.css': 49_000 })).toEqual([
      expect.stringMatching(/^entry CSS: 15\.0 KB is over the 15\.0 KB budget/),
      expect.stringMatching(/^CSS, all files: 64\.0 KB is over the 64\.0 KB budget/),
    ]);
    // A lazy screen's CSS counts toward all the CSS only, not toward the entry or its chunk.
    expect(problems({ 'assets/settings.css': 63_301 })).toEqual([
      expect.stringMatching(/^CSS, all files: 64\.0 KB is over the 64\.0 KB budget/),
    ]);
    // An entry CSS file over today's whole-CSS ceiling fails the entry line only.
    expect(problems({ 'assets/vendor.css': 30_000 })).toEqual([
      expect.stringMatching(/^entry CSS: 30\.4 KB is over the 15\.0 KB budget/),
    ]);
  });

  it('holds the two font files to their own budgets, the Latin one in the first load (UI-13a)', () => {
    writeBuild();
    const before = measured().measures.find((m) => m.label === 'first load');
    write({
      'assets/salon-latin-AbC1.woff2': bytes(27_000),
      'assets/salon-arabic-x_-9.woff2': bytes(20_001),
    });
    const { measures, problems } = measured();
    expect(measures).toContainEqual({ label: 'Latin font', bytes: 27_000, budget: 28_000 });
    expect(measures).toContainEqual({
      label: 'Arabic font, on demand',
      bytes: 20_001,
      budget: 20_000,
    });
    const load = measures.find((m) => m.label === 'first load');
    expect(load?.bytes).toBe((before?.bytes ?? 0) + 27_000);
    expect(problems).toEqual([expect.stringMatching(/^Arabic font, on demand: 20\.0 KB is over/)]);
  });

  it('refuses a font it has no budget for', () => {
    writeBuild();
    write({ 'assets/other.woff2': bytes(10) });
    expect(measured().problems).toEqual([
      expect.stringMatching(/^assets\/other\.woff2: a font without a budget/),
    ]);
  });

  it('counts a stylesheet two first-download chunks list once', () => {
    writeBuild();
    const shared: Manifest = {
      ...MANIFEST,
      '_vendor.js': { file: 'assets/vendor.js', css: ['assets/vendor.css', 'assets/index.css'] },
    };
    expect(measured(shared).measures).toContainEqual({
      label: 'entry CSS',
      bytes: 400 + 300,
      budget: BUDGETS.entryCss,
    });
  });

  it('measures About’s licence list when the build has one (US-54)', () => {
    writeBuild();
    write({ 'assets/licences.json': bytes(900) });
    expect(measured().measures).toContainEqual({
      label: 'licence list',
      bytes: 900,
      budget: BUDGETS.licences,
    });
    write({ 'assets/licences.json': bytes(5001) });
    expect(measured().problems).toEqual([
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
    const { measures, problems } = measured(merged);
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
    const lazy = measured(lazyEngine);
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
    expect(measured(eager).problems).toEqual([
      '_vendor.js: a playback engine is in the first download (PRD §5.1, US-43 AC2)',
    ]);
  });
});

describe('the names of the files (CHORE-BUDGET-3)', () => {
  it('refuses a hash in them: the entry names every lazy file', () => {
    writeBuild();
    const named = (file: string): Manifest => ({
      ...MANIFEST,
      'src/settings.ts': { file, name: 'settings', isDynamicEntry: true },
    });
    write({
      'assets/settings2.js': 'a second one of that name',
      'assets/settings-AbC1dE2f.js': '',
    });
    expect(measured(named('assets/settings2.js')).problems).toEqual([]);
    expect(measured(named('assets/settings-AbC1dE2f.js')).problems).toEqual([
      expect.stringMatching(/^assets\/settings-AbC1dE2f\.js: 1 file name\(s\) with a hash/),
    ]);
  });
});

describe('the parts that load with their screens (CHORE-SIZE-17)', () => {
  const root = new URL('../', import.meta.url);

  const problemsOf = (part: LazyPart, manifest = MANIFEST) =>
    measureBudgets(dir, manifest, [part]).problems;

  it('is refused in the first download only', () => {
    const part = { source: 'src/part.ts', text: 'known by this' };
    writeBuild();
    write({ 'assets/settings.js': `const part = "${part.text}";` });
    expect(problemsOf(part)).toEqual([]);
    // In the entry, in a chunk it imports, in the data worker.
    for (const file of ['assets/index.js', 'assets/vendor.js', 'assets/data-worker.js']) {
      writeBuild();
      write({ [file]: `const part = "${part.text}";` });
      expect(problemsOf(part)).toEqual([
        'src/part.ts is in the first download: it loads with the screens that use it',
      ]);
    }
  });

  it('a part that the data worker has too is refused in the page’s own files only (CHORE-BUDGET-3)', () => {
    const part = { source: 'src/part.ts', text: 'known by this', inWorkerToo: true } as const;
    writeBuild();
    write({ 'assets/data-worker.js': `const part = "${part.text}";` });
    expect(problemsOf(part)).toEqual([]);
    for (const file of ['assets/index.js', 'assets/vendor.js']) {
      writeBuild();
      write({ [file]: `const part = "${part.text}";` });
      expect(problemsOf(part)).toEqual([
        'src/part.ts is in the first download: it loads with the screens that use it',
      ]);
    }
  });

  it('a part of a screen is refused in what the screen’s chunk adds too (CHORE-SIZE-18)', () => {
    const part = { source: 'src/part.ts', text: 'known by this', partOf: 'settings' };
    writeBuild();
    write({ 'assets/part.js': `const part = "${part.text}";` });
    expect(problemsOf(part)).toEqual([]);
    // In the screen's own file, in a chunk it imports.
    for (const file of ['assets/settings.js', 'assets/forms.js']) {
      writeBuild();
      write({ [file]: `const part = "${part.text}";` });
      expect(problemsOf(part)).toEqual([
        'src/part.ts is in the chunk of settings: it is a part of its own',
      ]);
    }
    writeBuild();
    expect(problemsOf({ ...part, partOf: 'forms' })).toEqual([
      'src/part.ts: no chunk is named forms, the screen it is a part of',
    ]);
  });

  it('a file of the data worker’s has a size of its own, and is refused when it is missing (CORE-18c)', () => {
    const text = 'known by this';
    const file = { name: /(^|\/)rules-[^/]*\.js$/, label: 'the rules', budget: 100 };
    const part = { source: 'src/part.ts', text, file };
    writeBuild();
    write({ 'assets/rules-AbC1.js': text });
    const report = measureBudgets(dir, MANIFEST, [part]);
    expect(report.problems).toEqual([]);
    expect(report.measures).toContainEqual({ label: 'the rules', bytes: 13, budget: 100 });
    write({ 'assets/rules-AbC1.js': Buffer.concat([Buffer.from(text), bytes(100)]) });
    expect(problemsOf(part)).toEqual([expect.stringMatching(/^the rules: 0\.1 KB is over/)]);
    // In a file of another name, it would go unmeasured.
    rmSync(join(dir, 'assets/rules-AbC1.js'));
    write({ 'assets/other.js': text });
    expect(problemsOf(part)).toEqual([expect.stringContaining('no file of the build is')]);
  });

  it('a text no file of the build has is refused: its module could be anywhere (CHORE-SIZE-18)', () => {
    const part = { source: 'src/part.ts', text: 'part.title' };
    const unseen = [
      'src/part.ts: its text “part.title” is in no file of the build; name another one',
    ];
    writeBuild();
    expect(problemsOf(part)).toEqual(unseen);
    // The languages' words name every message, whether its module is in the build or not.
    const words = 'packages/ui/src/i18n/en.ts';
    write({ 'assets/en.js': `const words = { "${part.text}": "Title" };` });
    expect(problemsOf(part, { ...MANIFEST, [words]: { file: 'assets/en.js' } })).toEqual(unseen);
    write({ 'assets/part.js': `const part = "${part.text}";` });
    expect(problemsOf(part, { ...MANIFEST, [words]: { file: 'assets/en.js' } })).toEqual([]);
  });

  it.each(LAZY_PARTS)('$source has the text it is known by, and no other source', (part) => {
    const holders = [
      'packages/core/src',
      'packages/ui/src',
      'packages/platform-web/src',
      'apps/web/src',
    ]
      .flatMap((folder) =>
        readdirSync(new URL(`${folder}/`, root), { recursive: true, encoding: 'utf8' }).map(
          (file) => `${folder}/${file}`,
        ),
      )
      // The catalogues are lazy, and name what they translate.
      .filter((file) => /\.tsx?$/.test(file) && !/\.test|test-support|messages\./.test(file))
      .filter((file) => readFileSync(new URL(file, root), 'utf8').includes(part.text));
    expect(holders).toEqual([part.source]);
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
    // The screens that have parts of their own (LAZY_PARTS).
    const screens = Object.fromEntries(
      LAZY_PARTS.flatMap(({ partOf: name }) =>
        name === undefined ? [] : [[name, { file: 'assets/screen.js', name }]],
      ),
    );
    write({
      '.vite/manifest.json': JSON.stringify({ ...MANIFEST, ...screens }),
      'assets/screen.js': 'a screen',
    });
    // The parts kept out by name are nowhere in this build.
    expect(main([dir])).toBe(1);
    write({ 'assets/parts.js': LAZY_PARTS.map(({ text }) => text).join('\n') });
    expect(main([dir])).toBe(1);
    write({ 'assets/category-tagger-AbC1.js': bytes(14_700) });
    expect(main([dir])).toBe(0);
    expect(out).toHaveBeenCalledWith(
      expect.stringMatching(/category rules, with the first list +14\.7 KB \/ 18\.0 KB/),
    );
    expect(out).toHaveBeenCalledWith(expect.stringContaining('first-download JS'));

    expect(out).toHaveBeenCalledWith(expect.stringMatching(/entry CSS +0\.7 KB \/ 15\.0 KB/));
    expect(out).toHaveBeenCalledWith(expect.stringMatching(/CSS, all files +0\.9 KB \/ 64\.0 KB/));

    writeBuild({ 'assets/index.css': 15_001 });
    expect(main([dir])).toBe(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('entry CSS: 15.3 KB is over'));
  });
});
