// tools/targets: the web build targets, read from .browserslistrc (docs/04 §1.5 B1; ADR-0013 §4;
// FND-07). .browserslistrc is the only place the targets are written; this module turns it into
// Vite's `build.target` (engine names such as 'chrome79', which Vite also uses for
// `build.cssTarget`). When the G0a probe reports the real LG engine, only .browserslistrc changes.
//
//   node tools/targets.ts      prints the resolved targets
import browserslist from 'browserslist';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BROWSERSLISTRC = fileURLToPath(new URL('../.browserslistrc', import.meta.url));

/** browserslist family → the engine name that Vite's `build.target` (Oxc, Lightning CSS) knows. */
const ENGINES: Readonly<Record<string, string>> = {
  chrome: 'chrome',
  and_chr: 'chrome',
  edge: 'edge',
  firefox: 'firefox',
  and_ff: 'firefox',
  safari: 'safari',
  ios_saf: 'ios',
  opera: 'opera',
};

type Version = readonly number[];

function parseVersion(text: string, entry: string): Version {
  // browserslist writes ranges such as "ios_saf 16.6-16.7": the lower end is what counts.
  const lower = text.split('-')[0] ?? '';
  if (!/^\d+(\.\d+)*$/.test(lower)) {
    throw new Error(`tools/targets: can't read the version of "${entry}"`);
  }
  return lower.split('.').map(Number);
}

function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function formatVersion(version: Version): string {
  const parts = [...version];
  while (parts.length > 1 && parts[parts.length - 1] === 0) parts.pop();
  return parts.join('.');
}

/** The oldest version of each engine in a browserslist result, as sorted Vite targets. */
export function toViteTargets(browsers: readonly string[]): string[] {
  const oldest = new Map<string, Version>();
  for (const entry of browsers) {
    const [family = '', versionText = ''] = entry.split(' ');
    const engine = ENGINES[family];
    if (engine === undefined) {
      throw new Error(
        `tools/targets: "${entry}" has no Vite engine; map its family in tools/targets.ts (04 §1.5 B1)`,
      );
    }
    const version = parseVersion(versionText, entry);
    const seen = oldest.get(engine);
    if (seen === undefined || compareVersions(version, seen) < 0) oldest.set(engine, version);
  }
  if (oldest.size === 0) {
    throw new Error('tools/targets: the browserslist query selects no browser');
  }
  return [...oldest].map(([engine, version]) => engine + formatVersion(version)).sort();
}

/**
 * The Vite targets of a browserslist config file (default: the repository's .browserslistrc).
 * The queries are passed explicitly, so a BROWSERSLIST environment variable can't change them.
 */
export function viteTargets(configFile: string = BROWSERSLISTRC): string[] {
  const queries = browserslist.parseConfig(readFileSync(configFile, 'utf8'))['defaults'];
  return toViteTargets(browserslist(queries));
}

/** The command line: prints the targets, one per line. */
export function main(): number {
  process.stdout.write(`${viteTargets().join('\n')}\n`);
  return 0;
}

if (import.meta.main) process.exitCode = main();
