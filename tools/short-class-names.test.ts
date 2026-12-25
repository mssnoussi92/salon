import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, preprocessCSS, resolveConfig } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { filePrefix, shortClassNames, shortNames } from './short-class-names.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SOURCES = {
  'index.html': '<script type="module" src="/packages/ui/src/main.js"></script>',
  'packages/ui/src/a.module.css':
    '.box { animation: turn 1s; } @keyframes turn { to { opacity: 0; } }\n' +
    '.box:global(.is-focused) .name { color: red; }',
  'packages/ui/src/b.module.css':
    '.box { display: grid; grid-template-areas: "name"; } .name { grid-area: name; }\n' +
    '.last { grid-column: name-start; }',
  'packages/ui/src/main.js':
    "import a from './a.module.css'; import b from './b.module.css';\n" +
    'document.title = JSON.stringify([a, b]);',
};

interface Built {
  readonly css: string;
  readonly js: string;
  readonly map: Readonly<Record<string, string>>;
}

/** A real build of `sources` in a folder of its own. */
async function buildApp(sources: Readonly<Record<string, string>>): Promise<Built> {
  const dir = mkdtempSync(join(tmpdir(), 'salon-short-class-names-'));
  dirs.push(dir);
  for (const [file, text] of Object.entries(sources)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    plugins: shortClassNames(dir, join(dir, 'class-names.json')),
    css: { transformer: 'lightningcss' },
    build: { outDir: join(dir, 'out'), target: ['chrome79'] },
  });
  const assets = join(dir, 'out', 'assets');
  const read = (end: string) =>
    readdirSync(assets)
      .filter((file) => file.endsWith(end))
      .map((file) => `${file}\n${readFileSync(join(assets, file), 'utf8')}`)
      .join('\n');
  const map = JSON.parse(readFileSync(join(dir, 'class-names.json'), 'utf8')) as Built['map'];
  return { css: read('.css'), js: read('.js'), map };
}

describe('filePrefix and shortNames', () => {
  it.each([1, 47, 52, 53, 300])(
    'gives %i files prefixes that no other one starts with',
    (files) => {
      const prefixes = Array.from({ length: files }, (_, i) => filePrefix(i, files));
      for (const [i, prefix] of prefixes.entries()) {
        expect(prefixes.findIndex((other) => other.startsWith(prefix))).toBe(i);
        expect(prefixes.findLastIndex((other) => other.startsWith(prefix))).toBe(i);
      }
      expect(prefixes.every((prefix) => prefix.length === 1)).toBe(files <= 52);
    },
  );

  it('never repeats a name, starts with a letter and has nothing an ad blocker hides', () => {
    const names = Array.from({ length: 53 }, (_, i) => {
      const name = shortNames(filePrefix(i, 53));
      return Array.from({ length: 200 }, (_unused, n) => name(`class${n}`));
    }).flat();
    expect(new Set(names).size).toBe(53 * 200);
    expect(names.filter((name) => !/^[a-z][a-z0-9_]*$/i.test(name))).toEqual([]);
    expect(names.filter((name) => /ad|^euc$/i.test(name))).toEqual([]);
    expect(names).toContain('ac');
    expect(names).toContain('ae');
  });

  it('gives a class the same name each time', () => {
    const name = shortNames('b');
    expect([name('row'), name('cell'), name('row')]).toEqual(['ba', 'bb', 'ba']);
  });
});

describe('shortClassNames', () => {
  it('gives the stylesheet and the code the same names, and lists what they stand for', async () => {
    const { css, js, map } = await buildApp(SOURCES);
    const [a, b] = ['packages/ui/src/a.module.css', 'packages/ui/src/b.module.css'];
    expect(map).toEqual({
      aa: `${a} .box`,
      ab: `${a} .turn`,
      ac: `${a} .name`,
      ba: `${b} .box`,
      bb: `${b} .name`,
      bc: `${b} .last`,
    });
    // The focus engine's class, an animation and grid areas keep working.
    expect(css).toContain('.aa.is-focused .ac{');
    expect(css).toMatch(/\.aa\{animation:[^}]*\bab\b/);
    expect(css).toContain('@keyframes ab{');
    expect(css).toMatch(/grid-template-areas:"name"/);
    expect(css).toMatch(/\.bb\{grid-area:name\}/);
    expect(css).toMatch(/\.bc\{grid-column:name-start/);
    expect(js).toMatch(/box:[`"]aa[`"]/);
    expect(js).toMatch(/last:[`"]bc[`"]/);
  });

  it('gives the same bytes in another folder, and the same names in another order', async () => {
    const first = await buildApp(SOURCES);
    expect(await buildApp(SOURCES)).toEqual(first);
    const main = 'packages/ui/src/main.js';
    const swapped = SOURCES[main].replace(/(import a.*?;) (import b.*?;)/, '$2 $1');
    expect(swapped).not.toBe(SOURCES[main]);
    expect((await buildApp({ ...SOURCES, [main]: swapped })).map).toEqual(first.map);
  });

  // A file's hash that starts with a hyphen and a digit was `.-\35 L…__css__box` in the stylesheet: one
  // file in 400, another one in each folder the repository stands in (US-37).
  it('asks for long names that no file’s hash makes CSS escape', async () => {
    const config = await resolveConfig(
      {
        configFile: false,
        logLevel: 'silent',
        plugins: shortClassNames('/', ''),
        css: { transformer: 'lightningcss' },
      },
      'build',
    );
    const built = await Promise.all(
      Array.from({ length: 3000 }, (_, i) =>
        preprocessCSS('.box { color: red; }', `/file${String(i)}.module.css`, config),
      ),
    );
    expect(built.map(({ code }) => code).filter((code) => code.includes('\\'))).toEqual([]);
    expect(built[0]?.code).toMatch(/^\.c[\w-]+__css__box/);
  });

  it('refuses a module stylesheet from anywhere else, and a name it did not see', async () => {
    const elsewhere = { ...SOURCES, 'lib/c.module.css': '.box { color: red; }' };
    const main = 'packages/ui/src/main.js';
    await expect(
      buildApp({ ...elsewhere, [main]: "import c from '/lib/c.module.css'; alert(c.box);" }),
    ).rejects.toThrow('lib/c.module.css is not one of');
    await expect(
      buildApp({ ...SOURCES, [main]: "import a from './a.module.css?inline'; alert(a);" }),
    ).rejects.toThrow('still has a long name');
  });

  it("can't meet a class of the plain stylesheets: those are longer than any short name", () => {
    const styles = new URL('../packages/ui/src/styles/', import.meta.url);
    const classes = readdirSync(styles)
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => [
        ...readFileSync(new URL(file, styles), 'utf8')
          .replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)|'[^']*'/g, '')
          .matchAll(/\.([a-z][\w-]*)/gi),
      ])
      .map(([, name = '']) => name);
    expect(classes).toContain('is-focused');
    expect(classes.filter((name) => name.length < 5)).toEqual([]);
  });
});
