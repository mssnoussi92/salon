// Which build is running (CMP-01; docs/06 §5.2). build.ts puts the web build's own version.json
// beside server.mjs, so the companion and the web app of one release carry the same buildId, and
// salon-activate can wait until /api/v1/health reports it. Running from source there is no file.
import { readFileSync } from 'node:fs';

export interface BuildInfo {
  /** The product version (04 §7.5). */
  readonly version: string;
  /** `YYYYMMDD-HHMM-<git short sha>`, or `dev` from source. */
  readonly buildId: string;
  /** Its About has TMDB's notice and logo (tmdb-notice.ts). Without both TMDB is asked nothing (CMP-06). */
  readonly hasTmdbNotice?: boolean;
}

export const DEV_BUILD: BuildInfo = { version: '0.0.0', buildId: 'dev' };

/** The version.json at `file`, or undefined when it is missing or not one. */
export function readBuildInfo(file: URL): BuildInfo | undefined {
  try {
    const info = JSON.parse(readFileSync(file, 'utf8')) as Partial<BuildInfo> | null;
    const { version, buildId } = info ?? {};
    if (typeof version === 'string' && typeof buildId === 'string') return { version, buildId };
  } catch {
    // Missing or not JSON: the caller decides (only `dev` may run without one).
  }
  return undefined;
}
