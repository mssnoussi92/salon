// tools/check-web-build: the shape of dist/web that the server and the CSP rely on (FND-07; docs/04
// §1.5 B4, B8; ADR-0009 §4; docs/03 §7.3; docs/06 §3.4, §5.2). The first of the build gates:
//   - version.json: { version, buildId (YYYYMMDD-HHMM-<sha>), builtAt (the same UTC minute), mode }
//     salon-activate refuses an upload whose buildId differs, and production refuses mode "test".
//   - index.html loads only files of this build, under /r/<buildId>/ (or root-level files such as
//     icons), never from another origin (US-58 AC4); no inline script, <style>, style="…" or
//     on…="…" attribute, which the CSP (script-src 'self', style-src 'self') would block.
//   - assets/licences.json: the open-source packages the build ships, with their licences, which
//     About lists (tools/licences.ts; US-54, SET-05).
//
//   node tools/check-web-build.ts [dir]      dir defaults to dist/web
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_ID_PATTERN, utcMinute } from './build-id.ts';
import { LICENCES_FILE, licenceListProblem } from './licences.ts';
import { DEFAULT_DIR } from './precompress.ts';
import { isBuildMode } from './version-json.ts';

export interface WebBuildCheck {
  readonly buildId: string | undefined;
  readonly mode: string | undefined;
  readonly problems: readonly string[];
}

function checkVersionJson(dir: string, problems: string[]): Record<string, unknown> {
  const path = join(dir, 'version.json');
  if (!existsSync(path)) {
    problems.push('version.json is missing');
    return {};
  }
  let info: unknown;
  try {
    info = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    problems.push('version.json is not valid JSON');
    return {};
  }
  if (typeof info !== 'object' || info === null || Array.isArray(info)) {
    problems.push('version.json is not an object');
    return {};
  }
  const { version, buildId, builtAt, mode } = info as Record<string, unknown>;
  if (typeof version !== 'string' || version === '') {
    problems.push('version.json: `version` is missing');
  }
  if (typeof buildId !== 'string' || !BUILD_ID_PATTERN.test(buildId)) {
    problems.push('version.json: `buildId` is not YYYYMMDD-HHMM-<git short sha>');
  }
  const at = typeof builtAt === 'string' ? new Date(builtAt) : undefined;
  if (at === undefined || Number.isNaN(at.getTime())) {
    problems.push('version.json: `builtAt` is not an ISO 8601 time');
  } else if (
    typeof buildId === 'string' &&
    BUILD_ID_PATTERN.test(buildId) &&
    !buildId.startsWith(`${utcMinute(at)}-`)
  ) {
    problems.push('version.json: `buildId` does not start with the UTC minute of `builtAt`');
  }
  if (!isBuildMode(mode)) problems.push('version.json: `mode` is neither "production" nor "test"');
  return info as Record<string, unknown>;
}

const REFERENCE = /\s(?:src|href)\s*=\s*["']([^"']*)["']/gi;

/** `base`: what comes before every file's path. Undefined without a valid buildId, already reported. */
function checkIndexHtml(dir: string, base: string | undefined, problems: string[]): void {
  const path = join(dir, 'index.html');
  if (!existsSync(path)) {
    problems.push('index.html is missing');
    return;
  }
  const html = readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const [, attributes = '', body = ''] of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
  )) {
    if (!/\ssrc\s*=/i.test(attributes) || body.trim() !== '') {
      problems.push("index.html: an inline script (CSP script-src 'self', 03 §7.3)");
    }
  }
  if (/<style\b/i.test(html)) problems.push("index.html: a <style> element (CSP style-src 'self')");
  if (/<[a-z][^>]*\sstyle\s*=/i.test(html)) problems.push('index.html: a style="…" attribute');
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html)) problems.push('index.html: an on…="…" handler');

  for (const [, ref = ''] of html.matchAll(REFERENCE)) {
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(ref)) {
      problems.push(`index.html: "${ref}" is not on our origin (US-58 AC4)`);
      continue;
    }
    if (base === undefined) continue;
    if (ref.startsWith(base)) {
      if (!existsSync(join(dir, ref.slice(base.length)))) {
        problems.push(`index.html: "${ref}" is not in the build`);
      }
    } else if (/^\/[^/]+$/.test(ref)) {
      if (!existsSync(join(dir, ref))) problems.push(`index.html: "${ref}" is not in the build`);
    } else {
      problems.push(`index.html: "${ref}" is not under ${base}`);
    }
  }
}

function checkLicences(dir: string, problems: string[]): void {
  const path = join(dir, LICENCES_FILE);
  if (!existsSync(path)) {
    problems.push(`${LICENCES_FILE} is missing (tools/licences.ts, US-54)`);
    return;
  }
  let list: unknown;
  try {
    list = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    problems.push(`${LICENCES_FILE} is not valid JSON`);
    return;
  }
  const problem = licenceListProblem(list);
  if (problem !== undefined) problems.push(`${LICENCES_FILE}: ${problem}`);
}

/** `base`: absent, the web's `/r/<buildId>/`. */
export function checkWebBuild(dir: string, base?: string): WebBuildCheck {
  const problems: string[] = [];
  const info = checkVersionJson(dir, problems);
  const { buildId: id } = info;
  const buildId = typeof id === 'string' && BUILD_ID_PATTERN.test(id) ? id : undefined;
  checkIndexHtml(dir, base ?? (buildId === undefined ? undefined : `/r/${buildId}/`), problems);
  checkLicences(dir, problems);
  return { buildId, mode: typeof info['mode'] === 'string' ? info['mode'] : undefined, problems };
}

export function main(args: readonly string[]): number {
  if (args.length > 1) {
    process.stderr.write('usage: node tools/check-web-build.ts [dir]\n');
    return 2;
  }
  const { buildId, mode, problems } = checkWebBuild(args[0] ?? DEFAULT_DIR);
  if (problems.length === 0) {
    process.stdout.write(`web build: ${buildId ?? ''} (${mode ?? ''}) has the expected layout\n`);
    return 0;
  }
  process.stderr.write(`web build: ${problems.length} problem(s)\n  ${problems.join('\n  ')}\n`);
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
