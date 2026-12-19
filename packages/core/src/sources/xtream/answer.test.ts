import { describe, expect, it } from 'vitest';
import { AppFailure, fail, type AppError } from '../../domain/index.ts';
import { parseBody, statusFailure, transportFailure } from './answer.ts';

// Placeholders only (AGENTS.md rule 2).
function errorOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

describe('statusFailure (03 §6.1, US-04 AC2–AC5)', () => {
  it.each([200, 204, 299])('%i is not a failure', (status) => {
    expect(statusFailure(status, 'load-category')).toBeUndefined();
  });

  it.each([
    [401, { code: 'AUTH_REFUSED', op: 'check-account', httpStatus: 401 }],
    [403, { code: 'AUTH_REFUSED', op: 'check-account', httpStatus: 403 }],
    [429, { code: 'PROVIDER_DOWN', op: 'check-account', httpStatus: 429 }],
    [500, { code: 'PROVIDER_DOWN', op: 'check-account', httpStatus: 500 }],
    [503, { code: 'PROVIDER_DOWN', op: 'check-account', httpStatus: 503 }],
    [521, { code: 'PROVIDER_DOWN', op: 'check-account', httpStatus: 521 }],
    [404, { code: 'NOT_XTREAM', op: 'check-account', httpStatus: 404, details: 'status' }],
    [302, { code: 'NOT_XTREAM', op: 'check-account', httpStatus: 302, details: 'status' }],
    [600, { code: 'NOT_XTREAM', op: 'check-account', httpStatus: 600, details: 'status' }],
  ])('%i → %j', (status, expected) => {
    expect(statusFailure(status, 'check-account')?.error).toStrictEqual(expected);
  });

  it('keeps Retry-After on a 429 or 5xx, never on a refusal', () => {
    expect(statusFailure(429, 'load-categories', 2_000)?.error).toStrictEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-categories',
      httpStatus: 429,
      retryAfterMs: 2_000,
    });
    expect(statusFailure(403, 'load-categories', 2_000)?.error.retryAfterMs).toBeUndefined();
  });
});

describe('parseBody: bodies that are not Xtream JSON (research §2.7)', () => {
  it.each([
    ['', 'empty-body'],
    ['  \n ', 'empty-body'],
    ['<!doctype html><title>Example</title>', 'html'],
    ['  <html></html>', 'html'],
    ['Example plain text', 'not-json'],
    ['[{"category_id":"9101","category_na', 'not-json'],
    ['null', 'null-body'],
  ])('%j → NOT_XTREAM (%s)', (text, details) => {
    expect(errorOf(() => parseBody(text, 'load-categories'))).toStrictEqual({
      code: 'NOT_XTREAM',
      op: 'load-categories',
      details,
    });
  });

  it('parses JSON, after a byte-order mark and whitespace', () => {
    expect(parseBody('﻿ [1, "2"] ', 'load-category')).toStrictEqual([1, '2']);
    expect(parseBody('{"a":"\\/b"}', 'load-category')).toStrictEqual({ a: '/b' });
    expect(parseBody('0', 'load-category')).toBe(0);
  });
});

describe('transportFailure', () => {
  const never = (): boolean => false;

  it('passes the transport’s own failures on with their fields', () => {
    for (const failure of [
      fail('PROVIDER_UNREACHABLE', 'load-category'),
      fail('DEVICE_OFFLINE', 'load-category'),
      fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 4_200_000 }),
      fail('UNKNOWN', 'load-category', { details: 'aborted' }),
    ]) {
      const passed = transportFailure(failure, 'load-category', never);
      expect(passed).toBeInstanceOf(AppFailure);
      expect(passed.error).toStrictEqual(failure.error);
    }
  });

  it('keeps no message, stack or URL of a foreign error', () => {
    const foreign = new TypeError('fetch http://provider.example:8080/?username=USER');
    expect(transportFailure(foreign, 'check-account', never).error).toStrictEqual({
      code: 'UNKNOWN',
      op: 'check-account',
    });
  });

  it('drops details that hold a credential', () => {
    const leaky = fail('PROVIDER_UNREACHABLE', 'check-account', {
      details: 'GET /player_api.php?username=USER',
      httpStatus: 0,
    });
    const passed = transportFailure(leaky, 'check-account', (text) => text.includes('USER'));
    expect(passed.error).toStrictEqual({
      code: 'PROVIDER_UNREACHABLE',
      op: 'check-account',
      httpStatus: 0,
    });
  });
});
