// The M8 counters (CORE-14; PRD §1.4 M8; 03 §6.6): whose failure each code is, M8 from the counts,
// counts added across sessions and tabs, and the stored record read back.
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../domain/index.ts';
import {
  FAILURE_SIDES,
  NO_COUNTS,
  addCounts,
  failureSide,
  isEmpty,
  m8Of,
  readCounters,
  type PlayCounters,
} from './counters.ts';

describe('failureSide: what M8 leaves out', () => {
  it('the PRD’s examples: an expired account, the provider down, a removed title, a format the device can’t play', () => {
    expect(failureSide('ACCOUNT_EXPIRED')).toBe('provider');
    expect(failureSide('PROVIDER_DOWN')).toBe('provider');
    expect(failureSide('TITLE_REMOVED')).toBe('provider');
    expect(failureSide('FORMAT_UNSUPPORTED')).toBe('device');
  });

  it('the app answers for what the classifier can’t pin down, and for anything else', () => {
    expect(failureSide('STREAM_FAILED')).toBe('app');
    expect(failureSide('UNKNOWN')).toBe('app');
    expect(failureSide('STORAGE_FULL')).toBe('app');
    // Every code has a side.
    for (const code of ERROR_CODES) expect(FAILURE_SIDES).toContain(failureSide(code));
  });
});

describe('m8Of', () => {
  it('is the started share of the plays that didn’t fail on the provider’s or the device’s side', () => {
    const counters: PlayCounters = {
      started: 57,
      failed: { STREAM_FAILED: 2, UNKNOWN: 1, ACCOUNT_BUSY: 4, FORMAT_UNSUPPORTED: 3 },
      dropped: { STREAM_FAILED: 5 },
    };
    expect(m8Of(counters)).toEqual({
      plays: 60,
      started: 57,
      appFailed: 3,
      excluded: 7,
      rate: 0.95,
    });
  });

  it('has no rate before any play; a play that only failed on the provider’s side is none', () => {
    expect(m8Of(NO_COUNTS)).toEqual({ plays: 0, started: 0, appFailed: 0, excluded: 0 });
    expect(m8Of({ started: 0, failed: { PROVIDER_DOWN: 2 }, dropped: {} })).toEqual({
      plays: 0,
      started: 0,
      appFailed: 0,
      excluded: 2,
    });
  });
});

describe('addCounts and isEmpty', () => {
  it('adds per code and keeps the earliest since', () => {
    const a: PlayCounters = { since: 2_000, started: 3, failed: { UNKNOWN: 1 }, dropped: {} };
    const b: PlayCounters = {
      since: 1_000,
      started: 2,
      failed: { UNKNOWN: 2, ACCOUNT_BUSY: 1 },
      dropped: { STREAM_FAILED: 1 },
    };
    expect(addCounts(a, b)).toEqual({
      since: 1_000,
      started: 5,
      failed: { UNKNOWN: 3, ACCOUNT_BUSY: 1 },
      dropped: { STREAM_FAILED: 1 },
    });
    expect(addCounts(NO_COUNTS, a).since).toBe(2_000);
    expect(addCounts(a, NO_COUNTS).since).toBe(2_000);
    expect(addCounts(NO_COUNTS, NO_COUNTS)).toEqual(NO_COUNTS);
  });

  it('a since alone counts nothing', () => {
    expect(isEmpty(NO_COUNTS)).toBe(true);
    expect(isEmpty({ since: 5, started: 0, failed: {}, dropped: {} })).toBe(true);
    expect(isEmpty({ started: 1, failed: {}, dropped: {} })).toBe(false);
    expect(isEmpty({ started: 0, failed: { UNKNOWN: 1 }, dropped: {} })).toBe(false);
    expect(isEmpty({ started: 0, failed: {}, dropped: { UNKNOWN: 1 } })).toBe(false);
  });
});

describe('readCounters: the stored record', () => {
  it('reads its known fields; damaged parts count as none', () => {
    expect(
      readCounters({
        key: 'plays',
        since: 1_000,
        started: 4,
        failed: { STREAM_FAILED: 2, NOPE: 3, UNKNOWN: -1 },
        dropped: { ACCOUNT_BUSY: 1.5, PROVIDER_DOWN: 1 },
      }),
    ).toEqual({
      since: 1_000,
      started: 4,
      failed: { STREAM_FAILED: 2 },
      dropped: { PROVIDER_DOWN: 1 },
    });
    expect(readCounters(undefined)).toEqual(NO_COUNTS);
    expect(readCounters({ started: 'many', failed: 'x', since: -5 })).toEqual(NO_COUNTS);
  });
});
