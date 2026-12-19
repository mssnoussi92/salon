// The UpdateService's web side (CORE-13; SRV-20, US-62 AC4; ADR-0009 §4; 06 §3.4): this page's build,
// from the `/r/<buildId>/` its assets load from; `/version.json` from the page's own server past
// the HTTP cache; and the start that failed (a catalogue chunk that didn't load), which loads the
// deployed build once when it isn't this page's.
import { buildIdFromBase, deployedBuildId } from '@salon/core/app';

/** This page's build: Vite's `base` is `/r/<buildId>/` in a build, `/` on the dev server (null). */
export function runningBuild(): string | null {
  return buildIdFromBase(import.meta.env.BASE_URL);
}

/**
 * `/version.json`'s body, past the HTTP cache (06 §3.4 serves it `no-cache`): the app's own file
 * on its own origin, no new host (US-58 AC1). Rejects when it doesn't load.
 */
export async function fetchVersionJson(signal: AbortSignal): Promise<unknown> {
  const response = await fetch('/version.json', { cache: 'no-store', signal });
  if (!response.ok) throw new Error(`version.json: HTTP ${String(response.status)}`);
  return (await response.json()) as unknown;
}

/** In `sessionStorage`: the build this tab already reloaded for after a failed start. */
export const RELOADED_FOR_KEY = 'salon.update.reloadedFor';

interface StartRecovery {
  readonly running: string | null;
  readonly fetchVersion: (signal: AbortSignal) => Promise<unknown>;
  /** `window.sessionStorage`, looked up at the call: the lookup throws where storage is off. */
  readonly session: () => Pick<Storage, 'getItem' | 'setItem'>;
  readonly reload: () => void;
}

/**
 * The start failed (03 §6.4: a catalogue chunk that didn't load leaves no screen to show): when
 * another build is deployed, the page loads it, once per build in this tab, so a start that fails
 * again never loops. True when it reloads. Never rejects.
 */
export async function recoverStart(deps: StartRecovery): Promise<boolean> {
  if (deps.running === null) return false;
  let deployed: string | null;
  try {
    deployed = deployedBuildId(await deps.fetchVersion(new AbortController().signal));
  } catch {
    return false;
  }
  if (deployed === null || deployed === deps.running) return false;
  try {
    const session = deps.session();
    if (session.getItem(RELOADED_FOR_KEY) === deployed) return false;
    session.setItem(RELOADED_FOR_KEY, deployed);
  } catch {
    return false; // no way to remember it: no reload, rather than a loop
  }
  deps.reload();
  return true;
}
