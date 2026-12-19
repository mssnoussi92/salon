// The perf log's events (CORE-14; DIAG-10; 03 §6.6, §0.2 A1): the shares, the stored shape and
// the nearest-rank P50/P90 per type.
import { describe, expect, it } from 'vitest';
import {
  MAX_PERF_ID_LENGTH,
  PERF_EVENT_TYPES,
  perfEventOf,
  percentiles,
  readPerfEvent,
  summarize,
  type PerfEvent,
} from './perf-log.ts';

const AT = Date.UTC(2026, 11, 12, 20);

describe('perfEventOf: the shares of a span (03 §6.6)', () => {
  it('a play: app = request − input, network = first frame − request', () => {
    expect(
      perfEventOf(
        {
          type: 'play-live',
          start: 1_000,
          request: 1_180.4,
          end: 3_400,
          kind: 'live',
          id: '42',
          engine: 'hlsjs',
        },
        AT,
      ),
    ).toEqual({
      at: AT,
      type: 'play-live',
      kind: 'live',
      id: '42',
      totalMs: 2_400,
      appMs: 180,
      networkMs: 2_220,
      engine: 'hlsjs',
      outcome: 'ok',
    });
  });

  it('a zap: the settle delay is kept apart from both shares (A1)', () => {
    expect(
      perfEventOf({ type: 'zap', start: 0, settled: 400, request: 470, end: 2_470 }, AT),
    ).toMatchObject({ totalMs: 2_470, settleMs: 400, appMs: 70, networkMs: 2_000 });
  });

  it('a cached list is all the app’s; a list from the network has no split', () => {
    expect(
      perfEventOf({ type: 'category-open', start: 10, end: 310, cached: true }, AT),
    ).toMatchObject({ totalMs: 300, appMs: 300, networkMs: 0, cached: true });
    const network = perfEventOf(
      { type: 'category-open', start: 10, end: 2_010, cached: false },
      AT,
    );
    expect(network).toMatchObject({ totalMs: 2_000, cached: false });
    expect(network).not.toHaveProperty('appMs');
    expect(network).not.toHaveProperty('networkMs');
  });

  it('keeps an outcome, and cuts a long id', () => {
    const event = perfEventOf(
      {
        type: 'category-open',
        start: 0,
        end: 50,
        id: 'x'.repeat(100),
        outcome: 'CATEGORY_TOO_LARGE',
      },
      AT,
    );
    expect(event?.outcome).toBe('CATEGORY_TOO_LARGE');
    expect(event?.id).toHaveLength(MAX_PERF_ID_LENGTH);
  });

  it('drops a span whose marks are out of order or not numbers: never a negative duration', () => {
    expect(perfEventOf({ type: 'play-vod', start: 100, end: 50 }, AT)).toBeUndefined();
    expect(perfEventOf({ type: 'play-vod', start: 0, request: 80, end: 50 }, AT)).toBeUndefined();
    expect(perfEventOf({ type: 'zap', start: 100, settled: 50, end: 500 }, AT)).toBeUndefined();
    expect(
      perfEventOf({ type: 'zap', start: 0, settled: 400, request: 300, end: 900 }, AT),
    ).toBeUndefined();
    expect(perfEventOf({ type: 'play-vod', start: Number.NaN, end: 50 }, AT)).toBeUndefined();
    expect(perfEventOf({ type: 'play-vod', start: 0, request: Infinity, end: 50 }, AT)).toBe(
      undefined,
    );
    expect(perfEventOf({ type: 'home-ready', start: 0, end: 0 }, AT)).toMatchObject({
      totalMs: 0,
    });
  });
});

describe('readPerfEvent: salon-diag is never trusted', () => {
  const event: PerfEvent = {
    at: AT,
    type: 'zap',
    kind: 'live',
    id: '7',
    totalMs: 2_000,
    appMs: 60,
    networkMs: 1_540,
    settleMs: 400,
    engine: 'hlsjs',
    cached: false,
    outcome: 'ok',
  };

  it('reads an event back as it was, with its known fields only', () => {
    expect(readPerfEvent(event)).toEqual(event);
    expect(
      readPerfEvent({ ...event, url: 'http://provider.example:8080/live/U/P/7.m3u8' }),
    ).toEqual(event);
    expect(readPerfEvent({ ...event, outcome: 'STREAM_FAILED' })?.outcome).toBe('STREAM_FAILED');
  });

  it('drops what isn’t an event; drops a field that isn’t one of its kind', () => {
    for (const bad of [
      null,
      'zap',
      { ...event, type: 'search' },
      { ...event, at: -1 },
      { ...event, totalMs: Number.NaN },
      { ...event, outcome: 'NOPE' },
    ]) {
      expect(readPerfEvent(bad)).toBeUndefined();
    }
    expect(
      readPerfEvent({
        ...event,
        kind: 'radio',
        engine: 'flash',
        cached: 'yes',
        appMs: -3,
        id: 7,
      }),
    ).toEqual({
      at: AT,
      type: 'zap',
      totalMs: 2_000,
      networkMs: 1_540,
      settleMs: 400,
      outcome: 'ok',
    });
    expect(readPerfEvent({ ...event, id: 'y'.repeat(90) })?.id).toHaveLength(MAX_PERF_ID_LENGTH);
  });
});

describe('percentiles: nearest rank', () => {
  it('is always a measured value', () => {
    expect(percentiles([])).toBeUndefined();
    expect(percentiles([700])).toEqual({ p50: 700, p90: 700 });
    expect(percentiles([4, 1, 3, 2])).toEqual({ p50: 2, p90: 4 });
    const ten = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => n * 100);
    expect(percentiles(ten)).toEqual({ p50: 500, p90: 900 });
    const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentiles(twenty)).toEqual({ p50: 10, p90: 18 });
  });
});

describe('summarize: one line per type, in the list’s order', () => {
  const ev = (
    type: PerfEvent['type'],
    totalMs: number,
    extra: Partial<PerfEvent> = {},
  ): PerfEvent => ({
    at: AT,
    type,
    totalMs,
    outcome: 'ok',
    ...extra,
  });

  it('P50/P90 of the total and of each share over the ok events; failures counted apart', () => {
    const lines = summarize([
      ev('category-open', 900, { outcome: 'CATEGORY_TOO_LARGE' }),
      ev('zap', 2_000, { appMs: 50, networkMs: 1_550, settleMs: 400 }),
      ev('category-open', 300, { appMs: 300, networkMs: 0, cached: true }),
      ev('zap', 3_000, { appMs: 90, networkMs: 2_510, settleMs: 400 }),
      ev('category-open', 2_500),
      ev('home-ready', 2_100),
    ]);
    expect(lines.map((line) => line.type)).toEqual(['home-ready', 'category-open', 'zap']);
    expect(lines[1]).toEqual({
      type: 'category-open',
      count: 2,
      failed: 1,
      total: { p50: 300, p90: 2_500 },
      app: { p50: 300, p90: 300 },
      network: { p50: 0, p90: 0 },
    });
    expect(lines[2]).toEqual({
      type: 'zap',
      count: 2,
      failed: 0,
      total: { p50: 2_000, p90: 3_000 },
      app: { p50: 50, p90: 90 },
      network: { p50: 1_550, p90: 2_510 },
    });
    expect(lines[0]).toEqual({
      type: 'home-ready',
      count: 1,
      failed: 0,
      total: { p50: 2_100, p90: 2_100 },
    });
  });

  it('a type with failures only has no percentiles; no events, no lines', () => {
    expect(summarize([ev('play-vod', 15_000, { outcome: 'STREAM_FAILED' })])).toEqual([
      { type: 'play-vod', count: 0, failed: 1 },
    ]);
    expect(summarize([])).toEqual([]);
    expect(PERF_EVENT_TYPES).toContain('first-posters');
  });
});
