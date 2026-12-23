// tools/licences: the open-source packages the web build ships, with their licences, listed at
// build time (US-54, SET-05; docs/04 §8 "Apache-2.0 notices appear in About → Licences"). A Vite
// plugin: each bundle (the app's, and the data worker's through `worker.plugins`) reports the npm
// packages its chunks hold, and the app's bundle writes them to assets/licences.json, which About →
// Open-source licences loads only when it opens. Nothing is fetched and no dependency is added: the
// facts come from each package's own package.json and licence files in node_modules.
// The font isn't an npm package: its entry is FONT below, with the copyright line of the OFL.txt that
// lies beside the font files (UI-13a; the licence's own text stays in the repository, for its links).
// SEC-08 scans the file like the rest of dist/web (US-59 AC1), so it holds the package's name,
// version, SPDX licence id and the copyright lines of its licence files with every e-mail address
// and URL taken out; never whole licence texts (they carry contact addresses) or repository links
// (github.com is not on SEC-08's allowlist).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, Rolldown } from 'vite';

/** Where the list lands in dist/web: an asset of the build, under /r/<buildId>/ (06 §3.4). */
export const LICENCES_FILE = 'assets/licences.json';

export interface LicenceEntry {
  /** The npm package's name: `preact`, `hls.js`. */
  readonly name: string;
  readonly version: string;
  /** The SPDX expression its package.json declares: `MIT`, `Apache-2.0`, `(MIT OR Apache-2.0)`. */
  readonly license: string;
  /** The copyright lines of its licence and notice files, without e-mail addresses or URLs. */
  readonly copyright: readonly string[];
}

/** The file's content: the packages by name, then version. */
export interface LicenceList {
  readonly packages: readonly LicenceEntry[];
}

const NODE_MODULES = '/node_modules/';

/**
 * The folder of the npm package a bundled module comes from, or undefined for the app's own code
 * and the bundler's virtual modules. pnpm's layout puts the package after the last node_modules:
 * `…/node_modules/.pnpm/preact@10.29.8/node_modules/preact/hooks/dist/hooks.mjs` → `…/preact`.
 */
export function packageRoot(moduleId: string): string | undefined {
  const path = moduleId.replace(/\\/g, '/').replace(/[?#].*$/, '');
  if (path.startsWith('\0')) return undefined;
  const at = path.lastIndexOf(NODE_MODULES);
  if (at < 0) return undefined;
  const base = at + NODE_MODULES.length;
  const parts = path.slice(base).split('/');
  const length = parts[0]?.startsWith('@') === true ? 2 : 1;
  const name = parts.slice(0, length);
  if (name.length < length || name.some((part) => part === '' || part.startsWith('.'))) {
    return undefined;
  }
  return path.slice(0, base) + name.join('/');
}

/** The licence a package.json declares: `license`, or the old `license: { type }` and `licenses`. */
export function declaredLicence(manifest: Readonly<Record<string, unknown>>): string | undefined {
  const typeOf = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim();
    if (typeof value === 'object' && value !== null) {
      return typeOf((value as Record<string, unknown>)['type']);
    }
    return undefined;
  };
  const license = typeOf(manifest['license']);
  if (license !== undefined) return license;
  const licenses = manifest['licenses'];
  if (!Array.isArray(licenses)) return undefined;
  const types = licenses.map(typeOf).filter((type): type is string => type !== undefined);
  return types.length === 0 ? undefined : types.join(' OR ');
}

/** "Copyright …", "(c) …" or "© …", but not "copyright notice", "COPYRIGHT HOLDERS" and the like. */
const COPYRIGHT_LINE =
  /^\s*(?:copyright\b(?!\s+(?:notices?|holders?|owners?|law|laws|and|or|statements?)\b)|\(c\)|©)/i;
/** The Apache-2.0 appendix's template: "Copyright [yyyy] [name of copyright owner]". */
const TEMPLATE = /[[{<]\s*(?:yyyy|year)/i;
/** A URL with its brackets: "(http://www.example.com)", "<https://example.com/x>". */
const URL_TEXT = /[(<[]?\s*\b[a-z][a-z0-9+.-]*:\/\/[^\s)>\]]*\s*[)>\]]?/gi;
/** An e-mail address with its brackets: "<someone@example.com>". */
const EMAIL_TEXT = /[(<[]?\s*[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\s*[)>\]]?/g;

/** The copyright lines of a licence text, without e-mail addresses or URLs, each once. */
export function copyrightLines(text: string): string[] {
  const lines = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    if (!COPYRIGHT_LINE.test(raw) || TEMPLATE.test(raw)) continue;
    const line = raw
      .replace(URL_TEXT, ' ')
      .replace(EMAIL_TEXT, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[\s,;:]+$/, '')
      .trim();
    if (line !== '') lines.add(line);
  }
  return [...lines];
}

/** LICENSE, LICENCE.md, LICENSE-MIT, COPYING, NOTICE.txt…: where a package keeps its licence. */
const LICENCE_FILE =
  /^(?:licen[cs]e|copying|notice)(?:-[a-z0-9]+)?(?:\.(?:md|markdown|txt|rst))?$/i;

/** The package's entry, or undefined for a private package (the app's own, never published). */
export function readEntry(root: string): LicenceEntry | undefined {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  if (manifest['private'] === true) return undefined;
  const { name, version } = manifest;
  if (typeof name !== 'string' || name === '' || typeof version !== 'string' || version === '') {
    throw new Error(`tools/licences: ${root}/package.json has no name or version`);
  }
  const license = declaredLicence(manifest);
  if (license === undefined) {
    throw new Error(
      `tools/licences: ${name}@${version} declares no licence, and the web build ships only licensed code (docs/04 §8)`,
    );
  }
  const files = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENCE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const copyright = new Set<string>();
  for (const file of files) {
    for (const line of copyrightLines(readFileSync(join(root, file), 'utf8'))) copyright.add(line);
  }
  return { name, version, license, copyright: [...copyright] };
}

/** The list for these package folders and `others`: each once per version, by name then version. */
export function licenceList(
  roots: Iterable<string>,
  read: (root: string) => LicenceEntry | undefined = readEntry,
  others: readonly LicenceEntry[] = [],
): LicenceList {
  const byKey = new Map(others.map((entry) => [`${entry.name}@${entry.version}`, entry]));
  for (const root of new Set(roots)) {
    const entry = read(root);
    if (entry !== undefined) byKey.set(`${entry.name}@${entry.version}`, entry);
  }
  const packages = [...byKey.values()].sort(
    (a, b) => compare(a.name, b.name) || compare(a.version, b.version),
  );
  return { packages };
}

/** Rubik, the app's face, cut by tools/fonts/build-font.py: listed when a build ships a font file. */
export const FONT = {
  name: 'Rubik',
  version: '2.300',
  license: 'OFL-1.1',
  licenceFile: fileURLToPath(new URL('../packages/ui/src/styles/fonts/OFL.txt', import.meta.url)),
} as const;

export function fontEntry(): LicenceEntry {
  const { licenceFile, ...facts } = FONT;
  return { ...facts, copyright: copyrightLines(readFileSync(licenceFile, 'utf8')) };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The npm packages whose code is in a bundle's chunks (not the files it only copies). */
function bundledRoots(bundle: Rolldown.OutputBundle): string[] {
  const roots: string[] = [];
  for (const file of Object.values(bundle)) {
    if (file.type !== 'chunk') continue;
    for (const id of file.moduleIds) {
      const root = packageRoot(id);
      if (root !== undefined) roots.push(root);
    }
  }
  return roots;
}

/**
 * The plugin for the app's build, and `worker()` for `worker.plugins`. Vite bundles a worker
 * while it transforms the module that starts it, so the worker's packages are known before the
 * app's bundle is generated, where the list is written.
 */
export function licences(read: (root: string) => LicenceEntry | undefined = readEntry): {
  readonly plugin: Plugin;
  readonly worker: () => Plugin;
} {
  const roots = new Set<string>();
  return {
    plugin: {
      name: 'salon:licences',
      apply: 'build',
      generateBundle(_options, bundle) {
        for (const root of bundledRoots(bundle)) roots.add(root);
        const fonts = Object.keys(bundle).some((file) => file.endsWith('.woff2'))
          ? [fontEntry()]
          : [];
        this.emitFile({
          type: 'asset',
          fileName: LICENCES_FILE,
          source: `${JSON.stringify(licenceList(roots, read, fonts))}\n`,
        });
      },
    },
    worker: () => ({
      name: 'salon:licences-worker',
      apply: 'build',
      generateBundle(_options, bundle) {
        for (const root of bundledRoots(bundle)) roots.add(root);
      },
    }),
  };
}

/** A problem with a licence list read back from a build, or undefined when it is well formed. */
export function licenceListProblem(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'not an object';
  const { packages } = body as Record<string, unknown>;
  if (!Array.isArray(packages)) return '`packages` is not a list';
  for (const [index, entry] of packages.entries()) {
    const record = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<
      string,
      unknown
    >;
    const text = (key: string): boolean =>
      typeof record[key] === 'string' && record[key].trim() !== '';
    const copyright = record['copyright'];
    if (
      !text('name') ||
      !text('version') ||
      !text('license') ||
      !Array.isArray(copyright) ||
      !copyright.every((line) => typeof line === 'string')
    ) {
      return `package ${String(index)} lacks a name, a version, a licence or its copyright lines`;
    }
  }
  return undefined;
}
