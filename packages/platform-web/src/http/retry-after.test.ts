import { describe, expect, it } from 'vitest';
import { retryAfterMs } from './retry-after.ts';

const NOW = Date.UTC(2026, 11, 9, 8, 0, 0);

describe('retryAfterMs (RFC 9110 §10.2.3)', () => {
  it('is undefined when the header is absent or not exposed', () => {
    expect(retryAfterMs(null, NOW)).toBeUndefined();
  });

  it.each([
    ['0', 0],
    ['3', 3_000],
    [' 120 ', 120_000],
  ])('reads delay-seconds: %j', (value, ms) => {
    expect(retryAfterMs(value, NOW)).toBe(ms);
  });

  it.each([
    ['Wed, 09 Dec 2026 08:00:05 GMT', 5_000],
    ['Wednesday, 09-Dec-26 08:00:30 GMT', 30_000],
    ['Wed, 09 Dec 2026 07:59:00 GMT', 0],
  ])('reads an HTTP-date from the device clock, never below 0: %j', (value, ms) => {
    expect(retryAfterMs(value, NOW)).toBe(ms);
  });

  it.each(['', 'soon', '-1', '1.5', '3 s', 'Wed, 99 Foo 2026 GMT'])(
    'is undefined for anything else: %j',
    (value) => {
      expect(retryAfterMs(value, NOW)).toBeUndefined();
    },
  );
});
