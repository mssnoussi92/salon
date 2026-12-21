// The `sideEffects` declarations the web build relies on (CHORE-BUDGET-2; 04 B6): `@salon/ui`
// says only its stylesheets do something when imported, `@salon/core` that none of its modules
// do. With them the bundler leaves out of the first download every module the first screen
// doesn't use; without them it keeps each module a barrel reaches that might act on import (a
// CSS import, a call at the top level, or an import of such a module), with all of its code that
// any chunk uses. A declaration that stops being true would drop that action from the build, so
// this test keeps the code to it: no side-effect-only import but a stylesheet, no call at a
// module's top level. Reads the sources; nothing runs.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PACKAGES = new URL('../packages/', import.meta.url);

function manifest(name: string): { readonly sideEffects?: unknown } {
  return JSON.parse(readFileSync(new URL(`${name}/package.json`, PACKAGES), 'utf8')) as {
    readonly sideEffects?: unknown;
  };
}

/** The package's modules that a build can bundle: not tests, not their helpers. */
function modules(name: string): readonly string[] {
  const src = new URL(`${name}/src/`, PACKAGES);
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/(\.test\.tsx?|test-support\.tsx?)$/.test(file))
    .map((file) => `${name}/src/${file}`);
}

const source = (file: string): string => readFileSync(new URL(file, PACKAGES), 'utf8');

/** `import './x.ts';` or `import '@salon/…';`: an import for what it does, not what it exports. */
const BARE_IMPORT = /^import\s+['"]([^'"]+)['"]/gm;

/** Words that start a declaration (or a function's body, never at column 0 after Prettier). */
const DECLARATIONS = [
  'export',
  'import',
  'const',
  'let',
  'var',
  'function',
  'async',
  'class',
  'type',
  'interface',
  'declare',
  'enum',
  'abstract',
  'return',
];

/**
 * A statement at a module's top level that calls something for its effect (`register();`,
 * `x.y(…)`, `new X();`, `void f();`, an IIFE): a line at column 0 that starts with a name and a
 * call, `new`, `void` or `(`. Declarations (`const x = f()`) are kept only when used, which is
 * what the bundler may assume of them.
 */
const TOP_LEVEL_CALL = new RegExp(
  String.raw`^(?!(?:${DECLARATIONS.join('|')})\b)` +
    String.raw`(?:new\s+[A-Za-z_$]|void\s|\(|[A-Za-z_$][\w$]*(?:\.[\w$]+)*\s*\()`,
  'gm',
);

describe('the packages’ sideEffects declarations', () => {
  it('@salon/ui: its stylesheets only; @salon/core: none', () => {
    expect(manifest('ui').sideEffects).toEqual(['**/*.css']);
    expect(manifest('core').sideEffects).toBe(false);
  });

  it.each(['ui', 'core'])('@salon/%s imports nothing for its effect but a stylesheet', (name) => {
    const bare = modules(name).flatMap((file) =>
      [...source(file).matchAll(BARE_IMPORT)]
        .map((match) => match[1] ?? '')
        .filter((target) => !target.endsWith('.css'))
        .map((target) => `${file}: import '${target}'`),
    );
    expect(bare).toEqual([]);
  });

  it.each(['ui', 'core'])('@salon/%s calls nothing at a module’s top level', (name) => {
    const calls = modules(name).flatMap((file) =>
      [...source(file).matchAll(TOP_LEVEL_CALL)].map(
        (match) => `${file}: ${source(file).slice(match.index, match.index + 40)}`,
      ),
    );
    expect(calls).toEqual([]);
  });

  it('finds what it looks for', () => {
    expect('import "./polyfill.ts";\n'.match(BARE_IMPORT)).toHaveLength(1);
    expect("import './x.module.css';\n".match(BARE_IMPORT)).toHaveLength(1);
    expect("import { a } from './a.ts';\n".match(BARE_IMPORT)).toBeNull();
    const effects = [
      'register();',
      'window.addEventListener("x", f);',
      'new Thing();',
      'void start();',
      '(() => run())();',
    ];
    expect(`${effects.join('\n')}\n`.match(TOP_LEVEL_CALL)).toHaveLength(effects.length);
    expect(
      'export const a = f();\nconst b = g();\nexport function h() {}\n  inner();\n// note()\n'.match(
        TOP_LEVEL_CALL,
      ),
    ).toBeNull();
  });
});
