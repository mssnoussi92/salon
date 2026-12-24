// The html5 engine contract (PLY-01c; 03 §8.3; core/app/playback/DESIGN.md §5.3; ADR-0005 §7) in a
// real Chromium against QA-02's mock provider: a 302 to a fresh token, 206 ranges, one connection
// per account with counters, error injection, the synthetic media's two audio renditions. The
// project's Chromium refuses autoplay with sound (`--autoplay-policy=document-user-activation-
// required`) and exposes `audioTracks` (`--enable-blink-features=AudioVideoTracks`); see
// vitest.config.ts. Films are `vod.mp4` (10 s, H.264/AAC, audio `fre` and `ara`), or
// `vod-long.mp4` (60 s) where the mock's `longFilm` asks for it (BUG-SEEK-1). The outside
// subtitles' `<track>` (PLY-07a) is checked here too. `vod-hevc.mp4` has a picture that this Chromium
// can't draw (CORE-20).
import type { OutsideTextEngine, OutsideTextTrack, SeekInPlace } from '@salon/core/app';
import type { EngineEvents, PlaybackSource, PlayerEngine } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { manualClock } from '../db/test-support.ts';
import { TEARDOWN_WAIT_MS } from './engine-parts.ts';
import { createHtml5EngineFactory } from './html5-engine.ts';
import {
  MockClient,
  assertAutoplayRefused,
  connectionsClosed,
  outcome,
  quietFor,
  realClock,
  testVideo,
  type TestVideo,
} from './test-support.ts';
import { createVideoHost } from './video-host.ts';

const mock = MockClient.of('html5');
const factory = createHtml5EngineFactory({ clock: realClock() });
const WAIT = { timeout: 4_000, interval: 20 };

let t: TestVideo;
let engine: PlayerEngine;
let ids = 92_100;

/** A film with a new id each time, so requests in the mock's log tell loads apart. */
function film(ext = 'mp4'): PlaybackSource {
  ids += 1;
  return { url: mock.streamUrl('movie', String(ids), ext), mode: 'vod', container: ext };
}

const live = (): AbortSignal => new AbortController().signal;

/** Every event the engine emits, as `name` or `name:payload`. */
function record(on: PlayerEngine): string[] {
  const seen: string[] = [];
  const names: (keyof EngineEvents)[] = [
    'pause',
    'playing',
    'stall',
    'error',
    'ended',
    'tracks',
    'timeupdate',
  ];
  for (const name of names) {
    on.on(name, (payload) => {
      seen.push(name === 'error' ? `error:${JSON.stringify(payload)}` : name);
    });
  }
  return seen;
}

/** The file a source's `/play/` answers are logged under (`92101.mp4`). */
const fileOf = (source: PlaybackSource): string =>
  source.url.slice(source.url.lastIndexOf('/') + 1);

/**
 * The mock holds this source's own `/play/` answer open: its 302 was followed and the answer's
 * headers are sent. Another stream's connection doesn't count: a released one's close can reach the
 * mock a moment after the release.
 */
async function ownConnectionOpen(source: PlaybackSource): Promise<void> {
  const file = fileOf(source);
  await vi.waitFor(async () => {
    const { streams } = await mock.state();
    expect(streams.find((s) => `${s.id}.${s.ext}` === file)?.open).toBe(1);
  }, WAIT);
}

/**
 * A film whose media answers send their headers, then wait 10 s for the body: a connection held
 * open while the test runs. The 302 answers at once.
 */
async function slowFilm(): Promise<PlaybackSource> {
  const source = film();
  const options = { route: 'stream', params: { file: fileOf(source) }, bodyLatencyMs: 10_000 };
  await mock.use({ scenario: 'ok', options });
  return source;
}

/**
 * A source whose first `/play/` answer is cut halfway, as the `reset` scenario does, but holds its
 * half on the open connection for `holdMs` before the cut (`mock.reset()` cuts it at once). The
 * film's metadata (`moov`) is at its front, so the half reaches the first frame. On a cut sent right
 * behind the half, a busy Chromium sometimes fails the source at once, before the metadata, with no
 * range request for the rest (the PLY-01c flake, CI run 48197884463; likely before it took a byte).
 */
async function cutAfterHalf(source: PlaybackSource, holdMs: number): Promise<void> {
  const params = { file: fileOf(source) };
  const options = { route: 'stream', params, times: 1, bodyLatencyMs: holdMs };
  await mock.use({ scenario: 'reset', options });
}

const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

beforeEach(async () => {
  await mock.reset();
  t = testVideo();
  engine = await factory.create(t.host);
});

afterEach(async () => {
  await engine.release();
  t.remove();
  await connectionsClosed(mock, WAIT);
});

describe('the factory and the host', () => {
  it('is html5, embedded, always available', () => {
    expect(factory.id).toBe('html5');
    expect(factory.presentation).toBe('embedded');
    expect(factory.isAvailable({} as never)).toBe(true);
  });

  it('create() touches no source: nothing attached, no request', async () => {
    expect(t.video.hasAttribute('src')).toBe(false);
    expect(t.video.networkState).toBe(HTMLMediaElement.NETWORK_EMPTY);
    expect(engine.paused()).toBe(true);
    expect(engine.position()).toBe(0);
    expect(engine.duration()).toBeUndefined();
    expect(engine.tracks()).toEqual({ audio: [], text: [] });
    expect((await mock.state()).requests).toEqual([]);
  });

  it('one host per element, and create() refuses a host it did not make', async () => {
    expect(createVideoHost(t.video)).toBe(t.host);
    await expect(factory.create({} as never)).rejects.toThrow(TypeError);
  });
});

describe('autoplay refused: blocked, then muted on the attached source (DESIGN.md §6.3)', () => {
  beforeEach(assertAutoplayRefused);

  it('load() with sound rejects with blocked; the source stays attached and keeps its connection', async () => {
    const failed = await outcome(engine.load(film(), { signal: live() }));
    expect(failed).toEqual({ kind: 'blocked' });
    expect(t.video.hasAttribute('src')).toBe(true);
    expect(t.video.error).toBeNull();
    expect(engine.paused()).toBe(true);
    await vi.waitFor(() => {
      expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_METADATA);
    }, WAIT);
    expect((await mock.counters()).streamStarts).toBe(1);
  });

  it('setMuted(true) and play() start that same stream: no second 302, the same token', async () => {
    expect(await outcome(engine.load(film(), { startAtSec: 4, signal: live() }))).toEqual({
      kind: 'blocked',
    });
    engine.setMuted(true);
    await engine.play();
    expect(engine.paused()).toBe(false);
    expect(t.video.muted).toBe(true);
    // The resume point survives the refusal.
    expect(engine.position()).toBeGreaterThanOrEqual(3.9);
    const { counters, streams } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0 });
    expect(streams).toHaveLength(1);
  });

  it('a muted load is not blocked', async () => {
    expect(await outcome(engine.load(film(), { muted: true, signal: live() }))).toBe('resolved');
    expect(t.video.muted).toBe(true);
    engine.setMuted(false);
    expect(t.video.muted).toBe(false);
  });
});

describe('a picture this browser can’t draw (CORE-20): it plays the sound of an HEVC film, with no error', () => {
  /** An HEVC film; the engine is told whether the element says a picture's size. */
  async function hevcOn(pictureSize: boolean): Promise<PlaybackSource> {
    engine = await createHtml5EngineFactory({ clock: realClock(), pictureSize }).create(t.host);
    const source = film();
    await mock.configure({ hevcStreams: [fileOf(source).replace('.mp4', '')] });
    return source;
  }

  it('what the browser says: it plays, and the picture has no size', async () => {
    await engine.load(await hevcOn(false), { muted: true, signal: live() });
    expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_CURRENT_DATA);
    expect([t.video.paused, t.video.error, t.video.videoWidth]).toEqual([false, null, 0]);
  });

  it('load() rejects with decode at the first frame, and nothing plays after the release', async () => {
    const source = await hevcOn(true);
    expect(await outcome(engine.load(source, { muted: true, signal: live() }))).toEqual({
      kind: 'decode',
      soundAlone: true,
    });
    await engine.release();
    expect(t.video.hasAttribute('src')).toBe(false);
    expect((await mock.counters()).streamStarts).toBe(1);
  });

  it('so does the muted start of a load that was blocked', async () => {
    const source = await hevcOn(true);
    expect(await outcome(engine.load(source, { signal: live() }))).toEqual({ kind: 'blocked' });
    engine.setMuted(true);
    expect(await outcome(engine.play())).toEqual({ kind: 'decode', soundAlone: true });
  });

  it.each(['mp4', 'mkv'])('an H.264 .%s has its size by then: it plays', async (ext) => {
    engine = await createHtml5EngineFactory({ clock: realClock(), pictureSize: true }).create(
      t.host,
    );
    expect(await outcome(engine.load(film(ext), { muted: true, signal: live() }))).toBe('resolved');
    expect(t.video.videoWidth).toBe(320);
  });
});

describe('load(): the film through the 302, to the first frame', () => {
  it('follows the 302 to a fresh token, reads it with 206 ranges, and resolves on the first frame', async () => {
    const seen = record(engine);
    await engine.load(film(), { muted: true, signal: live() });
    expect(t.video.paused).toBe(false);
    expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_CURRENT_DATA);
    expect(engine.paused()).toBe(false);
    expect(engine.duration()).toBeCloseTo(10, 0);
    expect(seen).toContain('playing');
    const { counters, requests, streams } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0, badTokens: 0 });
    expect(counters.rangeRequests).toBeGreaterThanOrEqual(1);
    expect(requests[0]).toMatchObject({
      call: 'stream',
      params: { kind: 'movie', ext: 'mp4' },
      status: 302,
    });
    const token = streams[0]?.token ?? '';
    expect(token).toMatch(/^tok/);
    for (const request of requests.slice(1)) {
      expect(request).toMatchObject({ params: { token }, status: 206 });
    }
    await vi.waitFor(() => {
      expect(engine.position()).toBeGreaterThan(0);
    }, WAIT);
  });

  it('each load is a new request to the original URL: a fresh token every time', async () => {
    const source = film();
    await engine.load(source, { muted: true, signal: live() });
    await engine.release();
    await engine.load(source, { muted: true, signal: live() });
    const { counters, streams } = await mock.state();
    expect(counters.streamStarts).toBe(2);
    expect(new Set(streams.map((s) => s.token)).size).toBe(2);
  });

  it('starts at startAtSec: the first frame is at the resume point', async () => {
    await engine.load(film(), { startAtSec: 6, muted: true, signal: live() });
    expect(engine.position()).toBeGreaterThanOrEqual(5.9);
    expect(engine.position()).toBeLessThan(7.5);
  });

  it('a load with the signal already aborted rejects at once and requests nothing', async () => {
    const ac = new AbortController();
    ac.abort();
    expect(await outcome(engine.load(film(), { muted: true, signal: ac.signal }))).toEqual({
      kind: 'aborted',
    });
    expect(t.video.hasAttribute('src')).toBe(false);
    expect((await mock.state()).requests).toEqual([]);
  });

  it('aborting the signal mid-load rejects with aborted and lets the stream go', async () => {
    const source = await slowFilm();
    const ac = new AbortController();
    const loading = engine.load(source, { muted: true, signal: ac.signal });
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    ac.abort();
    expect(await outcome(loading)).toEqual({ kind: 'aborted' });
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed(mock, WAIT);
  });

  it('a second load() without a release replaces the first: they never overlap', async () => {
    const first = outcome(engine.load(await slowFilm(), { muted: true, signal: live() }));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await engine.load(film(), { muted: true, signal: live() });
    expect(await first).toEqual({ kind: 'aborted' });
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });
});

describe('release(): no request can follow (US-47 AC4)', () => {
  it('stops a stream mid-download: the connection closes and nothing is asked again', async () => {
    const loading = outcome(engine.load(await slowFilm(), { muted: true, signal: live() }));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await engine.release();
    expect(await loading).toEqual({ kind: 'aborted' });
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed(mock, WAIT);
    await vi.waitFor(() => {
      expect(t.video.networkState).toBe(HTMLMediaElement.NETWORK_EMPTY);
    }, WAIT);
    const asked = (await mock.state()).requests.length;
    await quietFor(500);
    expect((await mock.state()).requests).toHaveLength(asked);
  });

  it('after a playing film: no event, no request, the engine reads as empty', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    const seen = record(engine);
    await engine.release();
    const asked = (await mock.state()).requests.length;
    await quietFor(400);
    expect(seen).toEqual([]);
    expect((await mock.state()).requests).toHaveLength(asked);
    expect(engine.paused()).toBe(true);
    expect(engine.position()).toBe(0);
    expect(engine.duration()).toBeUndefined();
    expect(engine.tracks()).toEqual({ audio: [], text: [] });
  });

  it('never rejects and is idempotent, with or without a source', async () => {
    expect(await outcome(engine.release())).toBe('resolved');
    await engine.load(film(), { muted: true, signal: live() });
    expect(await outcome(Promise.all([engine.release(), engine.release()]))).toBe('resolved');
    expect(await outcome(engine.release())).toBe('resolved');
  });

  it('a teardown the element never confirms still ends, at TEARDOWN_WAIT_MS', async () => {
    const clock = manualClock();
    const stubborn = await createHtml5EngineFactory({ clock }).create(t.host);
    const loading = outcome(stubborn.load(film(), { muted: true, signal: live() }));
    // An element that never runs its load algorithm never fires `emptied`.
    t.video.load = () => undefined;
    let released = false;
    void stubborn.release().then(() => {
      released = true;
    });
    expect(await loading).toEqual({ kind: 'aborted' });
    await quietFor(100);
    expect(released).toBe(false);
    clock.advance(TEARDOWN_WAIT_MS);
    await vi.waitFor(() => {
      expect(released).toBe(true);
    }, WAIT);
    Reflect.deleteProperty(t.video, 'load');
  });

  it('with nothing held it leaves the element alone: another engine’s source plays on', async () => {
    const other = await factory.create(t.host);
    await other.load(film(), { muted: true, signal: live() });
    await engine.release();
    expect(t.video.hasAttribute('src')).toBe(true);
    expect(other.paused()).toBe(false);
    engine.pause();
    engine.seek(5);
    engine.setMuted(false);
    expect(t.video.paused).toBe(false);
    expect(t.video.muted).toBe(true);
    expect(await outcome(engine.play())).toEqual({ kind: 'aborted' });
    await other.release();
  });
});

describe('one connection: release before the next start (US-20 AC4, ADR-0005 §1)', () => {
  it('zapping through five streams held open: never two at once, none refused', async () => {
    // Each release waits for that stream's own answer. A wait for "one connection open" could be met
    // by the last stream's, not yet closed: the release then came before this answer's body, and
    // Chromium kept the connection open after it (CI job 147984810536; PLY-01c brief §11).
    for (let i = 0; i < 5; i += 1) {
      const source = await slowFilm();
      const loading = outcome(engine.load(source, { muted: true, signal: live() }));
      await ownConnectionOpen(source);
      await engine.release();
      expect(await loading).toEqual({ kind: 'aborted' });
    }
    await connectionsClosed(mock, WAIT);
    expect(await mock.counters()).toMatchObject({
      streamStarts: 5,
      streamRefusals: 0,
      maxActiveStreams: 1,
      maxOpenConnections: 1,
    });
  });

  it('films played to the first frame, one after the other: one stream at a time', async () => {
    for (let i = 0; i < 3; i += 1) {
      await engine.load(film(), { muted: true, signal: live() });
      await engine.release();
    }
    expect(await mock.counters()).toMatchObject({
      streamStarts: 3,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('a second stream the provider refuses (its slot still held) fails the load, no retry', async () => {
    // Panel-B kept the slot after the stream ended (docs/09 §2.3): 403 for the next stream.
    await mock.configure({ holdMs: 3_000 });
    await engine.load(film(), { muted: true, signal: live() });
    await engine.release();
    const failed = await outcome(engine.load(film(), { muted: true, signal: live() }));
    // The element can't see the 403: MEDIA_ERR_SRC_NOT_SUPPORTED for a playable type is `network`.
    expect(failed).toEqual({ kind: 'network', mediaErrorCode: 4 });
    expect(await mock.counters()).toMatchObject({ streamStarts: 1, streamRefusals: 1 });
    await engine.release();
    const asked = (await mock.state()).requests.length;
    await quietFor(300);
    expect((await mock.state()).requests).toHaveLength(asked);
  });

  it('a refused stream that hangs is cut by the abort, and asks nothing more', async () => {
    await mock.configure({ holdMs: 5_000, secondStream: 'hang' });
    await engine.load(film(), { muted: true, signal: live() });
    await engine.release();
    const ac = new AbortController();
    const loading = engine.load(film(), { muted: true, signal: ac.signal });
    await vi.waitFor(async () => {
      expect((await mock.counters()).streamRefusals).toBe(1);
    }, WAIT);
    ac.abort();
    expect(await outcome(loading)).toEqual({ kind: 'aborted' });
    const { requests } = await mock.state();
    expect(last(requests)).toMatchObject({ params: { ext: 'mp4' } });
    expect(last(requests)?.status).toBeUndefined();
    await quietFor(300);
    expect((await mock.state()).requests).toHaveLength(requests.length);
  });
});

describe('errors map to EngineError kinds (03 §6.3)', () => {
  it.each([
    ['404 (title removed)', 404],
    ['403 (expired or refused)', 403],
    ['503 (provider down)', 503],
  ])('%s at the 302: network with code 4, the element shows no HTTP status', async (_n, status) => {
    await mock.use({ reply: { status }, options: { route: 'stream', times: 1 } });
    expect(await outcome(engine.load(film(), { muted: true, signal: live() }))).toEqual({
      kind: 'network',
      mediaErrorCode: 4,
    });
  });

  it('a wrong account (401 at the 302) is network with code 4 too', async () => {
    const source = { ...film(), url: mock.streamUrl('movie', '92001', 'mp4').replace('USER', 'X') };
    expect(await outcome(engine.load(source, { muted: true, signal: live() }))).toEqual({
      kind: 'network',
      mediaErrorCode: 4,
    });
  });

  it('a container this Chromium does not play (a raw .ts film) is format', async () => {
    expect(t.video.canPlayType('video/mp2t')).toBe('');
    expect(await outcome(engine.load(film('ts'), { muted: true, signal: live() }))).toEqual({
      kind: 'format',
      mediaErrorCode: 4,
    });
  });

  it('a body that is not media, for a type the element plays, is network: html5 can’t tell', async () => {
    await mock.use({
      reply: { status: 200, body: 'not media', contentType: 'video/mp4' },
      options: { route: 'stream', times: 1 },
    });
    expect(await outcome(engine.load(film(), { muted: true, signal: live() }))).toEqual({
      kind: 'network',
      mediaErrorCode: 4,
    });
  });

  it('a cut answer is resumed with a range request on the same token: no new 302', async () => {
    const source = film();
    // The half is held a second before the cut: Chromium has taken it by then.
    await cutAfterHalf(source, 1_000);
    await engine.load(source, { muted: true, signal: live() });
    await vi.waitFor(async () => {
      expect((await mock.state()).streams[0]?.requests).toBeGreaterThanOrEqual(2);
    }, WAIT);
    const { counters } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, badTokens: 0 });
    expect(counters.rangeRequests).toBeGreaterThanOrEqual(2);
  });

  it('a network failure after the metadata is network with code 2 (MEDIA_ERR_NETWORK)', async () => {
    const source = film();
    await cutAfterHalf(source, 10_000);
    const seen = record(engine);
    // The first frame, on the half the provider holds: the metadata came before any failure.
    await engine.load(source, { muted: true, signal: live() });
    expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_METADATA);
    // Then the provider drops the connection and forgets the token, as a restarted panel would:
    // the range request for the rest is refused (403) and playback fails with an `error` event.
    await mock.reset();
    await vi.waitFor(() => {
      expect(seen.filter((s) => s.startsWith('error:'))).toEqual([
        `error:${JSON.stringify({ kind: 'network', mediaErrorCode: 2 })}`,
      ]);
    }, WAIT);
    expect((await mock.counters()).badTokens).toBeGreaterThanOrEqual(1);
  });

  it('a network failure before the metadata is network with code 4, never format', async () => {
    // Before the metadata Chromium reports any failure as MEDIA_ERR_SRC_NOT_SUPPORTED (HTML's
    // "dedicated media source failure steps"), as in the PLY-01c flake (a cut that failed the
    // source at once). Here every answer at `/play/` drops the connection before its headers. The
    // element plays MP4, so the engine says network: the controller shows STREAM_FAILED, not a
    // format failure.
    const source = film();
    const options = { route: 'stream', params: { file: fileOf(source) } };
    await mock.use({ scenario: 'unreachable', options });
    expect(await outcome(engine.load(source, { muted: true, signal: live() }))).toEqual({
      kind: 'network',
      mediaErrorCode: 4,
    });
    expect(t.video.readyState).toBe(HTMLMediaElement.HAVE_NOTHING);
  });
});

describe('play, pause, seek, position, events', () => {
  it('pause() and play() follow the element; paused() and the events mirror it', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    const seen = record(engine);
    engine.pause();
    await vi.waitFor(() => {
      expect(seen).toContain('pause');
    }, WAIT);
    expect(engine.paused()).toBe(true);
    await engine.play();
    expect(engine.paused()).toBe(false);
    await vi.waitFor(() => {
      expect(seen).toContain('playing');
    }, WAIT);
  });

  it('seek() moves the position; timeupdate carries it; the end fires ended', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    const times: number[] = [];
    engine.on('timeupdate', (at) => times.push(at));
    const seen = record(engine);
    engine.seek(9.4);
    await vi.waitFor(() => {
      expect(seen).toContain('ended');
    }, WAIT);
    expect(times.some((at) => at >= 9.4)).toBe(true);
    expect(engine.position()).toBeCloseTo(10, 0);
    engine.seek(-3);
    expect(engine.position()).toBe(0);
  });

  it('on() returns an unsubscribe', async () => {
    const heard: string[] = [];
    const off = engine.on('playing', () => heard.push('playing'));
    off();
    await engine.load(film(), { muted: true, signal: live() });
    expect(heard).toEqual([]);
  });
});

/**
 * The 60-s film from a provider that sends 12 kB/s (about twice the film's rate): a few seconds of
 * it are held after the first frame, and the end of it is far away.
 */
const SLOW_LONG_FILM = { longFilm: true, mediaBytesPerSec: 12_000 } as const;

describe('a far seek (BUG-SEEK-1; DESIGN.md §7.3): canSeekInPlace, and what Chromium does without it', () => {
  const inPlace = (sec: number): boolean =>
    (engine as PlayerEngine & SeekInPlace).canSeekInPlace(sec);

  it('canSeekInPlace: true inside video.buffered only; false with nothing attached', async () => {
    expect(inPlace(0)).toBe(false);
    await mock.configure(SLOW_LONG_FILM);
    await engine.load(film(), { muted: true, signal: live() });
    await vi.waitFor(() => {
      expect(t.video.buffered.length).toBeGreaterThan(0);
    }, WAIT);
    const held = t.video.buffered;
    expect(inPlace(held.start(0))).toBe(true);
    expect(inPlace(held.end(0))).toBe(true);
    expect(inPlace(engine.position())).toBe(true);
    expect(held.end(held.length - 1)).toBeLessThan(45);
    expect(inPlace(45)).toBe(false);
    expect(inPlace(Number.NaN)).toBe(false);
    await engine.release();
    expect(inPlace(0)).toBe(false);
  }, 15_000);

  it('a seek outside it asks the token for a new range: a short-lived token refuses it, an error after the first frame', async () => {
    await mock.configure({ ...SLOW_LONG_FILM, tokenLifeMs: 1_500 });
    const seen = record(engine);
    await engine.load(film(), { muted: true, signal: live() });
    await quietFor(2_000);
    expect(inPlace(45)).toBe(false);
    engine.seek(45);
    await vi.waitFor(
      () => {
        expect(seen.some((name) => name.startsWith('error:'))).toBe(true);
      },
      { timeout: 10_000, interval: 20 },
    );
    const { counters, requests } = await mock.state();
    // The seek's range went to the token, not the original URL: no fresh 302.
    expect(requests.filter((r) => r.params['kind'] !== undefined)).toHaveLength(1);
    expect(counters.badTokens).toBeGreaterThanOrEqual(1);
  }, 20_000);

  it('a seek inside it asks nothing more', async () => {
    await mock.configure({ ...SLOW_LONG_FILM, tokenLifeMs: 1_500 });
    const seen = record(engine);
    await engine.load(film(), { muted: true, signal: live() });
    await quietFor(2_000);
    const asked = (await mock.state()).requests.length;
    expect(inPlace(0.5)).toBe(true);
    engine.seek(0.5);
    await quietFor(1_000);
    expect(seen.filter((name) => name.startsWith('error:'))).toEqual([]);
    expect((await mock.state()).requests).toHaveLength(asked);
  }, 15_000);
});

describe('tracks: what Chromium’s <video> exposes of the synthetic media (US-44, GA-10)', () => {
  it('MP4: the two audio tracks, fre playing; selectAudio switches with no new request', async () => {
    const lists: EngineEvents['tracks'][] = [];
    engine.on('tracks', (list) => lists.push(list));
    await engine.load(film(), { muted: true, signal: live() });
    const { audio, text } = engine.tracks();
    expect(audio.map((a) => [a.kind, a.lang, a.isDefault])).toEqual([
      ['audio', 'fre', true],
      ['audio', 'ara', false],
    ]);
    expect(text).toEqual([]);
    expect(last(lists)?.audio).toHaveLength(2);
    const before = (await mock.counters()).streamStarts;
    engine.selectAudio(audio[1]?.id ?? '');
    expect(engine.tracks().audio.map((a) => a.isDefault)).toEqual([false, true]);
    engine.selectAudio('no such track');
    expect(engine.tracks().audio.map((a) => a.isDefault)).toEqual([false, true]);
    await quietFor(200);
    expect((await mock.counters()).streamStarts).toBe(before);
  });

  it('MKV: the same two audio tracks', async () => {
    await engine.load(film('mkv'), { muted: true, signal: live() });
    expect(engine.tracks().audio.map((a) => a.lang)).toEqual(['fre', 'ara']);
  });

  it('a default Chrome has no audioTracks: no audio track is offered', async () => {
    Object.defineProperty(t.video, 'audioTracks', { value: undefined, configurable: true });
    const plain = await factory.create(t.host);
    await plain.load(film(), { muted: true, signal: live() });
    expect(plain.tracks().audio).toEqual([]);
    plain.selectAudio('2');
    await plain.release();
  });

  it('text: a subtitle track on the element is offered, shown and hidden', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    const lists: EngineEvents['tracks'][] = [];
    engine.on('tracks', (list) => lists.push(list));
    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.srclang = 'ar';
    track.label = 'Arabic';
    track.id = 'sub-ar';
    t.video.appendChild(track);
    await vi.waitFor(() => {
      expect(last(lists)?.text).toEqual([
        { id: 'sub-ar', kind: 'text', lang: 'ar', label: 'Arabic', isDefault: false },
      ]);
    }, WAIT);
    engine.selectText('sub-ar');
    expect(t.video.textTracks[0]?.mode).toBe('showing');
    expect(engine.tracks().text[0]?.isDefault).toBe(true);
    engine.selectText(null);
    expect(t.video.textTracks[0]?.mode).toBe('disabled');
    engine.selectText('no such track');
    expect(t.video.textTracks[0]?.mode).toBe('disabled');
    track.remove();
  });

  it('text tracks already on the element (another engine’s) are not this source’s', async () => {
    const old = t.video.addTextTrack('subtitles', 'Old', 'fr');
    await engine.load(film(), { muted: true, signal: live() });
    expect(engine.tracks().text).toEqual([]);
    engine.selectText(null);
    expect(old.mode).toBe('disabled');
  });

  it.runIf(document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '')(
    'HLS where the browser plays it natively: the fr and ar renditions, no WebVTT track',
    async () => {
      // Chromium plays HLS natively since about version 14x (canPlayType 'maybe'); Chromium 79,
      // the floor, does not: desktop live goes to hls.js (PLY-01d). The ar WebVTT rendition is
      // not exposed as a text track here; Safari and the LG are GA-10 (UNVERIFIED).
      await engine.load(film('m3u8'), { muted: true, signal: live() });
      await vi.waitFor(() => {
        expect(engine.tracks().audio.map((a) => [a.lang, a.label])).toEqual([
          ['fr', 'Français'],
          ['ar', 'العربية'],
        ]);
      }, WAIT);
      expect(engine.tracks().text).toEqual([]);
    },
  );
});

describe('subtitles from outside the stream (PLY-07a; the L7 OutsideTextEngine extension)', () => {
  const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nUne ligne\n';
  const show = (track: OutsideTextTrack | null): void => {
    (engine as PlayerEngine & OutsideTextEngine).setOutsideText(track);
  };
  const elements = (): HTMLTrackElement[] => Array.from(t.video.querySelectorAll('track'));

  it('nothing before a source is attached', () => {
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    expect(elements()).toEqual([]);
  });

  it('a `<track>` from a blob: URL, showing, its cues loaded; not one of the source’s tracks', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    const before = engine.tracks();
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    const [element, more] = elements();
    expect(more).toBeUndefined();
    expect(element?.kind).toBe('subtitles');
    expect(element?.label).toBe('Film.fr.srt');
    expect(element?.src.startsWith('blob:')).toBe(true);
    expect(element?.hasAttribute('style')).toBe(false);
    expect(element?.track.mode).toBe('showing');
    await vi.waitFor(() => {
      expect(element?.readyState).toBe(HTMLTrackElement.LOADED);
    }, WAIT);
    expect(element?.track.cues?.length).toBe(1);
    expect(engine.tracks()).toEqual(before);
    // The source's subtitles turned off leave it as it is.
    engine.selectText(null);
    expect(element?.track.mode).toBe('showing');
  });

  it('off is hidden, on again the same element; a new text replaces it, the old URL revoked', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    const first = elements()[0];
    show({ vtt: VTT, label: 'Film.fr.srt', showing: false });
    expect(elements()).toEqual([first]);
    expect(first?.track.mode).toBe('hidden');
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    expect(first?.track.mode).toBe('showing');
    const oldUrl = first?.src ?? '';
    show({ vtt: VTT.replace('01.000', '01.500'), label: 'Film.fr.srt', showing: true });
    const [second, more] = elements();
    expect(more).toBeUndefined();
    expect(second).not.toBe(first);
    expect(first?.track.mode).toBe('disabled');
    await expect(fetch(oldUrl)).rejects.toThrow();
  });

  it('under the app’s media-src, which keeps blob: (03 §7.3): no CSP violation', async () => {
    // A policy can't be taken back: this one allows everything the later tests load.
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "media-src 'self' http: https: blob:";
    document.head.append(meta);
    const violations: string[] = [];
    const onViolation = (event: SecurityPolicyViolationEvent): void => {
      violations.push(event.effectiveDirective);
    };
    document.addEventListener('securitypolicyviolation', onViolation);
    try {
      await engine.load(film(), { muted: true, signal: live() });
      show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
      const element = elements()[0];
      await vi.waitFor(() => {
        expect(element?.readyState).toBe(HTMLTrackElement.LOADED);
      }, WAIT);
      expect(element?.track.cues?.length).toBe(1);
      expect(violations).toEqual([]);
    } finally {
      document.removeEventListener('securitypolicyviolation', onViolation);
    }
  });

  it('null, or the release, takes it away', async () => {
    await engine.load(film(), { muted: true, signal: live() });
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    show(null);
    expect(elements()).toEqual([]);
    show({ vtt: VTT, label: 'Film.fr.srt', showing: true });
    await engine.release();
    expect(elements()).toEqual([]);
  });
});
