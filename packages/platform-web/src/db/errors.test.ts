// Storage failures as AppFailures (04 §7.3; ports/storage.ts: quota is STORAGE_FULL, op save-library).
import { AppFailure, fail } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { isQuotaExceeded, toDbFailure } from './errors.ts';

describe('isQuotaExceeded', () => {
  it('knows QuotaExceededError by name or by its legacy code 22', () => {
    expect(isQuotaExceeded(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaExceeded({ name: 'Error', code: 22 })).toBe(true);
    expect(isQuotaExceeded(new DOMException('gone', 'AbortError'))).toBe(false);
    expect(isQuotaExceeded(null)).toBe(false);
    expect(isQuotaExceeded('QuotaExceededError')).toBe(false);
  });
});

describe('toDbFailure', () => {
  it('keeps an AppFailure as it is', () => {
    const failure = fail('STORAGE_LOST', 'start');
    expect(toDbFailure(failure, 'load-library')).toBe(failure);
  });

  it('turns quota into STORAGE_FULL, op save-library, whatever the caller was doing', () => {
    const failure = toDbFailure(new DOMException('full', 'QuotaExceededError'), 'load-library');
    expect(failure.error).toEqual({ code: 'STORAGE_FULL', op: 'save-library' });
  });

  it('keeps only the exception name, never its message', () => {
    const failure = toDbFailure(
      new DOMException('Key /live/USER/PASS/1.ts not found', 'NotFoundError'),
      'load-library',
    );
    expect(failure).toBeInstanceOf(AppFailure);
    expect(failure.error).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB NotFoundError',
    });
    expect(JSON.stringify(failure.error)).not.toContain('USER');
  });

  it('drops a name that is not a plain error identifier', () => {
    const odd = { name: 'http://provider.example:8080/USER Error' };
    expect(toDbFailure(odd, 'save-library').error).toEqual({ code: 'UNKNOWN', op: 'save-library' });
    expect(toDbFailure(undefined, 'start').error).toEqual({ code: 'UNKNOWN', op: 'start' });
    expect(toDbFailure({ name: 42 }, 'start').error).toEqual({ code: 'UNKNOWN', op: 'start' });
  });
});
