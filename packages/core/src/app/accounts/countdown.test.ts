// The expiry countdown (US-09 AC1–AC3; UX §2.3) and the partly hidden host (UX §1). Placeholders only.
import { describe, expect, it } from 'vitest';
import { sourceKeyOf, type AccountStatus, type SourceKey } from '../../domain/index.ts';
import { DAY, HOUR, MINUTE, NOW } from './accounts.test-support.ts';
import { countdownOf, nextMinuteIn } from './countdown.ts';
import { maskHost } from './index.ts';

const expiring = (expiresAt: number | null | undefined): AccountStatus =>
  expiresAt === undefined
    ? { state: 'active', checkedAt: NOW }
    : { state: 'active', expiresAt, checkedAt: NOW };

describe('countdownOf', () => {
  it('names no time without an expiry, and tells "no expiry" from "not known" (US-09 AC2)', () => {
    expect(countdownOf(expiring(null), NOW)).toEqual({ band: 'never', minutesLeft: null });
    expect(countdownOf(expiring(undefined), NOW)).toEqual({ band: 'unknown', minutesLeft: null });
  });

  it.each([
    [8 * DAY, 'later'],
    [7 * DAY, 'week'],
    [3 * DAY + 4 * HOUR, 'week'],
    [6 * HOUR, 'week'],
    [6 * HOUR - 1, 'warning'],
    [HOUR, 'warning'],
    [HOUR - 1, 'danger'],
    [1, 'danger'],
    [0, 'expired'],
    [-DAY, 'expired'],
  ] as const)('%d ms left is %s (US-09 AC1)', (left, band) => {
    expect(countdownOf(expiring(NOW + left), NOW).band).toBe(band);
  });

  it('counts whole minutes, rounded down, and 0 once expired', () => {
    expect(countdownOf(expiring(NOW + 23 * HOUR + 41 * MINUTE + 59_999), NOW).minutesLeft).toBe(
      23 * 60 + 41,
    );
    expect(countdownOf(expiring(NOW + 30_000), NOW).minutesLeft).toBe(0);
    expect(countdownOf(expiring(NOW - MINUTE), NOW).minutesLeft).toBe(0);
  });

  it('counts by the time it is given: the provider’s, not the device’s (US-09 AC3)', () => {
    const status = expiring(NOW + 2 * HOUR);
    // The device is an hour behind the provider: an hour is left, not two.
    expect(countdownOf(status, NOW + HOUR)).toEqual({ band: 'warning', minutesLeft: 60 });
  });
});

describe('nextMinuteIn', () => {
  it('waits for the next change of the minute shown', () => {
    // 5 min 1.5 s left shows 5 min until 4:59.999.
    expect(nextMinuteIn(expiring(NOW + 5 * MINUTE + 1_500), NOW)).toBe(1_501);
    expect(nextMinuteIn(expiring(NOW + 5 * MINUTE), NOW)).toBe(1);
  });

  it('is null once nothing changes any more', () => {
    expect(nextMinuteIn(expiring(null), NOW)).toBeNull();
    expect(nextMinuteIn(expiring(undefined), NOW)).toBeNull();
    expect(nextMinuteIn(expiring(NOW), NOW)).toBeNull();
  });
});

describe('maskHost', () => {
  const key = (host: string, scheme: 'http' | 'https' = 'http', port = 8080): SourceKey =>
    sourceKeyOf('xtream', { scheme, host, port });

  it('keeps the scheme, three characters of the host and the port (UX §1)', () => {
    expect(maskHost(key('provider.example'))).toBe('http://pro•••:8080');
    expect(maskHost(key('provider.example', 'https', 443))).toBe('https://pro•••:443');
  });

  it('never shows a short host whole', () => {
    expect(maskHost(key('ab'))).toBe('http://a•••:8080');
    expect(maskHost(key('a'))).toBe('http://•••:8080');
  });

  it('shows nothing of a key that isn’t one', () => {
    expect(maskHost('not a key' as SourceKey)).toBe('•••');
  });
});
