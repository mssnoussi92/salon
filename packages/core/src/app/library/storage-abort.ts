// One more try after the browser cleared the origin's data under an open or a delete (CORE-07a §11,
// PR #41). When the user clears site data, when Chromium evicts best-effort storage (Salon always
// is: `navigator.storage.persist` is banned, AGENTS.md rule 6) or when another tab resets the app,
// an IndexedDB open or delete still waiting fails with AbortError: the idb adapter's AppFailure
// UNKNOWN with details `IndexedDB AbortError`. The adapter doesn't retry; its callers try once
// more, after a short pause: `openLibraryDb` here, and the US-53 reset around `deleteAll()`.
import { toAppError } from '../../domain/index.ts';
import type { Clock, Logger } from '../../ports/index.ts';

/**
 * How long to wait before the second try. UNVERIFIED: the race was inferred from two CI logs, never
 * reproduced (PR #41); the browser needs a moment to finish tearing the origin's data down.
 */
export const STORAGE_ABORT_RETRY_MS = 250;

/** The idb adapter's failure when the browser aborted an open or a delete in flight. */
export function isStorageAbort(caught: unknown): boolean {
  const error = toAppError(caught, 'start');
  return error.code === 'UNKNOWN' && error.details === 'IndexedDB AbortError';
}

/**
 * Runs `run`; if it fails with {@link isStorageAbort}, waits {@link STORAGE_ABORT_RETRY_MS} on the
 * clock and runs it once more. Any other failure, and the second one, is passed on as it is.
 */
export async function retryAfterStorageAbort<T>(
  clock: Clock,
  run: () => Promise<T>,
  log?: Logger,
): Promise<T> {
  try {
    return await run();
  } catch (caught) {
    if (!isStorageAbort(caught)) throw caught;
    log?.warn('storage: IndexedDB aborted, trying once more', {
      op: toAppError(caught, 'start').op,
    });
  }
  await new Promise<void>((resolve) => {
    clock.after(STORAGE_ABORT_RETRY_MS, resolve);
  });
  return run();
}
