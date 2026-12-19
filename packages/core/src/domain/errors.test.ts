import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AppFailure,
  ERROR_CODES,
  OPERATION_IDS,
  appError,
  fail,
  isAppError,
  isErrorCode,
  isOperationId,
  toAppError,
  type AppError,
  type ErrorCode,
} from './index.ts';

describe('the closed error list (03 §6.1)', () => {
  it('has every code of the table, CATEGORY_TOO_LARGE included, once', () => {
    expect([...ERROR_CODES].sort()).toEqual(
      [
        'AUTH_REFUSED',
        'ACCOUNT_EXPIRED',
        'ACCOUNT_DISABLED',
        'ACCOUNT_BUSY',
        'PROVIDER_UNREACHABLE',
        'PROVIDER_DOWN',
        'DEVICE_OFFLINE',
        'NOT_XTREAM',
        'FORMAT_UNSUPPORTED',
        'TITLE_REMOVED',
        'STREAM_FAILED',
        'COMPANION_UNAVAILABLE',
        'HANDOFF_CODE_EXPIRED',
        'HANDOFF_RATE_LIMITED',
        'STORAGE_FULL',
        'STORAGE_LOST',
        'CATEGORY_TOO_LARGE',
        'DATA_PARTIAL',
        'UNKNOWN',
      ].sort(),
    );
    expect(new Set(OPERATION_IDS).size).toBe(OPERATION_IDS.length);
  });

  it('is closed at type level', () => {
    expectTypeOf<'CATEGORY_TOO_LARGE'>().toExtend<ErrorCode>();
    expectTypeOf<'TIMEOUT'>().not.toExtend<ErrorCode>();
    expectTypeOf<AppError['op']>().toEqualTypeOf<(typeof OPERATION_IDS)[number]>();
  });

  it('recognises codes and operations', () => {
    expect(isErrorCode('NOT_XTREAM')).toBe(true);
    expect(isErrorCode('not_xtream')).toBe(false);
    expect(isErrorCode(3)).toBe(false);
    expect(isOperationId('load-category')).toBe(true);
    expect(isOperationId('LOAD_CATEGORY')).toBe(false);
  });
});

describe('AppError and AppFailure', () => {
  it('builds plain data with the optional fields', () => {
    expect(appError('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4_200_000 })).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 4_200_000,
    });
    expect(appError('UNKNOWN', 'play')).toEqual({ code: 'UNKNOWN', op: 'play' });
  });

  it('throws as an Error that carries the AppError, with no user text and no details', () => {
    const failure = fail('ACCOUNT_BUSY', 'play', { retryAfterMs: 3000, details: 'redacted' });
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toBeInstanceOf(AppFailure);
    expect(failure.name).toBe('AppFailure');
    expect(failure.message).toBe('ACCOUNT_BUSY during play');
    expect(failure.error).toEqual({
      code: 'ACCOUNT_BUSY',
      op: 'play',
      retryAfterMs: 3000,
      details: 'redacted',
    });
    expect(() => {
      throw failure;
    }).toThrow(AppFailure);
  });

  it('validates an AppError that crossed the worker boundary', () => {
    expect(isAppError({ code: 'DATA_PARTIAL', op: 'load-category', skipped: 3 })).toBe(true);
    expect(isAppError({ code: 'PROVIDER_DOWN', op: 'play', httpStatus: 503, details: 'x' })).toBe(
      true,
    );
    for (const bad of [
      null,
      'PROVIDER_DOWN',
      {},
      { code: 'PROVIDER_DOWN' },
      { code: 'NOPE', op: 'play' },
      { code: 'PROVIDER_DOWN', op: 'nope' },
      { code: 'PROVIDER_DOWN', op: 'play', httpStatus: '503' },
      { code: 'PROVIDER_DOWN', op: 'play', retryAfterMs: '1' },
      { code: 'PROVIDER_DOWN', op: 'play', approxBytes: '1' },
      { code: 'PROVIDER_DOWN', op: 'play', skipped: '1' },
      { code: 'PROVIDER_DOWN', op: 'play', details: 42 },
    ]) {
      expect(isAppError(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('turns anything caught into an AppError without copying a foreign message', () => {
    const known = appError('NOT_XTREAM', 'check-account');
    expect(toAppError(new AppFailure(known), 'start')).toEqual(known);
    expect(toAppError(known, 'start')).toEqual(known);
    // A foreign error may hold a URL with credentials: only its absence is checked here.
    const foreign = new Error('GET http://provider.example:8080/player_api.php failed');
    const result = toAppError(foreign, 'check-account');
    expect(result).toEqual({ code: 'UNKNOWN', op: 'check-account' });
    expect(JSON.stringify(result)).not.toContain('provider.example');
    expect(toAppError('a string', 'play')).toEqual({ code: 'UNKNOWN', op: 'play' });
  });

  it('always returns a fresh plain AppError with the known fields only', () => {
    const full = appError('CATEGORY_TOO_LARGE', 'load-category', {
      httpStatus: 200,
      retryAfterMs: 0,
      approxBytes: 4_200_000,
      skipped: 0,
      details: 'redacted',
    });
    const copy = toAppError(full, 'start');
    expect(copy).toEqual(full);
    expect(copy).not.toBe(full);
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(toAppError(new AppFailure(full), 'start')).not.toBe(full);
  });

  it('drops the message of an Error that someone gave an AppError shape (AGENTS.md rule 12)', () => {
    const url = 'http://provider.example:8080/live/USER/PASS/1.ts';
    const shaped = Object.assign(new Error(`GET ${url} failed`), {
      code: 'STREAM_FAILED',
      op: 'play',
      httpStatus: 502,
    });
    expect(isAppError(shaped)).toBe(true);
    const result = toAppError(shaped, 'start');
    expect(result).not.toBe(shaped);
    expect(result).not.toBeInstanceOf(Error);
    expect(result).toEqual({ code: 'STREAM_FAILED', op: 'play', httpStatus: 502 });
    expect(Object.keys(result).sort()).toEqual(['code', 'httpStatus', 'op']);
    expect(JSON.stringify(result)).not.toContain('PASS');
  });

  it('drops the extra fields of a plain object with an AppError shape', () => {
    const smuggled = {
      code: 'STREAM_FAILED',
      op: 'play',
      url: 'http://provider.example:8080/live/USER/PASS/1.ts',
      message: 'USER PASS',
    };
    const result = toAppError(smuggled, 'start');
    expect(result).toEqual({ code: 'STREAM_FAILED', op: 'play' });
    expect('url' in result).toBe(false);
    expect('message' in result).toBe(false);
    expect(JSON.stringify(result)).not.toContain('USER');
  });

  it('copies only the known fields of an AppFailure carrying extra fields', () => {
    const loose = {
      code: 'PROVIDER_DOWN',
      op: 'load-category',
      url: 'http://provider.example:8080',
    } as const;
    // A wider object passes through a variable: TypeScript checks excess properties on literals only.
    const result = toAppError(new AppFailure(loose), 'start');
    expect(result).toEqual({ code: 'PROVIDER_DOWN', op: 'load-category' });
  });
});
