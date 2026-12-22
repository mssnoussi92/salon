import { describe, expect, test } from 'vitest';
import {
  Results,
  layerKinds,
  memoryOf,
  memorySample,
  parseSamples,
  percentile,
  presentedFrames,
} from './table.ts';

const line = (fields: object): string => `${JSON.stringify({ t: 1, ...fields })}\n`;
/** `count` frames shown every 20 ms from `from`, as --latency prints them. */
const reading = (from: number, count: number, skip: readonly number[] = []): string[] => [
  '16666667',
  ...Array.from({ length: count }, (_, at) => at)
    .filter((at) => !skip.includes(from + at))
    .map((at) => {
      const time = String(1_000_000_000 + (from + at) * 20_000_000);
      return `${time}\t${time}\t${time}`;
    }),
];

describe('percentile', () => {
  test('nearest rank', () => {
    const hundred = Array.from({ length: 100 }, (_, at) => at + 1);
    expect(percentile(hundred, 0.5)).toBe(50);
    expect(percentile(hundred, 0.9)).toBe(90);
    expect(percentile([7], 0.9)).toBe(7);
    expect(percentile([], 0.5)).toBeNull();
  });
});

describe('frames shown, merged by time', () => {
  test('overlapping readings count each frame once', () => {
    const read = presentedFrames([reading(0, 128), reading(100, 128)], 50);
    expect(read).toEqual({ shown: 228, expected: 228, notRead: 0, readings: 2 });
  });

  test('a frame missing between two shown ones is lost', () => {
    const read = presentedFrames([reading(0, 128, [50, 51]), reading(100, 128)], 50);
    expect(read.expected - read.shown).toBe(2);
  });

  test('a hole between two readings is "not read", never lost', () => {
    const read = presentedFrames([reading(0, 100), reading(200, 100)], 50);
    expect(read.expected - read.shown).toBe(0);
    expect(read.notRead).toBeCloseTo(2.02);
  });

  test('a layer without frames gives nothing', () => {
    const empty = ['16666667', '0\t0\t0', '1\t9223372036854775807\t2'];
    expect(presentedFrames([empty], 50)).toEqual({
      shown: 0,
      expected: 0,
      notRead: 0,
      readings: 0,
    });
  });
});

describe('dumpsys', () => {
  test('memory: the summary, the table, and swap that is not PSS', () => {
    expect(
      memoryOf(['  TOTAL    57211    40000', '   TOTAL:    57211       TOTAL SWAP PSS:       58']),
    ).toBe(57211);
    expect(memoryOf(['   TOTAL PSS:    90123            TOTAL RSS:   150000'])).toBe(90123);
    expect(memoryOf(['   TOTAL:    1000      TOTAL SWAP (KB):    24'])).toBe(1024);
    expect(memoryOf(['No process found for: 1'])).toBeNull();
  });

  test('memory of the app and its renderer, together', () => {
    const [sample] = parseSamples(
      '@ 1-steady-page-1 memory 5\npid 10\n  TOTAL: 100\npid 11\n  TOTAL: 50\n',
    );
    expect(sample === undefined ? null : memorySample(sample)).toBe(150);
  });

  test("the video's layer, not its background", () => {
    const [sample] = parseSamples(
      [
        '@ 1-steady-page-1 composer 5',
        ' Background for SurfaceView - household.salon.measure/x#0',
        '  rel 0 | ? | ? | SOLID_COLOR | 0 |',
        ' SurfaceView - household.salon.measure/x#0',
        '  rel 0 | ? | ? | DEVICE | 0 |',
        ' household.salon.measure/x#0',
        '  rel 0 | ? | ? | CLIENT | 0 |',
      ].join('\n'),
    );
    expect(sample === undefined ? [] : layerKinds(sample)).toEqual(['DEVICE']);
  });
});

describe('the table', () => {
  const moves = (token: string, ms: number): string =>
    Array.from({ length: 100 }, () => line({ token, step: 'focus', what: 'move', ms })).join('');
  const done = (token: string): string =>
    line({ token, step: 'focus', what: 'state', value: 'done' });

  test('a stopped run does not count, the last complete one does', () => {
    const report =
      moves('1-focus-page-list-false-1', 20) +
      done('1-focus-page-list-false-1') +
      moves('1-focus-page-list-false-2', 60) +
      done('1-focus-page-list-false-2') +
      moves('1-focus-page-list-false-3', 900);
    const row = new Results(report, '').rows()[0];
    expect(row?.value).toContain('P50 60 ms');
    expect(row?.ok).toBe(true);
  });

  test('an arrow held with fewer than 100 rows is not OK, however fast', () => {
    const token = '1-focus-page-list-false-1';
    const report = line({ token, step: 'focus', what: 'hold', ms: 10, rows: 12 }) + done(token);
    const row = new Results(report, '').rows().find((entry) => entry.row === '1b');
    expect(row?.ok).toBe(false);
  });

  test('a report cut in the middle of a line is read up to there', () => {
    expect(new Results(`${done('1-zaps-1')}{"t":2,"tok`, '').token('1-zaps')).toBe('1-zaps-1');
  });

  test('without --latency the frames are not judged', () => {
    const token = '1-steady-page-1';
    const report =
      line({ token, step: 'steady', what: 'frames', dropped: 2, shown: 98 }) + done(token);
    const rows = new Results(report, '').rows().filter((entry) => entry.row === '2');
    expect(rows.map((row) => row.ok)).toEqual([null, null, null, null, null]);
    expect(rows[1]?.value).toContain("doesn't give --latency");
  });
});
