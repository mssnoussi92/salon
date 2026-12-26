// When each provider's server had its build of the day (US-72; OD-30 item 2; ADR-0011 §1, AM-74), for the
// whole house: a device can't know of another device's build. In a small file beside the indexes, so a
// restart forgets nothing. A server is an HMAC there (identity.ts): no host in clear, in the file or in a
// line of the log. Nothing older than a day is kept.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from '@salon/core/ports';
import type { ServerDays } from './types.ts';

export const DAY_MS = 24 * 60 * 60_000;
/** No index's name, so the folder's clean-up leaves it alone (index-files.ts). */
export const DAYS_FILE = 'server-days.json';

export interface ServerDaysDeps {
  readonly dir: string;
  readonly now: () => number;
  readonly log: Pick<Logger, 'warn'>;
}

/** What the file says; anything else in it is nobody's day. */
function daysIn(text: string): [string, number][] {
  const said: unknown = JSON.parse(text);
  if (typeof said !== 'object' || said === null) return [];
  return Object.entries(said).filter(
    (one): one is [string, number] => /^[0-9a-f]{32}$/.test(one[0]) && Number.isFinite(one[1]),
  );
}

export function createServerDays({ dir, now, log }: ServerDaysDeps): ServerDays {
  const path = join(dir, DAYS_FILE);
  const usedAt = new Map<string, number>();
  /**
   * What is left of a day that began at `at`. One in the future is over: the clock was moved back, and
   * nobody knows when it really began. Better one build too many than a refusal of more than 24 h.
   */
  const left = (at: number): number => {
    const age = now() - at;
    return age < 0 ? 0 : Math.max(0, DAY_MS - age);
  };

  return {
    open() {
      try {
        for (const [server, at] of daysIn(readFileSync(path, 'utf8'))) usedAt.set(server, at);
      } catch (caught) {
        // None yet. Otherwise a day may be used twice, once.
        if ((caught as NodeJS.ErrnoException).code !== 'ENOENT') log.warn('server days not read');
      }
    },

    leftOf: (server) => left(usedAt.get(server) ?? -Infinity),

    use(server) {
      usedAt.set(server, now());
      for (const [one, at] of usedAt) if (left(at) === 0) usedAt.delete(one);
      // At once, and whole: the build that follows may end the process.
      try {
        writeFileSync(`${path}.new`, JSON.stringify(Object.fromEntries(usedAt)), { mode: 0o600 });
        renameSync(`${path}.new`, path);
      } catch {
        log.warn('server days not kept');
      }
    },
  };
}
