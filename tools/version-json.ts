// tools/version-json: the Vite plugin that writes /version.json at the root of the web build
// (docs/04 §1.5 B4; ADR-0009 §4; docs/06 §5.2; FND-07). salon-activate reads `buildId` (an upload
// must carry the ID it is deployed as) and `mode` (production takes "production" builds only); the
// app's update check (CORE-13) compares `buildId`. The keys match the bootstrap release's file.
import type { Plugin } from 'vite';
import { formatBuildId } from './build-id.ts';

export const BUILD_MODES = ['production', 'test'] as const;
export type BuildMode = (typeof BUILD_MODES)[number];

export interface VersionInfo {
  /** The product version, from the root package.json (04 §7.5). */
  readonly version: string;
  /** `YYYYMMDD-HHMM-<git short sha>`, UTC. */
  readonly buildId: string;
  /** ISO 8601, UTC; the same minute as `buildId`. */
  readonly builtAt: string;
  /** "test" builds (test hooks, the QA client) may run on staging only (ADR-0009 §4). */
  readonly mode: BuildMode;
}

/** What is known when the Vite config loads; the mode comes from `vite build --mode`. */
export type BuildStamp = Omit<VersionInfo, 'mode'>;

export function isBuildMode(value: unknown): value is BuildMode {
  return (BUILD_MODES as readonly unknown[]).includes(value);
}

export function toBuildMode(mode: string): BuildMode {
  if (!isBuildMode(mode)) {
    throw new Error(
      `tools/version-json: build mode "${mode}" is neither "production" nor "test" (ADR-0009 §4)`,
    );
  }
  return mode;
}

/** One clock reading for both the buildId and builtAt. */
export function buildStamp(input: { version: string; at: Date; sha: string }): BuildStamp {
  return {
    version: input.version,
    buildId: formatBuildId(input.at, input.sha),
    builtAt: input.at.toISOString(),
  };
}

/**
 * Emits `version.json` next to index.html (not under assets/). The mode is checked when a build
 * starts, not when the config loads, so tools that only read the config (knip) still can.
 */
export function versionJson(stamp: BuildStamp): Plugin {
  let viteMode = '';
  return {
    name: 'salon:version-json',
    apply: 'build',
    configResolved(config) {
      viteMode = config.mode;
      toBuildMode(viteMode);
    },
    generateBundle() {
      const info: VersionInfo = { ...stamp, mode: toBuildMode(viteMode) };
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(info)}\n`,
      });
    },
  };
}
