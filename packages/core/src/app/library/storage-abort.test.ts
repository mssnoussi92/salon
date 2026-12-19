// One more try after the browser aborted an open or a delete (CORE-07a §11, PR #41). The open of
// salon-library is in library-db.test.ts; here the predicate and the US-53 reset's delete.
import { describe, expect, it, vi } from 'vitest';
import { failureOf, flush } from '../../data/catalogue.test-support.ts';
import { appError, fail } from '../../domain/index.ts';
import { RecordingLogger, testClock } from './library.test-support.ts';
import { STORAGE_ABORT_RETRY_MS, isStorageAbort, retryAfterStorageAbort } from './storage-abort.ts';

const aborted = (op: 'start' | 'reset-app') =>
  fail('UNKNOWN', op, { details: 'IndexedDB AbortError' });

describe('isStorageAbort', () => {
  it('is the idb adapter’s AbortError, as an AppFailure or as plain data', () => {
    expect(isStorageAbort(aborted('reset-app'))).toBe(true);
    expect(isStorageAbort(appError('UNKNOWN', 'start', { details: 'IndexedDB AbortError' }))).toBe(
      true,
    );
    expect(isStorageAbort(fail('UNKNOWN', 'start', { details: 'IndexedDB blocked' }))).toBe(false);
    expect(isStorageAbort(fail('STORAGE_FULL', 'save-library'))).toBe(false);
    expect(isStorageAbort(new Error('AbortError'))).toBe(false);
  });
});

describe('retryAfterStorageAbort around "Reset app" (US-53)', () => {
  it('deletes again after the pause when the first delete was aborted', async () => {
    const clock = testClock();
    const log = new RecordingLogger();
    const deleteAll = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(aborted('reset-app'))
      .mockResolvedValueOnce(undefined);
    const reset = retryAfterStorageAbort(clock, deleteAll, log);
    await flush();
    expect(deleteAll).toHaveBeenCalledTimes(1);
    clock.advance(STORAGE_ABORT_RETRY_MS);
    await reset;
    expect(deleteAll).toHaveBeenCalledTimes(2);
    expect(log.lines).toEqual([
      {
        level: 'warn',
        message: 'storage: IndexedDB aborted, trying once more',
        fields: { op: 'reset-app' },
      },
    ]);
  });

  it('passes on any other failure at once, and works without a logger', async () => {
    const deleteAll = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(fail('UNKNOWN', 'reset-app', { details: 'IndexedDB blocked' }));
    expect(await failureOf(retryAfterStorageAbort(testClock(), deleteAll))).toEqual({
      code: 'UNKNOWN',
      op: 'reset-app',
      details: 'IndexedDB blocked',
    });
    expect(deleteAll).toHaveBeenCalledTimes(1);

    const clock = testClock();
    const twice = vi.fn<() => Promise<number>>().mockRejectedValue(aborted('reset-app'));
    const result = failureOf(retryAfterStorageAbort(clock, twice));
    await flush();
    clock.advance(STORAGE_ABORT_RETRY_MS);
    expect(await result).toMatchObject({ details: 'IndexedDB AbortError' });
    expect(twice).toHaveBeenCalledTimes(2);
  });
});
