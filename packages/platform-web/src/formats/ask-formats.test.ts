// What the browser is asked (US-52b): each API may be missing, throw or never answer, and then its
// answer is absent, never an error. No `<video>` is made and nothing is requested.
import { FORMAT_CHECKS, type FormatCheck } from '@salon/core/capabilities';
import { describe, expect, it, vi } from 'vitest';
import { DECODING_WAIT_MS, askFormats, type FormatScope } from './ask-formats.ts';

const checkOf = (id: FormatCheck['id']): FormatCheck => {
  const found = FORMAT_CHECKS.find((check) => check.id === id);
  if (found === undefined) throw new Error(`no check ${id}`);
  return found;
};

/** A clock whose timers run when the test says so. */
function manualClock() {
  const timers = new Map<() => void, number>();
  return {
    after(ms: number, fn: () => void) {
      timers.set(fn, ms);
      return () => {
        timers.delete(fn);
      };
    },
    waiting: () => [...timers.values()],
    run() {
      for (const fn of [...timers.keys()]) fn();
      timers.clear();
    },
  };
}

function scopeOf(overrides: Partial<FormatScope> = {}): FormatScope {
  return {
    device: { canPlayType: () => '' },
    window: {},
    navigator: {},
    clock: manualClock(),
    ...overrides,
  };
}

const HEVC = checkOf('hevc-4k');
const MKV = checkOf('mkv');

describe('askFormats', () => {
  it('asks the three APIs, the media capabilities with the picture’s size and one codec', async () => {
    const decodingInfo = vi.fn(() =>
      Promise.resolve({ supported: true, smooth: false, powerEfficient: true }),
    );
    const isTypeSupported = vi.fn(() => true);
    const canPlayType = vi.fn(() => 'probably' as const);
    const clock = manualClock();
    const answers = await askFormats(
      [HEVC],
      scopeOf({
        device: { canPlayType },
        window: { MediaSource: Object.assign(() => undefined, { isTypeSupported }) },
        navigator: { mediaCapabilities: { decodingInfo } },
        clock,
      }),
    );
    expect(answers).toEqual([
      {
        element: 'probably',
        mse: true,
        decoding: { supported: true, smooth: false, powerEfficient: true },
      },
    ]);
    expect(canPlayType).toHaveBeenCalledWith('video/mp4; codecs="hvc1.1.6.L153.B0"');
    expect(isTypeSupported).toHaveBeenCalledWith('video/mp4; codecs="hvc1.1.6.L153.B0"');
    expect(decodingInfo).toHaveBeenCalledWith({
      type: 'file',
      video: {
        contentType: 'video/mp4; codecs="hvc1.1.6.L153.B0"',
        width: 3840,
        height: 2160,
        bitrate: 20_000_000,
        framerate: 25,
      },
    });
    // Its limit went with the answer.
    expect(clock.waiting()).toEqual([]);
  });

  it('a file is asked about with its codecs and by its bare type: the strongest answer counts', async () => {
    const answer = async (canPlayType: FormatScope['device']['canPlayType']) =>
      (await askFormats([MKV], scopeOf({ device: { canPlayType } })))[0]?.element;
    expect(await answer((mime) => (mime.includes('codecs') ? 'probably' : 'maybe'))).toBe(
      'probably',
    );
    expect(await answer((mime) => (mime.includes('codecs') ? '' : 'maybe'))).toBe('maybe');
    expect(await answer(() => '')).toBe('');
  });

  it('without the APIs, or with ones that throw or answer nonsense, there is no answer', async () => {
    expect(await askFormats([HEVC], scopeOf())).toEqual([{ element: '' }]);
    const broken = (): never => {
      throw new TypeError('no');
    };
    expect(
      await askFormats(
        [HEVC, MKV],
        scopeOf({
          device: { canPlayType: broken },
          window: { MediaSource: Object.assign(() => undefined, { isTypeSupported: broken }) },
          navigator: { mediaCapabilities: { decodingInfo: broken } },
        }),
      ),
    ).toEqual([{}, {}]);
    for (const decodingInfo of [
      () => Promise.reject(new TypeError('no')),
      () => Promise.resolve(null),
      () => Promise.resolve({ smooth: true }),
      'not a function',
    ]) {
      expect(
        await askFormats([HEVC], scopeOf({ navigator: { mediaCapabilities: { decodingInfo } } })),
      ).toEqual([{ element: '' }]);
    }
  });

  it('a decodingInfo that never answers is given up after its limit', async () => {
    const clock = manualClock();
    const asked = askFormats(
      [HEVC],
      scopeOf({
        navigator: { mediaCapabilities: { decodingInfo: () => new Promise(() => undefined) } },
        clock,
      }),
    );
    expect(clock.waiting()).toEqual([DECODING_WAIT_MS]);
    clock.run();
    expect(await asked).toEqual([{ element: '' }]);
  });

  it('an iPhone’s ManagedMediaSource answers where MediaSource isn’t there', async () => {
    const [answer] = await askFormats(
      [checkOf('live-hlsjs')],
      scopeOf({
        window: {
          ManagedMediaSource: Object.assign(() => undefined, { isTypeSupported: () => true }),
        },
      }),
    );
    expect(answer?.mse).toBe(true);
  });
});
