// The hlsjs engine contract (PLY-01d; 03 §8.3; core/app/playback/DESIGN.md §5.3; ADR-0005 §7) in a
// real Chromium against QA-02's mock provider: live HLS through a 302 to a fresh token, a moving
// window of 3 segments of 2 s looping over a 10 s clip (a discontinuity at each loop), audio
// renditions `fr` and `ar` and an Arabic WebVTT track, one connection per account with counters,
// error injection, CORS switched off. The project's Chromium refuses autoplay with sound; see
// vitest.config.ts. The whole file runs under the app's `worker-src` and `media-src` (03 §7.3):
// hls.js's transmuxer worker must come from our origin, never from a blob: URL, and no `<track>`
// may load a `data:` URL (BUG-CSP-VTT-1).
import type { EngineEvents, PlaybackSource, PlayerEngine } from '@salon/core/ports';
import Hls from 'hls.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { manualClock } from '../db/test-support.ts';
import { TEARDOWN_WAIT_MS } from './engine-parts.ts';
import { createHlsjsEngine } from './hlsjs-engine.ts';
import { createHlsjsEngineFactory, hasMediaSource } from './hlsjs-factory.ts';
import { createHtml5EngineFactory } from './html5-engine.ts';
import {
  MockClient,
  assertAutoplayRefused,
  assertNoViolation,
  outcome,
  quietFor,
  realClock,
  testVideo,
  watchAppMediaPolicy,
  type MockRequest,
  type MockState,
  type TestVideo,
} from './test-support.ts';

const mock = MockClient.of('hlsjs');
const factory = createHlsjsEngineFactory({ clock: realClock() });
const WAIT = { timeout: 6_000, interval: 20 };

let t: TestVideo;
let engine: PlayerEngine;
let ids = 94_100;

/** A live channel with a new id each time, so requests in the mock's log tell loads apart. */
function channel(): PlaybackSource {
  ids += 1;
  return { url: mock.streamUrl('live', String(ids), 'm3u8'), mode: 'live', container: 'm3u8' };
}

const live = (): AbortSignal => new AbortController().signal;

/** Every event the engine emits, as `name` or `error:<payload>`. */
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

async function connectionsClosed(): Promise<void> {
  await vi.waitFor(async () => {
    expect((await mock.counters()).openConnections).toBe(0);
  }, WAIT);
}

/** The master playlist's file under `/play/<token>/` (`94101.m3u8`). */
const fileOf = (source: PlaybackSource): string =>
  source.url.slice(source.url.lastIndexOf('/') + 1);

/** The 302 answers: requests to a stream's original URL (its `/play/` answers name a token). */
const redirects = (requests: readonly MockRequest[]): MockRequest[] =>
  requests.filter((r) => r.params['kind'] !== undefined);

const played = (requests: readonly MockRequest[]): MockRequest[] =>
  requests.filter((r) => r.params['token'] !== undefined);

const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

/**
 * An audio switch, to hls.js's AUDIO_TRACK_SWITCHED: paced by its playback tick, which may first
 * wait out a stall on the flushed audio (see the selectAudio test). Its test has 20 s, for this and
 * the load before it.
 */
const SWITCH_WAIT = { timeout: 12_000, interval: 20 };

/** For a failure: the element's time, state and buffer, each `tracks` event, the files played. */
async function whereItWas(lists: readonly EngineEvents['tracks'][]): Promise<string> {
  const v = t.video;
  const ranges = Array.from(
    { length: v.buffered.length },
    (_, i) => `${v.buffered.start(i).toFixed(2)}-${v.buffered.end(i).toFixed(2)}`,
  );
  const { requests } = await mock.state();
  return JSON.stringify({
    time: v.currentTime,
    readyState: v.readyState,
    paused: v.paused,
    seeking: v.seeking,
    buffered: ranges,
    events: lists.map((list) => list.audio.map((a) => a.isDefault)),
    played: played(requests).map((r) => `${r.params['file'] ?? ''} ${String(r.status)}`),
  });
}

/**
 * A channel whose master playlist answer sends its headers, then waits 10 s for the body: a
 * connection held open while the test runs. The 302 answers at once.
 */
async function heldChannel(): Promise<PlaybackSource> {
  const source = channel();
  const options = { route: 'stream', params: { file: fileOf(source) }, bodyLatencyMs: 10_000 };
  await mock.use({ scenario: 'ok', options });
  return source;
}

/**
 * The channel's 302 answers after 200 ms. When a held answer is aborted and the next stream starts
 * in the same breath, a server sees the closed connection a moment after the client closed it
 * (the mock in the next turn of its busy event loop): the next 302 could reach it first and be
 * refused as a second stream. The client can't wait for that (PLY-01b's waits cover a real
 * provider); the delay still fails a load that left the old answer open.
 */
async function answeredLate(source: PlaybackSource): Promise<PlaybackSource> {
  const id = fileOf(source).replace(/\.m3u8$/, '');
  await mock.use({ scenario: 'ok', options: { route: 'stream', params: { id }, latencyMs: 200 } });
  return source;
}

/** In `watchSends().sent`: a `release()` resolved here. */
const RELEASED = 'released';
const STREAM_PATH = /\/(?:live|movie|series)\/[^/]+\/[^/]+\/([^/]+)\.[a-z0-9]+$/;
const PLAY_PATH = /\/play\/([^/]+)\/(.+)$/;

/**
 * What the page sends to the mock, in the order it sends it (`XMLHttpRequest.send()`, hls.js's
 * loaders' way out): a stream's 302 as `302 <id>`, a request on a token as `<token> <file>`. Never
 * a URL (AGENTS.md rule 12). `stop()` puts XMLHttpRequest back.
 */
function watchSends(): { readonly sent: string[]; stop: () => void } {
  const sent: string[] = [];
  const proto = XMLHttpRequest.prototype;
  const open = Object.getOwnPropertyDescriptor(proto, 'open');
  const send = Object.getOwnPropertyDescriptor(proto, 'send');
  if (typeof open?.value !== 'function' || typeof send?.value !== 'function') {
    throw new Error('XMLHttpRequest has no open() or send()');
  }
  const names = new WeakMap<XMLHttpRequest, string>();
  Object.defineProperty(proto, 'open', {
    ...open,
    value(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]): void {
      const path = new URL(url, location.href).pathname;
      const play = PLAY_PATH.exec(path);
      const stream = STREAM_PATH.exec(path);
      if (play !== null) names.set(this, `${play[1] ?? ''} ${play[2] ?? ''}`);
      else if (stream !== null) names.set(this, `302 ${stream[1] ?? ''}`);
      Reflect.apply(open.value as () => void, this, [method, url, ...rest]);
    },
  });
  Object.defineProperty(proto, 'send', {
    ...send,
    value(this: XMLHttpRequest, ...args: unknown[]): void {
      const name = names.get(this);
      if (name !== undefined) sent.push(name);
      Reflect.apply(send.value as () => void, this, args);
    },
  });
  return {
    sent,
    stop: () => {
      Object.defineProperty(proto, 'open', open);
      Object.defineProperty(proto, 'send', send);
    },
  };
}

/**
 * Never a request of an older stream after a newer stream's 302, in the order the page sent them:
 * each request on a token comes after its stream's 302 and before its release resolved, none
 * between a release and the next 302. And the mock got nothing the page didn't send, so the order
 * covers every request that reached it.
 *
 * Not the mock's own order: that is the order requests reached it, connection by connection. A
 * request hls.js sent just before a release can reach the mock after the next stream's 302, sent
 * after the release on another connection (seen under load, 4 runs in 62: CHORE-FLAKE-7).
 */
function streamsInTurn(sent: readonly string[], state: MockState): void {
  const { streams, requests } = state;
  let current: number | undefined;
  sent.forEach((entry, at) => {
    if (entry === RELEASED) {
      current = undefined;
      return;
    }
    const started = streams.findIndex((s) => entry === `302 ${s.id}`);
    if (started >= 0) {
      current = started;
      return;
    }
    const of = streams.findIndex((s) => entry.startsWith(`${s.token} `));
    expect(of, `sent ${String(at)}: ${entry}`).toBe(current);
  });
  const unmatched = [...sent];
  for (const request of requests) {
    const { kind, id, token, file } = request.params;
    const stream = streams.find((s) => s.token === token);
    // The 302's Location: the browser follows it inside the request the page sent for the 302.
    if (stream !== undefined && file === `${stream.id}.${stream.ext}`) continue;
    const entry = kind === undefined ? `${token ?? ''} ${file ?? ''}` : `302 ${id ?? ''}`;
    const at = unmatched.indexOf(entry);
    expect(at, `request ${String(request.seq)} (${entry}) not sent`).toBeGreaterThanOrEqual(0);
    unmatched.splice(at, 1);
  }
}

/** Every CSP violation of the current test, as `<directive> <blocked URI>`. */
const violations: string[] = [];
let stopWatching: () => void = () => undefined;

beforeAll(() => {
  // The app's worker and media policies (03 §7.3), on this test file's frame from here on.
  stopWatching = watchAppMediaPolicy(violations);
});

afterAll(() => {
  stopWatching();
});

beforeEach(async () => {
  await mock.reset();
  t = testVideo();
  engine = await factory.create(t.host);
});

afterEach(async () => {
  await engine.release();
  t.remove();
  await connectionsClosed();
  // Any CSP violation fails the test that caused it (AGENTS.md rule 11).
  assertNoViolation(violations);
});

describe('autoplay refused: blocked, then muted on the attached stream (DESIGN.md §6.3)', () => {
  beforeEach(assertAutoplayRefused);

  it('load() with sound rejects with blocked; the stream stays attached and keeps loading', async () => {
    expect(await outcome(engine.load(channel(), { signal: live() }))).toEqual({ kind: 'blocked' });
    expect(t.video.src).toMatch(/^blob:/);
    expect(engine.paused()).toBe(true);
    await vi.waitFor(async () => {
      const files = played((await mock.state()).requests).map((r) => r.params['file']);
      expect(files).toContain('hls/video-0.ts');
    }, WAIT);
    expect((await mock.counters()).streamStarts).toBe(1);
  });

  it('setMuted(true) and play() start that same stream: no second 302, the same token', async () => {
    expect(await outcome(engine.load(channel(), { signal: live() }))).toEqual({ kind: 'blocked' });
    engine.setMuted(true);
    await engine.play();
    expect(engine.paused()).toBe(false);
    expect(t.video.muted).toBe(true);
    await vi.waitFor(() => {
      expect(engine.position()).toBeGreaterThan(0);
    }, WAIT);
    const { counters, streams } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0 });
    expect(streams).toHaveLength(1);
  });

  it('a stream that fails after the refusal rejects the muted play() with its own error', async () => {
    // The 302's 404 comes after the refusal: hls.js's error never reaches the element.
    await mock.use({ reply: { status: 404 }, options: { route: 'stream', latencyMs: 300 } });
    expect(await outcome(engine.load(channel(), { signal: live() }))).toEqual({ kind: 'blocked' });
    engine.setMuted(true);
    expect(await outcome(engine.play())).toEqual({ kind: 'http', httpStatus: 404 });
    // And at once for a play() after it.
    expect(await outcome(engine.play())).toEqual({ kind: 'http', httpStatus: 404 });
  });

  it('a release rejects a play() under way with aborted', async () => {
    expect(await outcome(engine.load(await heldChannel(), { signal: live() }))).toEqual({
      kind: 'blocked',
    });
    engine.setMuted(true);
    const playing = outcome(engine.play());
    await engine.release();
    expect(await playing).toEqual({ kind: 'aborted' });
  });

  it('a muted load is not blocked', async () => {
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toBe('resolved');
    expect(t.video.muted).toBe(true);
    engine.setMuted(false);
    expect(t.video.muted).toBe(false);
  });
});

describe('the factory, the host and the lazy chunk', () => {
  it('is hlsjs, embedded, available where Media Source Extensions take H.264 and AAC', () => {
    expect(factory.id).toBe('hlsjs');
    expect(factory.presentation).toBe('embedded');
    expect(factory.isAvailable({} as never)).toBe(true);
    const supports = (answer: boolean | (() => never)) =>
      Object.assign(function MediaSource() {}, {
        isTypeSupported: typeof answer === 'function' ? answer : () => answer,
      });
    expect(hasMediaSource({})).toBe(false);
    expect(hasMediaSource({ MediaSource: {} })).toBe(false);
    expect(hasMediaSource({ MediaSource: function MediaSource() {} })).toBe(false);
    expect(hasMediaSource({ MediaSource: supports(false) })).toBe(false);
    expect(
      hasMediaSource({
        MediaSource: supports(() => {
          throw new Error('no');
        }),
      }),
    ).toBe(false);
    expect(hasMediaSource({ ManagedMediaSource: supports(true) })).toBe(true);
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

  it('create() refuses a host it did not make', async () => {
    await expect(factory.create({} as never)).rejects.toThrow(TypeError);
  });

  it('runs the transmuxer in a worker loaded from our own origin, never a blob: URL', async () => {
    const urls: string[] = [];
    const Original = window.Worker;
    class Spy extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        urls.push(String(url));
        super(url, options);
      }
    }
    window.Worker = Spy;
    try {
      await engine.load(channel(), { muted: true, signal: live() });
    } finally {
      window.Worker = Original;
    }
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0] ?? '', location.href);
    expect(url.protocol).not.toBe('blob:');
    expect(url.origin).toBe(location.origin);
    expect(url.pathname).toMatch(/hls\.worker\.js$/);
    // The policy is on: a blob: worker is refused, and reported (taken off the file's list).
    expect(violations).toEqual([]);
    const refused = new Promise<string>((resolve) => {
      document.addEventListener(
        'securitypolicyviolation',
        (event) => {
          resolve(event.effectiveDirective);
        },
        { once: true },
      );
    });
    const blob = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }));
    const worker = new Worker(blob);
    expect(await refused).toBe('worker-src');
    worker.terminate();
    URL.revokeObjectURL(blob);
    expect(violations).toEqual(['worker-src blob']);
    violations.length = 0;
  });
});

describe('load(): live through the 302, to the first frame', () => {
  it('follows the 302 to a token, asks every playlist and segment on it, and resolves on the first frame', async () => {
    const seen = record(engine);
    await engine.load(channel(), { muted: true, signal: live() });
    expect(t.video.paused).toBe(false);
    expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_CURRENT_DATA);
    expect(engine.paused()).toBe(false);
    expect(seen).toContain('playing');
    expect(seen).toContain('tracks');
    const { counters, requests, streams } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0, badTokens: 0 });
    expect(requests[0]).toMatchObject({
      call: 'stream',
      params: { kind: 'live', ext: 'm3u8' },
      status: 302,
    });
    const token = streams[0]?.token ?? '';
    expect(token).toMatch(/^tok/);
    expect(redirects(requests)).toHaveLength(1);
    for (const request of requests.slice(1)) {
      expect(request).toMatchObject({ params: { token }, status: 200 });
    }
    const files = played(requests).map((r) => r.params['file']);
    expect(files).toEqual(expect.arrayContaining(['hls/video.m3u8', 'hls/audio-fr.m3u8']));
    expect(files.some((f) => f?.startsWith('hls/video-'))).toBe(true);
    await vi.waitFor(() => {
      expect(engine.position()).toBeGreaterThan(0);
    }, WAIT);
  });

  it('each load asks the original URL again: a fresh token every time', async () => {
    const source = channel();
    await engine.load(source, { muted: true, signal: live() });
    await engine.release();
    await engine.load(source, { muted: true, signal: live() });
    const { counters, streams } = await mock.state();
    expect(counters.streamStarts).toBe(2);
    expect(new Set(streams.map((s) => s.token)).size).toBe(2);
  });

  it('a load with the signal already aborted rejects at once and requests nothing', async () => {
    const ac = new AbortController();
    ac.abort();
    expect(await outcome(engine.load(channel(), { muted: true, signal: ac.signal }))).toEqual({
      kind: 'aborted',
    });
    expect(t.video.hasAttribute('src')).toBe(false);
    expect((await mock.state()).requests).toEqual([]);
  });

  it('aborting the signal mid-load rejects with aborted and lets the stream go', async () => {
    const ac = new AbortController();
    const loading = engine.load(await heldChannel(), { muted: true, signal: ac.signal });
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    ac.abort();
    expect(await outcome(loading)).toEqual({ kind: 'aborted' });
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed();
  });

  it('a second load() without a release replaces the first: they never overlap', async () => {
    const second = await answeredLate(channel());
    const first = outcome(engine.load(await heldChannel(), { muted: true, signal: live() }));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await engine.load(second, { muted: true, signal: live() });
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
    const loading = outcome(engine.load(await heldChannel(), { muted: true, signal: live() }));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await engine.release();
    expect(await loading).toEqual({ kind: 'aborted' });
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed();
    const asked = (await mock.state()).requests.length;
    await quietFor(500);
    expect((await mock.state()).requests).toHaveLength(asked);
  });

  it('after a playing live stream: no event, no request past a playlist reload, the engine reads empty', async () => {
    const page = watchSends();
    try {
      await engine.load(channel(), { muted: true, signal: live() });
      const seen = record(engine);
      await engine.release();
      page.sent.push(RELEASED);
      expect(t.video.hasAttribute('src')).toBe(false);
      expect(t.video.networkState).toBe(HTMLMediaElement.NETWORK_EMPTY);
      // Live playlists reload every target duration (2 s): longer than that, nothing.
      await quietFor(2_500);
      expect(seen).toEqual([]);
      // Nothing sent after the release, and the mock got only what the page sent before it. Not a
      // count of the mock's log at the release: a request hls.js sent just before the release can
      // reach the mock after that count (seen under load: CHORE-FLAKE-8, CHORE-FLAKE-7's race).
      expect(page.sent.slice(page.sent.indexOf(RELEASED) + 1)).toEqual([]);
      streamsInTurn(page.sent, await mock.state());
    } finally {
      page.stop();
    }
    expect(engine.paused()).toBe(true);
    expect(engine.position()).toBe(0);
    expect(engine.duration()).toBeUndefined();
    expect(engine.tracks()).toEqual({ audio: [], text: [] });
  });

  it('never rejects and is idempotent, with or without a stream', async () => {
    expect(await outcome(engine.release())).toBe('resolved');
    await engine.load(channel(), { muted: true, signal: live() });
    expect(await outcome(Promise.all([engine.release(), engine.release()]))).toBe('resolved');
    expect(await outcome(engine.release())).toBe('resolved');
  });

  it('a teardown the element never confirms still ends, at TEARDOWN_WAIT_MS', async () => {
    const clock = manualClock();
    const stubborn = await createHlsjsEngineFactory({ clock }).create(t.host);
    await stubborn.load(channel(), { muted: true, signal: live() });
    // An element that never runs its load algorithm never fires `emptied`.
    t.video.load = () => undefined;
    let released = false;
    void stubborn.release().then(() => {
      released = true;
    });
    await quietFor(100);
    expect(released).toBe(false);
    clock.advance(TEARDOWN_WAIT_MS);
    await vi.waitFor(() => {
      expect(released).toBe(true);
    }, WAIT);
    Reflect.deleteProperty(t.video, 'load');
  });

  it('with nothing held it leaves the element alone: another engine’s source plays on', async () => {
    const html5 = await createHtml5EngineFactory({ clock: realClock() }).create(t.host);
    await html5.load(
      { url: mock.streamUrl('movie', '94001', 'mp4'), mode: 'vod', container: 'mp4' },
      { muted: true, signal: live() },
    );
    const seen = record(engine);
    await engine.release();
    expect(t.video.hasAttribute('src')).toBe(true);
    expect(html5.paused()).toBe(false);
    engine.pause();
    engine.seek(5);
    engine.setMuted(false);
    engine.selectAudio('audio-1');
    engine.selectText('text-0');
    expect(t.video.paused).toBe(false);
    expect(t.video.muted).toBe(true);
    expect(await outcome(engine.play())).toEqual({ kind: 'aborted' });
    await quietFor(100);
    expect(seen).toEqual([]);
    await html5.release();
  });
});

describe('one connection: release before the next start (US-20 AC4, ADR-0005 §1)', () => {
  it('zapping through five channels held open: never two at once, none refused', async () => {
    for (let i = 0; i < 5; i += 1) {
      const loading = outcome(engine.load(await heldChannel(), { muted: true, signal: live() }));
      await vi.waitFor(async () => {
        expect((await mock.counters()).openConnections).toBe(1);
      }, WAIT);
      await engine.release();
      expect(await loading).toEqual({ kind: 'aborted' });
    }
    await connectionsClosed();
    expect(await mock.counters()).toMatchObject({
      streamStarts: 5,
      streamRefusals: 0,
      maxActiveStreams: 1,
      maxOpenConnections: 1,
    });
  });

  it('five channels, each to its first frame: one stream at a time, never an older one’s request after', async () => {
    const page = watchSends();
    try {
      for (let i = 0; i < 5; i += 1) {
        await engine.load(channel(), { muted: true, signal: live() });
        await engine.release();
        page.sent.push(RELEASED);
      }
    } finally {
      page.stop();
    }
    const state = await mock.state();
    expect(state.counters).toMatchObject({
      streamStarts: 5,
      streamRefusals: 0,
      badTokens: 0,
      maxActiveStreams: 1,
    });
    streamsInTurn(page.sent, state);
  });

  it('a second stream the provider refuses (its slot still held) fails the load with its 403, no retry', async () => {
    // Panel-B kept the slot after the stream ended (docs/09 §2.3): 403 for the next stream.
    await mock.configure({ holdMs: 3_000 });
    await engine.load(channel(), { muted: true, signal: live() });
    await engine.release();
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toEqual({
      kind: 'http',
      httpStatus: 403,
    });
    expect(await mock.counters()).toMatchObject({ streamStarts: 1, streamRefusals: 1 });
    await engine.release();
    const asked = (await mock.state()).requests.length;
    await quietFor(300);
    expect((await mock.state()).requests).toHaveLength(asked);
  });
});

describe('errors map to EngineError kinds, with the HTTP status hls.js sees (03 §6.3)', () => {
  it.each([
    ['404 (title removed)', 404],
    ['403 (expired or refused)', 403],
  ])('%s at the 302: http with its status, asked once', async (_n, status) => {
    await mock.use({ reply: { status }, options: { route: 'stream' } });
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toEqual({
      kind: 'http',
      httpStatus: status,
    });
    expect((await mock.state()).requests).toHaveLength(1);
  });

  it('503 (provider down) at the 302: http 503, after hls.js’s one retry of a 5xx', async () => {
    await mock.use({ reply: { status: 503 }, options: { route: 'stream' } });
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toEqual({
      kind: 'http',
      httpStatus: 503,
    });
    expect(redirects((await mock.state()).requests)).toHaveLength(2);
  });

  it('a wrong account (401 at the 302) is http 401', async () => {
    const source = channel();
    const wrong = { ...source, url: source.url.replace('/USER/', '/X/') };
    expect(await outcome(engine.load(wrong, { muted: true, signal: live() }))).toEqual({
      kind: 'http',
      httpStatus: 401,
    });
  });

  it.each([
    ['no CORS header anywhere', 'off'],
    ['CORS on player_api.php only', 'api-only'],
  ])('%s: the stream chain is unreadable, cors, asked once', async (_n, cors) => {
    await mock.configure({ cors });
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toEqual({
      kind: 'cors',
    });
    const { requests } = await mock.state();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ params: { kind: 'live' }, status: 302 });
    await engine.release();
    await quietFor(300);
    expect((await mock.state()).requests).toHaveLength(1);
  });

  it('a connection dropped before any answer is cors too: hls.js can’t tell (PLY-01b’s account check can)', async () => {
    await mock.use({ scenario: 'unreachable', options: { route: 'stream' } });
    expect(await outcome(engine.load(channel(), { muted: true, signal: live() }))).toEqual({
      kind: 'cors',
    });
  });

  it('a master playlist that is not a playlist is network', async () => {
    const source = channel();
    await mock.use({
      reply: { status: 200, body: 'not a playlist', contentType: 'application/vnd.apple.mpegurl' },
      options: { route: 'stream', params: { file: fileOf(source) } },
    });
    expect(await outcome(engine.load(source, { muted: true, signal: live() }))).toEqual({
      kind: 'network',
    });
  });

  it('after the first frame, the provider forgetting the token: an error event with its 403', async () => {
    const seen = record(engine);
    await engine.load(channel(), { muted: true, signal: live() });
    // A restarted panel: every token is unknown, so the next playlist reload is refused.
    await mock.reset();
    await vi.waitFor(() => {
      expect(seen.filter((s) => s.startsWith('error:'))).toEqual([
        `error:${JSON.stringify({ kind: 'http', httpStatus: 403 })}`,
      ]);
    }, WAIT);
    expect((await mock.counters()).badTokens).toBeGreaterThanOrEqual(1);
  });

  it('a fatal media error: recoverMediaError() once and the stream plays on; the next one is decode', async () => {
    const made: Hls[] = [];
    let recoveries = 0;
    class Watched extends Hls {
      constructor(config?: ConstructorParameters<typeof Hls>[0]) {
        super(config);
        made.push(this);
      }

      override recoverMediaError(): void {
        recoveries += 1;
        super.recoverMediaError();
      }
    }
    const watched = createHlsjsEngine(t.video, realClock(), Watched);
    const seen = record(watched);
    await watched.load(channel(), { muted: true, signal: live() });
    const hls = made[0];
    if (hls === undefined) throw new Error('no Hls instance');
    const fatal = {
      type: Hls.ErrorTypes.MEDIA_ERROR,
      details: Hls.ErrorDetails.BUFFER_APPEND_ERROR,
      fatal: true,
      error: new Error('test: a fatal media error'),
    };
    hls.trigger(Hls.Events.ERROR, { ...fatal });
    expect(recoveries).toBe(1);
    const at = watched.position();
    // Attached again and playing on, on the same token.
    await vi.waitFor(() => {
      expect(t.video.paused).toBe(false);
      expect(watched.position()).toBeGreaterThan(at + 0.5);
    }, WAIT);
    expect(seen.filter((s) => s.startsWith('error:'))).toEqual([]);
    expect((await mock.counters()).streamStarts).toBe(1);
    hls.trigger(Hls.Events.ERROR, { ...fatal });
    expect(recoveries).toBe(1);
    expect(seen.filter((s) => s.startsWith('error:'))).toEqual([
      `error:${JSON.stringify({ kind: 'decode' })}`,
    ]);
    await watched.release();
  });
});

describe('play, pause, seek, events', () => {
  it('pause() and play() follow the element; paused() and the events mirror it', async () => {
    await engine.load(channel(), { muted: true, signal: live() });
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

  it('seek() moves within the live window; timeupdate carries the position', async () => {
    await engine.load(channel(), { muted: true, signal: live() });
    const times: number[] = [];
    engine.on('timeupdate', (at) => times.push(at));
    engine.seek(-3);
    expect(engine.position()).toBe(0);
    engine.seek(Number.NaN);
    expect(engine.position()).toBe(0);
    await vi.waitFor(() => {
      expect(times.length).toBeGreaterThan(0);
    }, WAIT);
  });

  it('on() returns an unsubscribe', async () => {
    const heard: string[] = [];
    const off = engine.on('playing', () => heard.push('playing'));
    off();
    await engine.load(channel(), { muted: true, signal: live() });
    expect(heard).toEqual([]);
  });

  it('plays on across the mock’s loop: a discontinuity every 10 s', async () => {
    const seen = record(engine);
    await engine.load(channel(), { muted: true, signal: live() });
    const at = engine.position();
    await vi.waitFor(
      () => {
        expect(engine.position()).toBeGreaterThan(at + 11);
      },
      { timeout: 16_000, interval: 100 },
    );
    expect(seen.filter((s) => s.startsWith('error:'))).toEqual([]);
    expect(await mock.counters()).toMatchObject({ streamStarts: 1, badTokens: 0 });
  }, 20_000);
});

describe('tracks: hls.js’s renditions and subtitles (US-44, ADR-0019 §6, GA-10)', () => {
  it('the fr and ar audio renditions and the ar WebVTT track, with their names; fr plays, no subtitles shown', async () => {
    const lists: EngineEvents['tracks'][] = [];
    engine.on('tracks', (list) => lists.push(list));
    await engine.load(channel(), { muted: true, signal: live() });
    expect(engine.tracks()).toEqual({
      audio: [
        { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
        { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
      ],
      text: [{ id: 'text-0', kind: 'text', lang: 'ar', label: 'العربية', isDefault: false }],
    });
    expect(last(lists)?.audio).toHaveLength(2);
  });

  it('selectAudio switches to the ar rendition on the same token: no new 302, one stream', async () => {
    await engine.load(channel(), { muted: true, signal: live() });
    const lists: EngineEvents['tracks'][] = [];
    engine.on('tracks', (list) => lists.push(list));
    engine.selectAudio('audio-1');
    // `tracks()` reads the new rendition at once (hls.js sets its track id when the switch starts).
    // The event comes with hls.js's AUDIO_TRACK_SWITCHED, which its playback tick fires once the
    // audio under the playhead is no longer the old rendition's (flushed). On a loaded page that
    // can be after the Arabic requests reached the mock, so the event is waited for like the rest
    // (CHORE-FLAKE-8). It comes 30 to 140 ms after the switch with the laptop loaded (load 9),
    // sometimes after hls.js jumps the playhead across the flushed audio at the live window's
    // start; once in CI it didn't come within WAIT (CHORE-FLAKE-9, not seen here in 30 runs). A
    // playhead that stalls on that gap waits for hls.js's own stall detection, so the switch gets
    // SWITCH_WAIT, and a timeout says where the element and the mock were.
    try {
      await vi.waitFor(async () => {
        const files = played((await mock.state()).requests).map((r) => r.params['file']);
        expect(files).toContain('hls/audio-ar.m3u8');
        expect(files.some((f) => f?.startsWith('hls/audio-ar-'))).toBe(true);
        expect(engine.tracks().audio.map((a) => a.isDefault)).toEqual([false, true]);
        expect(last(lists)?.audio.map((a) => a.isDefault)).toEqual([false, true]);
      }, SWITCH_WAIT);
    } catch (caught) {
      throw new Error(`no switch: ${await whereItWas(lists)}; ${String(caught)}`);
    }
    engine.selectAudio('no such track');
    engine.selectAudio('audio-9');
    expect(engine.tracks().audio.map((a) => a.isDefault)).toEqual([false, true]);
    const { counters, streams } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, maxActiveStreams: 1, badTokens: 0 });
    expect(streams).toHaveLength(1);
  }, 20_000);

  it('selectText shows the Arabic subtitles from the same token; null hides them', async () => {
    await engine.load(channel(), { muted: true, signal: live() });
    engine.selectText('text-0');
    expect(engine.tracks().text[0]?.isDefault).toBe(true);
    await vi.waitFor(async () => {
      const files = played((await mock.state()).requests).map((r) => r.params['file']);
      expect(files).toContain('hls/subs-ar.m3u8');
      expect(files.some((f) => f?.startsWith('hls/subs-ar-'))).toBe(true);
      expect(showing()?.language).toBe('ar');
      // hls.js puts the cues on the engine's own node (BUG-CSP-VTT-1).
      expect(showing()?.cues?.length).toBeGreaterThan(0);
    }, WAIT);
    expect(subtitleNodes()).toEqual([{ kind: 'subtitles', lang: 'ar', src: 'blob:', ready: 2 }]);
    engine.selectText('no such track');
    expect(engine.tracks().text[0]?.isDefault).toBe(true);
    engine.selectText(null);
    expect(engine.tracks().text[0]?.isDefault).toBe(false);
    await vi.waitFor(() => {
      expect(showing()).toBeUndefined();
    }, WAIT);
    expect((await mock.counters()).streamStarts).toBe(1);
  });
});

/** The text track showing on the test's element, if any. */
const showing = (): TextTrack | undefined =>
  [...t.video.textTracks].find((track) => track.mode === 'showing');

/** The `<track>` elements on the test's element: kind, language, URL scheme and readyState. */
function subtitleNodes(): { kind: string; lang: string; src: string; ready: number }[] {
  return [...t.video.querySelectorAll('track')].map((node) => ({
    kind: node.kind,
    lang: node.srclang,
    src: new URL(node.src, location.href).protocol,
    ready: node.readyState,
  }));
}

/** An engine over a subclass of hls.js that keeps its instances, so a test can talk to them. */
function watchedEngine(): { readonly engine: PlayerEngine; readonly hls: () => Hls } {
  const made: Hls[] = [];
  class Watched extends Hls {
    constructor(config?: ConstructorParameters<typeof Hls>[0]) {
      super(config);
      made.push(this);
    }
  }
  return {
    engine: createHlsjsEngine(t.video, realClock(), Watched),
    hls: () => {
      const hls = last(made);
      if (hls === undefined) throw new Error('no Hls instance');
      return hls;
    },
  };
}

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/** An ID3v2.4 tag with one TXXX frame (UTF-8), as a broadcast's timed metadata carries it. */
function id3Tag(value: string): Uint8Array {
  const body = [0x03, ...new TextEncoder().encode(`salon\u0000${value}`)];
  // Sizes under 128: one byte of each four-byte syncsafe size.
  const frame = [...ascii('TXXX'), 0, 0, 0, body.length, 0, 0, ...body];
  return Uint8Array.from([...ascii('ID3'), 4, 0, 0, 0, 0, 0, frame.length, ...frame]);
}

/** CEA-608 byte pairs as an SEI's `cc_data()` (field 1, valid), as hls.js's demuxer hands it on. */
function ccData(pairs: readonly (readonly [number, number])[]): Uint8Array {
  const bytes = [0x40 | pairs.length, 0xff];
  for (const [a, b] of pairs) bytes.push(0xfc, a, b);
  return Uint8Array.from(bytes);
}

/** CEA-608 commands on channel 1: resume caption loading, end of caption, erase displayed memory. */
const RCL = [0x14, 0x20] as const;
const EOC = [0x14, 0x2f] as const;
const EDM = [0x14, 0x2c] as const;

describe('no <track> the CSP refuses: media-src keeps blob:, not data: (BUG-CSP-VTT-1, 03 §7.3)', () => {
  it('subtitles on, ID3 metadata and CEA-608 captions in the stream: only the subtitles get a node, from blob:', async () => {
    const { engine: watched, hls } = watchedEngine();
    await watched.load(channel(), { muted: true, signal: live() });
    watched.selectText('text-0');
    // What hls.js's demuxer emits for a segment with a timed ID3 tag and closed captions in its
    // video's SEI: a pop-on caption shown at `at`, erased a second later. The mock's segments carry
    // neither, so the test hands hls.js the parsed samples itself.
    const details = hls().latestLevelDetails;
    const frag = details?.fragments[details.fragments.length - 1];
    if (details === null || frag === undefined) throw new Error('no level details');
    const at = t.video.currentTime;
    hls().trigger(Hls.Events.FRAG_PARSING_METADATA, {
      id: 'main',
      frag,
      details,
      samples: [
        { pts: at, dts: at, duration: 1, data: id3Tag('a'), type: Hls.MetadataSchema.audioId3 },
      ],
    });
    hls().trigger(Hls.Events.FRAG_PARSING_USERDATA, {
      id: 'main',
      frag,
      details,
      samples: [
        { pts: at, bytes: ccData([RCL, [0x53, 0x41], [0x4c, 0x4f], [0x4e, 0x20], EOC]) },
        { pts: at + 1, bytes: ccData([EDM]) },
      ],
    });
    await vi.waitFor(() => {
      expect(showing()?.cues?.length).toBeGreaterThan(0);
      // Every node settled: loaded (2) or refused (3).
      expect(subtitleNodes().every((node) => node.ready >= 2)).toBe(true);
    }, WAIT);
    // No metadata track, no captions track: Salon reads neither, and hls.js would load each from
    // `data:,WEBVTT`.
    expect(subtitleNodes()).toEqual([{ kind: 'subtitles', lang: 'ar', src: 'blob:', ready: 2 }]);
    expect([...t.video.textTracks].map((track) => track.kind)).toEqual(['subtitles']);
    expect(violations).toEqual([]);
    await watched.release();
    expect(subtitleNodes()).toEqual([]);
  });

  it('a media recovery with the subtitles on: hls.js makes no node of its own when it attaches again', async () => {
    const { engine: watched, hls } = watchedEngine();
    await watched.load(channel(), { muted: true, signal: live() });
    watched.selectText('text-0');
    await vi.waitFor(() => {
      expect(showing()?.cues?.length).toBeGreaterThan(0);
    }, WAIT);
    const first = t.video.querySelector('track');
    hls().trigger(Hls.Events.ERROR, {
      type: Hls.ErrorTypes.MEDIA_ERROR,
      details: Hls.ErrorDetails.BUFFER_APPEND_ERROR,
      fatal: true,
      error: new Error('test: a fatal media error'),
    });
    const at = watched.position();
    await vi.waitFor(() => {
      expect(t.video.paused).toBe(false);
      expect(watched.position()).toBeGreaterThan(at + 0.5);
      // A new node (hls.js let the old one go with the element), shown again, with cues.
      expect(t.video.querySelector('track')).not.toBe(first);
      expect(showing()?.cues?.length).toBeGreaterThan(0);
    }, WAIT);
    expect(subtitleNodes()).toEqual([{ kind: 'subtitles', lang: 'ar', src: 'blob:', ready: 2 }]);
    expect(violations).toEqual([]);
    expect((await mock.counters()).streamStarts).toBe(1);
    await watched.release();
  });
});
