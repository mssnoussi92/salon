// `/version.json` as the About pane reads it (UI-08; FND-07, tools/version-json.ts; US-54 AC1).
// The file is the app's own, on its own origin, but it is checked field by field all the same: a
// field that is missing or of the wrong kind makes the whole answer unusable, never "undefined" on
// screen. With Settings and Diagnostics, not in the first download (CHORE-SIZE-17): what looks for a
// new version there is apps/web's own reader (updates.ts).
import type { VersionInfo } from './types.ts';

/** `YYYYMMDD-HHMM-<git short sha>` (04 §7.5, ADR-0009; tools/build-id.ts `BUILD_ID_PATTERN`). */
const BUILD_ID = /^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$/;

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** The version info, or null when the body isn't a `version.json` this build can read. */
export function parseVersionInfo(body: unknown): VersionInfo | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  const version = text(record['version']);
  const buildId = text(record['buildId']);
  const builtAt = Date.parse(text(record['builtAt']) ?? '');
  const mode = record['mode'];
  if (version === undefined || buildId === undefined || !BUILD_ID.test(buildId)) return null;
  if (Number.isNaN(builtAt) || (mode !== 'production' && mode !== 'test')) return null;
  return { version, buildId, builtAt, test: mode === 'test' };
}

/**
 * Reads `/version.json` from the page's own server, past the HTTP cache (06 §3.4 serves it
 * no-cache): the app's own file on its own origin, no new host (US-58 AC1).
 */
export function fetchVersionJson(): Promise<unknown> {
  return fetch('/version.json', { cache: 'no-store' }).then((response) =>
    response.ok
      ? (response.json() as Promise<unknown>)
      : Promise.reject(new Error(`about: version.json: HTTP ${String(response.status)}`)),
  );
}
