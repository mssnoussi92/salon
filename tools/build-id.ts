// tools/build-id: the release identifier `YYYYMMDD-HHMM-<git short sha>`, build time in UTC
// (CTO C-5; ADR-0009 §4; docs/04 §7.5; docs/06 §5.2; FND-07). It names the asset folder
// (/r/<buildId>/) and the release on the server; salon-activate refuses any other shape.
import { execFileSync } from 'node:child_process';

/** The same pattern as ID_RE in infra/ct/salon/usr/local/bin/salon-activate. */
export const BUILD_ID_PATTERN = /^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$/;

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYYMMDD-HHMM` of a time, in UTC. */
export function utcMinute(at: Date): string {
  const day = `${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(at.getUTCDate())}`;
  return `${day}-${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}`;
}

export function formatBuildId(at: Date, sha: string): string {
  const id = `${utcMinute(at)}-${sha}`;
  if (!BUILD_ID_PATTERN.test(id)) {
    throw new Error(`tools/build-id: "${id}" is not YYYYMMDD-HHMM-<7 to 12 lowercase hex digits>`);
  }
  return id;
}

/** The short hash of HEAD (7 characters, more if git needs them to stay unique). */
export function gitShortSha(cwd: string): string {
  return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
