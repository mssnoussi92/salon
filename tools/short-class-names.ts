// tools/short-class-names: the shortest CSS Modules class names in a build (docs/04 §1.5 B11;
// CHORE-CSS-16). A Vite plugin; the dev server and the tests keep Lightning CSS's readable names
// (`cYhJ1a_button`). Vite's `css.modules.generateScopedName` is no way to do it here: Vite reads it
// only when PostCSS compiles the CSS Modules, and Lightning CSS (04 B1) takes a pattern, not a
// function. So a build asks for names that carry a mark, `<hash>__css__button`, and this plugin
// replaces them twice: in the stylesheet Lightning CSS compiled, and in the JS module Vite then
// writes with the names.
//
// A name is the file's prefix, then the class's number in the file: `aa`, `ab`, … `ba`. The prefix is
// the file's place in the sorted list of the module stylesheets, the number its first appearance in
// the file, and one file is read by one call: the order in which Vite reads the files changes
// nothing, two names can't be equal, and the same sources give the same names on every machine. A
// hash of the path and the name would need four characters (three collide already) and gains 0.3 KB
// where this gains 3.6: gzip finds a file's prefix again and again.
//
// dist/class-names.json, beside dist/web and so never deployed, says what a short name stands for.
import { globSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { Plugin } from 'vite';

/** The workspace's module stylesheets; one from anywhere else fails the build. */
const MODULES = '{packages,apps}/*/src/**/*.module.css';
const MODULE_ID = /\.module\.css$/;

const MARK = '__css__';
const MARKED = new RegExp(`[\\w-]+${MARK}([\\w-]+)`, 'g');

/** A name starts with a letter: never a digit, nor a hyphen before one. */
const FIRST = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const REST = `${FIRST}0123456789_`;

/**
 * What ad blockers hide: `ad` in any place, and `.EUc`, the one other class of three characters or
 * fewer that a rule for every site hides (EasyList, EasyPrivacy, Liste FR, Fanboy's Annoyances and
 * uBlock's own two lists, 2026-12-23).
 */
const HIDDEN = /ad|euc/i;

/**
 * The prefix of file `index` of `files`. One letter each up to 52 files; beyond, the last letters
 * open prefixes of two characters, so no prefix is the start of another.
 */
export function filePrefix(index: number, files: number): string {
  let pairs = 0;
  while (FIRST.length - pairs + pairs * REST.length < files) pairs++;
  const single = FIRST.length - pairs;
  if (index < single) return FIRST.charAt(index);
  const n = index - single;
  return FIRST.charAt(single + Math.floor(n / REST.length)) + REST.charAt(n % REST.length);
}

/** a, b, … _, aa, ab, … */
function counted(n: number): string {
  const last = REST.charAt(n % REST.length);
  return n < REST.length ? last : counted(Math.floor(n / REST.length) - 1) + last;
}

/** The short names of one file, given in the order they are asked for. */
export function shortNames(prefix: string): (local: string) => string {
  const names = new Map<string, string>();
  let next = 0;
  return (local) => {
    let name = names.get(local);
    while (name === undefined) {
      const candidate = prefix + counted(next++);
      if (!HIDDEN.test(candidate)) names.set(local, (name = candidate));
    }
    return name;
  };
}

/** `root`: the repository. `mapFile`: where the list of short names goes, outside the release. */
export function shortClassNames(root: string, mapFile: string): Plugin[] {
  const files = globSync(MODULES, { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .sort();
  const namers = new Map(
    files.map((file, i) => [file, shortNames(filePrefix(i, files.length))] as const),
  );
  const sources = new Map<string, string>();

  const transform = {
    filter: { id: MODULE_ID },
    handler(code: string, id: string) {
      const file = relative(root, id).replaceAll('\\', '/');
      const namer = namers.get(file);
      if (namer === undefined) {
        throw new Error(`tools/short-class-names: ${file} is not one of ${MODULES}`);
      }
      const short = code.replace(MARKED, (_marked, local: string) => {
        const name = namer(local);
        sources.set(name, `${file} .${local}`);
        return name;
      });
      return { code: short, map: null };
    },
  };

  return [
    {
      // Between Vite's CSS plugin, which compiles the stylesheet, and the one that turns it into JS.
      name: 'salon:short-class-names:css',
      apply: 'build',
      config: () => ({
        css: {
          lightningcss: {
            // Grid area names stay as written: they only mean something inside their own grid, and
            // `<area>-start` has to go on matching its area. A letter first: a hash that starts with
            // a hyphen and a digit is written with an escape in the stylesheet, `-\35 L…`, which
            // MARKED doesn't read, so the stylesheet kept a part of the name (US-37).
            cssModules: { pattern: `c[hash]${MARK}[local]`, grid: false },
          },
        },
      }),
      transform,
    },
    {
      name: 'salon:short-class-names:js',
      apply: 'build',
      enforce: 'post',
      transform,
      generateBundle: {
        order: 'post',
        handler(_options, bundle) {
          for (const output of Object.values(bundle)) {
            const text = output.type === 'chunk' ? output.code : output.source;
            if (typeof text === 'string' && text.includes(MARK)) {
              throw new Error(`tools/short-class-names: ${output.fileName} still has a long name`);
            }
          }
        },
      },
      writeBundle() {
        const sorted = Object.fromEntries([...sources].sort(([a], [b]) => (a < b ? -1 : 1)));
        writeFileSync(mapFile, `${JSON.stringify(sorted, null, 2)}\n`);
      },
    },
  ];
}
