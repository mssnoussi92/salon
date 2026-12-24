// tools/precompress: gzip siblings for the web build (docs/04 §1.5 B5; PRD US-62 AC1; FND-08).
// Caddy serves them with `precompressed gzip` and compresses nothing itself. gzip only: browsers
// don't offer Brotli on plain-HTTP pages (CTO C-2; AGENTS.md rule 10), so a .br file is an error.
//
//   node tools/precompress.ts [dir]           writes <file>.gz next to each text file above 1 KB
//   node tools/precompress.ts --check [dir]   fails on a missing, stale or unexpected .gz, or any .br
// `dir` defaults to dist/web. `pnpm build` writes, `pnpm build:check` checks.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** 04 B5: JS, CSS, HTML, SVG, JSON (version.json and the Vite manifest). Not the fonts: a woff2 is
    compressed already (UI-13a). */
const COMPRESSIBLE = /\.(js|mjs|css|html|svg|json|webmanifest|txt|xml)$/i;
/** 04 B5: "above 1 KB". */
export const MIN_BYTES = 1024;

export const DEFAULT_DIR = fileURLToPath(new URL('../dist/web', import.meta.url));

/** The .gz sibling a file should have, or undefined: too small, not text, or no smaller gzipped. */
export function gzipSibling(path: string, bytes: Buffer): Buffer | undefined {
  if (!COMPRESSIBLE.test(path) || bytes.length <= MIN_BYTES) return undefined;
  const gz = gzipSync(bytes, { level: 9 });
  return gz.length < bytes.length ? gz : undefined;
}

/** What a browser downloads for this file: the .gz if there is one, the file otherwise. */
export function transferSize(path: string, bytes: Buffer): number {
  return gzipSibling(path, bytes)?.length ?? bytes.length;
}

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function brotliProblems(dir: string, all: readonly string[]): string[] {
  return all
    .filter((path) => path.endsWith('.br'))
    .map((path) => `${relative(dir, path)}: a Brotli file; the build is gzip only (04 §1.5 B5)`);
}

/** Writes every wanted .gz. Returns the files written and the problems (any .br file). */
export function precompress(dir: string): { written: string[]; problems: string[] } {
  const all = files(dir);
  const problems = brotliProblems(dir, all);
  const written: string[] = [];
  for (const path of all) {
    if (path.endsWith('.gz') || path.endsWith('.br')) continue;
    const gz = gzipSibling(path, readFileSync(path));
    if (gz === undefined) continue;
    writeFileSync(`${path}.gz`, gz);
    written.push(relative(dir, `${path}.gz`));
  }
  return { written, problems };
}

/** Every .gz present, current and wanted; no .br. Returns the problems. */
export function checkPrecompressed(dir: string): string[] {
  const all = files(dir);
  const present = new Set(all);
  const problems = brotliProblems(dir, all);
  for (const path of all) {
    if (path.endsWith('.br')) continue;
    if (path.endsWith('.gz')) {
      const source = path.slice(0, -'.gz'.length);
      if (!present.has(source) || gzipSibling(source, readFileSync(source)) === undefined) {
        problems.push(
          `${relative(dir, path)}: unexpected (no source, or a source that needs none)`,
        );
      }
      continue;
    }
    const gz = gzipSibling(path, readFileSync(path));
    if (gz === undefined) continue;
    if (!present.has(`${path}.gz`)) {
      problems.push(`${relative(dir, path)}: no .gz sibling (run pnpm build)`);
    } else if (!readFileSync(`${path}.gz`).equals(gz)) {
      problems.push(`${relative(dir, path)}.gz: stale, it doesn't match its source`);
    }
  }
  return problems;
}

export function main(args: readonly string[]): number {
  const check = args.includes('--check');
  const rest = args.filter((arg) => arg !== '--check');
  if (rest.length > 1 || rest.some((arg) => arg.startsWith('-'))) {
    process.stderr.write('usage: node tools/precompress.ts [--check] [dir]\n');
    return 2;
  }
  const dir = rest[0] ?? DEFAULT_DIR;
  if (check) {
    const problems = checkPrecompressed(dir);
    if (problems.length === 0) {
      process.stdout.write('precompress: every .gz is present and current; no .br\n');
      return 0;
    }
    process.stderr.write(
      `precompress: ${problems.length} problem(s)\n  ${problems.join('\n  ')}\n`,
    );
    return 1;
  }
  const { written, problems } = precompress(dir);
  process.stdout.write(`precompress: ${written.length} .gz file(s) written\n`);
  if (problems.length === 0) return 0;
  process.stderr.write(`precompress: ${problems.length} problem(s)\n  ${problems.join('\n  ')}\n`);
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
