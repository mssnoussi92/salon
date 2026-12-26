// tools/unused-styles: what no code uses in the stylesheets (CHORE-CSS-16), part of `pnpm verify` (UI-19).
//   - a class of a module stylesheet that no module importing it names;
//   - a class the code names and its stylesheet doesn't have (the element gets no class);
//   - a custom property of tokens.css that no stylesheet and no code reads. Listed only: 05 §2 may
//     keep a token for a screen that is still to come.
// `styles[kind]` can be any class whose name is a string somewhere in the code; styles[`${a}Bar`]
// any class that fits. So it can miss an unused class, and never calls a used one unused. Tests don't
// count as users.
//
//   pnpm styles:unused        returns 1 when it finds a class, 0 otherwise
import { globSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface StyleReport {
  readonly unused: readonly string[];
  readonly missing: readonly string[];
  readonly unreadTokens: readonly string[];
}

const found = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1] ?? '');

/** `files`: the sources' text by path from the repository root, `/` between the parts. */
export function reportStyles(files: ReadonlyMap<string, string>): StyleReport {
  const text = [...files].map(
    ([file, t]) => [file, t.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')] as const,
  );
  const code = text.filter(([file]) => !file.endsWith('.css'));
  const strings = new Set(code.flatMap(([, t]) => found(t, /['"]([\w-]+)['"]/g)));
  const unused: string[] = [];
  const missing: string[] = [];
  for (const [file, css] of text.filter(([name]) => name.endsWith('.module.css'))) {
    const classes = new Set(found(css.replace(/:global\([^)]*\)/g, ''), /\.([a-zA-Z_][\w-]*)/g));
    const named = new Set<string>();
    const fits: ((name: string) => boolean)[] = [];
    for (const [user, t] of code) {
      for (const [, id = '', from = ''] of t.matchAll(/import (\w+) from '(\.[^']+\.css)'/g)) {
        if (posix.join(posix.dirname(user), from) !== file) continue;
        found(t, new RegExp(`(?<![\\w./-])${id}\\.(\\w+)`, 'g')).forEach((name) => named.add(name));
        for (const key of found(t, new RegExp(`\\b${id}\\[([^\\]]+)\\]`, 'g'))) {
          if (key.startsWith('`')) {
            const like = new RegExp(`^${key.slice(1, -1).replace(/\$\{[^}]*\}/g, '.*')}$`);
            fits.push((name) => like.test(name));
          } else if (/^'.*'$/.test(key)) named.add(key.slice(1, -1));
          else fits.push((name) => strings.has(name));
        }
      }
    }
    for (const name of classes) {
      if (!named.has(name) && !fits.some((fit) => fit(name))) unused.push(`${file} .${name}`);
    }
    for (const name of named) if (!classes.has(name)) missing.push(`${file} .${name}`);
  }
  const everything = text.map(([, t]) => t).join('\n');
  const tokens = text.filter(([file]) => file.endsWith('/tokens.css')).map(([, t]) => t);
  const unreadTokens = [...new Set(found(tokens.join('\n'), /(--[\w-]+)\s*:/g))].filter(
    (token) => !new RegExp(`(var\\(\\s*|['"\`])${token}(?![\\w-])`).test(everything),
  );
  return { unused, missing, unreadTokens };
}

export function main(root = fileURLToPath(new URL('..', import.meta.url))): number {
  const paths = globSync('{packages,apps}/*/src/**/*.{css,ts,tsx}', { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !/(\.test|test-support)\.tsx?$/.test(file));
  const report = reportStyles(
    new Map(paths.sort().map((file) => [file, readFileSync(posix.join(root, file), 'utf8')])),
  );
  const list = (title: string, lines: readonly string[]) =>
    process.stdout.write(`${title}: ${lines.length}${lines.map((l) => `\n  ${l}`).join('')}\n`);
  list('Classes no code uses', report.unused);
  list('Classes the code names and no stylesheet has', report.missing);
  list('Tokens nothing reads (05 §2 may keep them for a screen to come)', report.unreadTokens);
  return report.unused.length + report.missing.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = main();
