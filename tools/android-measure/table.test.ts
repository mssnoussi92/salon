import { describe, expect, test } from 'vitest';
import {
  type Row,
  Results,
  layerKinds,
  memoryOf,
  memorySample,
  parseSamples,
  percentile,
  presentedFrames,
  print,
  printFloor,
  printOpen,
  printRebuilt,
} from './table.ts';

let clock = 0;
const line = (fields: object): string => `${JSON.stringify({ t: (clock += 1), ...fields })}\n`;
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

  test('a renderer that gives no answer makes the memory unknown, never small', () => {
    const [sample] = parseSamples('@ 1-steady-page-1 memory 5\npid 10\n  TOTAL: 100\npid 11\n');
    expect(sample === undefined ? 0 : memorySample(sample)).toBeNull();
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
    const row = new Results(report, '').rows(true)[0];
    expect(row?.value).toContain('P50 60 ms');
    expect(row?.ok).toBe(true);
  });

  test('an arrow held with fewer than 100 rows is not OK, however fast', () => {
    const token = '1-focus-page-list-false-1';
    const report = line({ token, step: 'focus', what: 'hold', ms: 10, rows: 12 }) + done(token);
    const row = new Results(report, '').rows(true).find((entry) => entry.row === '1b');
    expect(row?.ok).toBe(false);
  });

  test('a line that was read twice counts once', () => {
    const token = '1-zaps-1';
    const zap = line({ token, step: 'zaps', what: 'zap', ms: 300 });
    const other = line({ token, step: 'zaps', what: 'zap', ms: 300 });
    const row = new Results(zap + other + zap + other + done(token), '')
      .rows(true)
      .find((entry) => entry.what === 'Zaps to the first picture');
    expect(row?.value).toContain('2 of 2');
  });

  test('what the log still held of a former session is left out', () => {
    const report = done('1-zaps-20') + done('1-zaps-7');
    expect(new Results(report, '@ 1-zaps-20 begin 5\n').token('1-zaps')).toBe('1-zaps-20');
  });

  test('a report cut in the middle of a line is read up to there', () => {
    expect(new Results(`${done('1-zaps-1')}{"t":2,"tok`, '').token('1-zaps')).toBe('1-zaps-1');
  });

  test('without --latency the frames are not judged', () => {
    const token = '1-steady-page-1';
    const report =
      line({ token, step: 'steady', what: 'frames', seconds: 2, dropped: 2, shown: 98 }) +
      done(token);
    const rows = new Results(report, '').rows(true).filter((entry) => entry.row === '2');
    expect(rows.map((row) => row.ok)).toEqual([null, null, null, null, null]);
    expect(rows[1]?.value).toContain("doesn't give --latency");
  });

  test('the public table has major versions only, and no codec name', () => {
    const token = 'setup-facts-1';
    const report =
      line({ token, step: 'facts', what: 'android', sdk: 30, release: '11' }) +
      line({ token, step: 'facts', what: 'webview', version: '83.0.4103.106' }) +
      line({
        token,
        step: 'facts',
        what: 'decoder',
        group: 'sound',
        kind: 'AC-3',
        found: [{ name: 'OMX.chip.ac3', hardware: true, channels: 6 }],
      }) +
      done(token);
    const table = (exact: boolean): string => print(new Results(report, '').rows(exact), []);
    expect(table(true)).toContain('83.0.4103.106');
    expect(table(true)).toContain('OMX.chip.ac3');
    expect(table(false)).toContain('WebView: 83,');
    expect(table(false)).not.toMatch(/83\.0|OMX/);
    expect(table(false)).toContain('Can this TV play AC-3 sound by itself: YES');
    expect(table(false)).toContain('Can this TV play DTS sound by itself: NO');
  });

  test('the hot TV: the last five minutes of part 2 against the first', () => {
    const token = '2-long-1';
    const report =
      line({
        token,
        step: 'steady',
        what: 'frames-first',
        seconds: 300,
        dropped: 3,
        shown: 14_997,
      }) +
      line({
        token,
        step: 'steady',
        what: 'frames-last',
        seconds: 300,
        dropped: 60,
        shown: 14_940,
      }) +
      done(token);
    const row = new Results(report, `@ ${token} heat 5\nThermal Status: 2\n`)
      .rows(false)
      .filter((entry) => entry.what.includes('last 5 minutes') || entry.what.includes('heat'));
    expect(row[0]?.value).toBe('0.2 then 4.0 per 1,000 (3 and 60 frames)');
    expect(row[0]?.ok).toBe(false);
    expect(row[1]?.value).toBe('2 at most');
  });

  test('a film that stops under the page only is a no for the page', () => {
    const run = (kind: string, shown: number): string => {
      const token = `1-steady-${kind}-1`;
      const frames = { token, step: 'steady', what: 'frames', seconds: 300, dropped: 0, shown };
      return line(frames) + done(token);
    };
    const lost = (page: number, none: number): Row | undefined =>
      new Results(run('page', page) + run('none', none), '')
        .rows(false)
        .find((entry) => entry.what === 'Lost because of the page');
    expect(lost(9_000, 15_000)?.ok).toBe(false);
    expect(lost(9_000, 15_000)?.value).toContain('ONLY 60 % OF THE FILM');
    expect(lost(9_000, 9_000)?.ok).toBeNull();
    expect(lost(15_000, 15_000)?.ok).toBeNull();
  });

  test('lost frames: seconds that were not read are not called good', () => {
    // 60 seconds of film, a reading every 2 s; `holes` readings are missing, `skip` frames lost.
    // Each reading reaches 2.5 s back: one missing leaves 1.5 s unread, two 3.5 s (over 5 %).
    const steady = (
      kind: string,
      holes: number,
      skip: readonly number[] = [],
    ): [string, string] => {
      const token = `1-steady-${kind}-1`;
      const frames = {
        token,
        step: 'steady',
        what: 'frames',
        seconds: 60,
        dropped: 0,
        shown: 3_000,
      };
      const samples = Array.from({ length: 30 }, (_, at) => at)
        .filter((at) => at < 5 || at >= 5 + holes)
        .map((at) => [`@ ${token} latency 5`, ...reading(at * 100, 128, skip)].join('\n'));
      return [line(frames) + done(token), `@ ${token} begin 1\n${samples.join('\n')}\n`];
    };
    const lost = (holes: number, skip: readonly number[] = []): Row | undefined => {
      const [page, none] = [steady('page', holes, skip), steady('none', 0)];
      return new Results(page[0] + none[0], page[1] + none[1])
        .rows(false)
        .find((entry) => entry.what === 'Lost because of the page');
    };
    expect(lost(0)?.ok).toBe(true);
    expect(lost(1)?.ok).toBe(true);
    expect(lost(2)?.ok).toBeNull();
    expect(lost(4)?.ok).toBeNull();
    expect(lost(4)?.value).toContain("NOT SURE: 7 s weren't read");
    // Too many were lost in what was read: a no stays a no.
    const many = Array.from({ length: 20 }, (_, at) => 1_500 + 3 * at);
    expect(lost(4, many)?.ok).toBe(false);
  });

  test('a picture that stopped drops nothing, and is not a good result', () => {
    const token = '2-long-1';
    const long = (shown: number, error: string): Row | undefined =>
      new Results(
        line({ token, step: 'steady', what: 'frames', seconds: 7_200, dropped: 4, shown }) +
          error +
          done(token),
        '',
      )
        .rows(false)
        .find((entry) => entry.what === 'The long run');
    expect(long(359_996, '')?.ok).toBe(true);
    expect(long(359_996, '')?.value).toContain('100 % of the film played');
    expect(long(352_700, '')?.ok).toBe(false);
    expect(long(352_700, '')?.value).toContain('ONLY 97.9 % OF THE FILM');
    expect(long(180_000, '')?.ok).toBe(false);
    expect(long(180_000, '')?.value).toContain('ONLY 50 % OF THE FILM');
    const error = line({ token, step: 'steady', what: 'player-error', code: 'ERROR_CODE_X' });
    expect(long(359_900, error)?.ok).toBe(false);
    expect(long(359_900, error)?.value).toContain('failed 1 times');
  });

  test("a key that stopped the try-out doesn't cost the person's answers", () => {
    const token = 'feel-feel-5';
    const report =
      line({ token, step: 'feel', what: 'better', value: 'page' }) +
      line({ token, step: 'feel', what: 'hole', value: 'no' }) +
      line({ token, step: 'feel', what: 'state', value: 'stopped' });
    const rows = new Results(report, '').rows(false).filter((entry) => entry.row === 'You');
    expect(rows.map((row) => row.value)).toEqual(['the page', 'no']);
  });

  test('the table says what its figures leave out', () => {
    const table = print([], []);
    for (const word of ['H.264', "network's", 'AC-3', 'Video alone']) expect(table).toContain(word);
  });
});

describe('part 3', () => {
  const step = (name: string, look: string, lines: readonly object[]): string =>
    [{ what: 'page', look }, ...lines, { what: 'state', value: 'done' }]
      .map((fields) => line({ token: `3-${name}-1`, step: 'x', ...fields }))
      .join('');
  const moves = (screen: string, video: boolean, ms: number): object[] =>
    Array.from({ length: 100 }, () => ({
      what: 'move',
      screen,
      video,
      told: 10,
      ready: ms - 20,
      ms,
    }));
  const find = (rows: readonly Row[], what: string): Row | undefined =>
    rows.find((row) => row.what === what);

  test('nothing of it: no table', () => {
    expect(new Results('', '').floor()).toEqual([]);
  });

  test('each look on each list, idle and over the video, by the limits of part 1', () => {
    const report =
      step('idle-bare', 'bare', [
        ...moves('list', false, 60),
        ...moves('wall', false, 160),
        { what: 'hold', screen: 'list', video: false, ms: 40, rows: 100, soon: 100 },
        { what: 'hold', screen: 'wall', video: false, ms: 900, rows: 100, soon: 80 },
        {
          what: 'costs',
          screen: 'list',
          video: false,
          value: { keys: 20, waited: 1, handled: 3, shown: 56, frames: 2, script: 4, painted: 30 },
        },
      ]) +
      step('film-bare', 'bare', [
        ...moves('list', true, 90),
        { what: 'frames', shown: 100, dropped: 4 },
        { what: 'frames-walk', shown: 50, dropped: 3 },
      ]);
    const samples = '@ 3-film-bare-1 memory 5\npid 10\n  TOTAL: 204800\n';
    const rows = new Results(report, samples).floor();
    expect(find(rows, 'Focus: bare page, 2,000 channels')?.ok).toBe(true);
    expect(find(rows, 'Focus: bare page, 5,000 films')?.ok).toBe(false);
    expect(find(rows, 'Focus: bare page, 2,000 channels, over the video')?.value).toBe(
      'P50 90 ms, P90 90 ms, 100 moves',
    );
    expect(find(rows, 'Focus: bare page, 5,000 films, over the video')?.value).toBe('not measured');
    expect(find(rows, 'Arrow held: bare page, 2,000 channels')?.ok).toBe(true);
    const slow = find(rows, 'Arrow held: bare page, 5,000 films');
    expect(slow?.ok).toBe(false);
    expect(slow?.value).toContain('100 ms after it: 80');
    expect(rows.find((row) => row.what.startsWith('Its time'))?.value).toContain(
      'focus changed 10 ms, ready to be drawn 40, on the screen 60',
    );
    expect(find(rows, 'Memory: bare page over the video, 5 minutes')?.value).toBe(
      '200 MB at most (1 readings)',
    );
    expect(find(rows, 'Frames dropped by the decoder under the bare page')?.value).toBe(
      '4 dropped of 104; of them, while the arrow came every 400 ms: 3 dropped of 53',
    );
    expect(printFloor(rows)).toContain('NO  1b  Arrow held: bare page, 5,000 films');
  });

  test('an app that opened another page than the one asked for: not measured', () => {
    const report =
      step('idle-light', 'page', moves('list', false, 60)) +
      step('idle-bare', 'bare', moves('list', false, 60));
    const rows = new Results(report, '').floor();
    expect(find(rows, "Focus: Salon's page, lighter look, 2,000 channels")?.value).toBe(
      'not measured',
    );
  });

  test('part 1: a page that was still moving is said to', () => {
    const report =
      line({
        token: '1-focus-page-wall-false-1',
        step: 'focus',
        what: 'hold',
        ms: 0,
        rows: 100,
      }) +
      line({ token: '1-focus-page-wall-false-1', step: 'focus', what: 'message', us: 19_000_000 }) +
      line({ token: '1-focus-page-wall-false-1', step: 'focus', what: 'state', value: 'done' });
    const row = find(new Results(report, '').rows(false), 'Arrow held: page, 5,000 films');
    expect(row?.ok).toBe(false);
    expect(row?.value).toContain('STILL MOVING 38.0 S');
  });
});

describe('parts 4 and 5', () => {
  const run = (token: string, look: string, lines: readonly object[]): string =>
    [{ what: 'page', look }, ...lines, { what: 'state', value: 'done' }]
      .map((fields) => line({ token, step: 'x', ...fields }))
      .join('');
  const film = (seconds: number, dropped: number, shown = 50 * seconds - dropped): object => ({
    what: 'frames',
    seconds,
    dropped,
    shown,
  });
  const find = (rows: readonly Row[], what: string): Row | undefined =>
    rows.find((row) => row.what === what);
  const memory = (token: string, mbs: readonly number[]): string =>
    mbs.map((mb) => `@ ${token} memory 5\npid 10\n  TOTAL: ${String(1024 * mb)}\n`).join('');

  test('nothing of them: no table', () => {
    expect(new Results('', '').rebuilt()).toEqual([]);
  });

  test('the rebuilt page by the limits, beside the flat one, the bare one and the one of before', () => {
    const moves = (screen: string, ms: number): object[] =>
      Array.from({ length: 100 }, () => ({ what: 'move', screen, told: 9, ready: ms - 9, ms }));
    const report =
      run('4-film-next-1', 'next', [
        ...moves('list', 80),
        ...moves('wall', 120),
        { what: 'hold', screen: 'list', ms: 60, rows: 380, soon: 380, pictures: 40, gap: 130 },
        film(300, 20),
      ]) +
      run('4-rail-next-1', 'next', moves('rail', 90)) +
      run('4-film-flat-1', 'flat', moves('list', 70)) +
      run('4-film-bare-1', 'bare', moves('wall', 50)) +
      run('4-film-page-1', 'page', moves('wall', 350)) +
      run('4-film-none-1', 'page', [film(300, 10)]);
    const rows = new Results(report, memory('4-film-next-1', [200, 340])).rebuilt();
    expect(find(rows, 'Focus: rebuilt page, 2,000 channels, over the video')?.ok).toBe(true);
    expect(find(rows, 'Focus: rebuilt page, 5,000 films, over the video')?.ok).toBe(false);
    const held = find(rows, 'Arrow held: rebuilt page, 2,000 channels, over the video');
    expect(held?.ok).toBe(true);
    expect(held?.value).toContain('8.1 pictures a second, 130 ms at most between two');
    expect(find(rows, 'Focus: rebuilt page, 1,800 categories, over the video')?.ok).toBe(true);
    for (const label of ['rebuilt page, flat, 2,000 channels', 'bare page, 5,000 films']) {
      expect(find(rows, `Focus: ${label}, over the video`)?.value).toContain('100 moves');
    }
    expect(find(rows, 'Focus: page of before, 5,000 films, over the video')?.ok).toBe(false);
    // What isn't in the plan isn't "not measured".
    expect(find(rows, 'Focus: bare page, 2,000 channels')).toBeUndefined();
    const lost = find(rows, 'Frames dropped by the decoder under the rebuilt page, 5 minutes');
    expect(lost?.value).toContain('20, 1.3 per 1,000');
    expect(lost?.value).toContain('the film alone: 10, 0.7 per 1,000');
    expect(lost?.ok).toBe(true);
    const kept = find(rows, 'Memory: rebuilt page over the video, 5 minutes');
    expect(kept?.value).toContain('340 MB at most');
    // Five minutes decide nothing: the 2 hours do.
    expect(kept?.ok).toBeNull();
    expect(printRebuilt(rows)).toContain('NO  1   Focus: page of before');
  });

  test('two hours: the highest reading decides, and both halves are told', () => {
    const long = (mbs: readonly number[], dropped: number): Row[] => {
      const report =
        run('4-film-none-1', 'page', [film(300, 0)]) +
        run('5-long-1', 'next', [film(7_200, dropped)]);
      return new Results(report, memory('5-long-1', mbs)).rebuilt();
    };
    const good = long([290, 300, 310, 349], 300);
    const kept = find(good, 'Memory: rebuilt page over the video, 2 hours');
    expect(kept?.value).toContain('the first half 300 MB, the second 349 MB');
    expect(kept?.ok).toBe(true);
    expect(find(good, 'The long run')?.ok).toBe(true);
    const what = 'Frames dropped by the decoder under the rebuilt page, 2 hours';
    expect(find(good, what)?.ok).toBe(true);
    const bad = long([290, 351, 300, 300], 400);
    expect(find(bad, 'Memory: rebuilt page over the video, 2 hours')?.ok).toBe(false);
    expect(find(bad, what)?.ok).toBe(false);
  });

  test('a film that stops under the page drops nothing, and is a no', () => {
    const report =
      run('4-film-none-1', 'page', [film(300, 0)]) +
      run('4-film-next-1', 'next', [film(300, 0, 7_000)]);
    const row = find(
      new Results(report, '').rebuilt(),
      'Frames dropped by the decoder under the rebuilt page, 5 minutes',
    );
    expect(row?.ok).toBe(false);
    expect(row?.value).toContain('OF THE FILM WAS PLAYED');
  });

  test('an app that shows another page than the rebuilt one: not measured', () => {
    const report = run('4-idle-next-1', 'page', [{ what: 'move', screen: 'list', ms: 60 }]);
    expect(new Results(report, '').rebuilt()).toEqual([]);
  });
});

describe('part 6', () => {
  const over = (name: string, dropped: number, more: readonly object[] = []): string => {
    const token = `6-over-${name}-1`;
    const at = { token, step: 'steady' };
    return [
      line({ ...at, what: 'page', look: name === 'none' ? 'page' : 'next' }),
      ...more.map((one) => line({ ...at, ...one })),
      line({ ...at, what: 'frames', seconds: 300, dropped, shown: 15_000 - dropped }),
      line({ ...at, what: 'state', value: 'done' }),
    ].join('');
  };
  const rowOf = (rows: readonly Row[], what: string): Row | undefined =>
    rows.find((row) => row.what.includes(what));

  test('nothing of it: no table', () => {
    expect(new Results('', '').open()).toEqual([]);
  });

  test('the frames against the film alone, and who stood still at the same moment', () => {
    const late = (where: string, ms: number, at: number) => ({ what: 'late', where, ms, at });
    const rows = new Results(
      over('none', 0) +
        over('quiet', 3, [
          late('page', 2_100, 10_000),
          late('worker', 2_000, 10_020),
          late('task', 250, 20_000),
          { what: 'trim', level: 10, at: 9_000 },
        ]) +
        over('read', 45),
      '',
    ).open();
    expect(rowOf(rows, 'film alone, nothing')?.ok).toBeNull();
    expect(rowOf(rows, 'over it, nothing read')?.ok).toBe(true);
    expect(rowOf(rows, 'with every reading')?.ok).toBe(false);
    const still = rows.filter((row) => row.what.startsWith('Stood still'));
    expect(still.map((row) => row.value)).toEqual([
      'none',
      '2: page 2100 + worker 2000; task 250; memory asked back: 10',
      'none',
    ]);
    expect(printOpen(rows)).toContain('One run of each');
  });

  test('how the web view hands a held key over', () => {
    const at = { token: '6-rail-fast-1', step: 'focus' };
    const report =
      line({ ...at, what: 'flags', value: { down: 400, repeat: 0, up: 103 } }) +
      line({ ...at, what: 'state', value: 'done' });
    expect(rowOf(new Results(report, '').open(), 'web view')?.value).toBe(
      '400 presses, 0 flagged as repeats, 103 key-ups',
    );
  });
});
