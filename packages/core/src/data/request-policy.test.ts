import { describe, expect, it } from 'vitest';
import { REQUEST_PRIORITIES } from '../ports/index.ts';
import {
  FALLBACK_REQUEST_POLICY,
  MAX_RETRY_AFTER_MS,
  REQUEST_POLICIES,
  requestPolicy,
  retryDelayMs,
} from './request-policy.ts';

const noJitter = (): number => 0;

describe('REQUEST_POLICIES (03 §6.2, one op per row)', () => {
  it('holds the rows of 03 §6.2', () => {
    expect(REQUEST_POLICIES).toEqual({
      'check-account': { timeoutMs: 10_000, retries: 0, lane: 'user' },
      'load-categories': { timeoutMs: 10_000, retries: 3, lane: 'user' },
      'load-category': { timeoutMs: 30_000, retries: 3, lane: 'user' },
      'load-detail': { timeoutMs: 10_000, retries: 2, lane: 'user' },
      'load-epg': { timeoutMs: 5_000, retries: 0, lane: 'visible' },
      play: { timeoutMs: 15_000, retries: 0, lane: 'user' },
    });
  });

  it('never retries an account check, and nothing more than 3 times (US-55 AC4)', () => {
    expect(requestPolicy('check-account').retries).toBe(0);
    for (const policy of Object.values(REQUEST_POLICIES)) {
      expect(policy.retries).toBeLessThanOrEqual(3);
      expect(REQUEST_PRIORITIES).toContain(policy.lane);
    }
  });

  it('gives an op without a row the fallback: 10 s, never retried, user lane', () => {
    expect(requestPolicy('save-settings')).toBe(FALLBACK_REQUEST_POLICY);
    expect(FALLBACK_REQUEST_POLICY).toEqual({ timeoutMs: 10_000, retries: 0, lane: 'user' });
  });
});

describe('retryDelayMs', () => {
  it('backs off 1, 2, 4 s (03 §6.2)', () => {
    expect([1, 2, 3].map((retry) => retryDelayMs(retry, undefined, noJitter))).toEqual([
      1_000, 2_000, 4_000,
    ]);
  });

  it('adds up to a quarter of the backoff as jitter, never less than the backoff', () => {
    expect(retryDelayMs(1, undefined, () => 0.5)).toBe(1_125);
    expect(retryDelayMs(2, undefined, () => 0.999)).toBe(2_500);
  });

  it('waits for Retry-After when it is longer than the backoff, up to 8 s', () => {
    expect(retryDelayMs(1, 6_000, noJitter)).toBe(6_000);
    expect(retryDelayMs(1, MAX_RETRY_AFTER_MS, noJitter)).toBe(8_000);
    expect(retryDelayMs(3, 200, noJitter)).toBe(4_000);
  });

  it('stops when the provider asks for more than 8 s', () => {
    expect(retryDelayMs(1, MAX_RETRY_AFTER_MS + 1, noJitter)).toBeUndefined();
    expect(retryDelayMs(1, Number.POSITIVE_INFINITY, noJitter)).toBeUndefined();
  });

  it('treats a malformed Retry-After as none', () => {
    expect(retryDelayMs(1, Number.NaN, noJitter)).toBe(1_000);
    expect(retryDelayMs(2, -5, noJitter)).toBe(2_000);
  });
});
