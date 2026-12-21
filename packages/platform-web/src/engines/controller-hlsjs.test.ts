// The PlaybackController driving the hlsjs engine (PLY-01d; core/app/playback/DESIGN.md §5.3,
// §6.3): the real controller, lease, route selector and the desktop Chromium capability table, with
// both web engines, in a real Chromium against QA-02's mock provider. What the engine's own
// contract test can't show: live resolved in the default live format (.m3u8) and routed to hls.js,
// films still to html5, the muted start on live, the release between engines counted by the mock,
// the HTTP status hls.js sees reaching the classifier, (PLY-01e) the release when the page is
// hidden or frozen, through the real Lifecycle adapter, and (PLY-01f) the track preferences on
// hls.js's renditions: French audio picked, Arabic subtitles on for another language, the
// category hint when the playlist names no language, all on the same stream; (US-44b) the Audio
// menu's pick on the synthetic media's two renditions, switched on the same stream, remembered for
// the item and chosen again over the order on its next play; (PLY-01b) recovery from a stall and
// a drop: the old stream let go, the original URL asked again for a fresh token, one stream at a
// time, and Stop during it asks nothing more; (US-20) a burst of zaps on a channel list: the banner
// at each press, and only the last channel asked, after the settle delay, one stream at a time;
// (US-24) live auto-reconnect: a zap during a reconnect try lets that try's stream go before the
// next channel's 302 and the old channel is asked no more, and a channel that stays down ends in
// one message after three tries, from which Next channel plays the next one.
import {
  chooseTrack,
  createFailureClassifier,
  createPlaybackController,
  createRouteSelector,
  createStreamLease,
  createTrackPolicy,
  type PlaybackControllerDeps,
  type PlaybackControllerHandle,
} from '@salon/core/app';
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemKey,
  type ItemPrefs,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import {
  writable,
  type DeviceInfo,
  type InputMode,
  type LogFields,
  type Logger,
  type PlaybackPrefs,
  type PlayContext,
  type StreamLease,
} from '@salon/core/ports';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageVisibility, type PageVisibility } from '../lifecycle/test-support.ts';
import { createWebLifecycle, type WebLifecycle } from '../lifecycle/web-lifecycle.ts';
import { createHlsjsEngineFactory } from './hlsjs-factory.ts';
import { createHtml5EngineFactory } from './html5-engine.ts';
import {
  MockClient,
  assertAutoplayRefused,
  assertNoViolation,
  connectionsClosed,
  quietFor,
  realClock,
  testVideo,
  watchAppMediaPolicy,
  type MockRequest,
  type TestVideo,
} from './test-support.ts';

const mock = MockClient.of('hlsjs-controller');
const WAIT = { timeout: 6_000, interval: 20 };
const ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(9));
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

const DEVICE: DeviceInfo = {
  family: 'desktop-chromium',
  engine: { name: 'chromium', major: 120 },
  uiModeHint: 'desktop',
  screen: { w: 1920, h: 1080, dpr: 1 },
  secureContext: false,
  userAgent: 'test',
  canPlayType: (mime) => document.createElement('video').canPlayType(mime),
};

let ids = 95_100;

function contextOf(item: ItemSummary): PlayContext {
  return { accountId: ACCOUNT, item, itemKey: itemKeyOf(LIBRARY, item.kind, item.id) };
}

/** A live channel with a new id each time: no container, the live format decides. */
function channel(langHint?: readonly LangTag[]): PlayContext {
  ids += 1;
  const ctx = contextOf({
    kind: 'live',
    id: String(ids),
    name: 'Channel',
    title: 'Channel',
    categoryIds: ['1'],
  });
  return langHint === undefined ? ctx : { ...ctx, langHint };
}

/** A film with a new id each time. */
function film(): PlayContext {
  ids += 1;
  return contextOf({
    kind: 'movie',
    id: String(ids),
    name: 'Film',
    title: 'Film',
    categoryIds: ['2'],
    container: 'mp4',
  });
}

/** Six channels as Live TV hands them over: one list, its own array, the context at `index`. */
function zapList(index: number): PlayContext {
  const entries = Array.from({ length: 6 }, () => {
    const { item, itemKey } = channel();
    return { item, itemKey };
  });
  const entry = entries[index];
  if (entry === undefined) throw new Error('no such entry');
  return {
    accountId: ACCOUNT,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId: 'category:1', entries, index },
  };
}

/** Its master playlist's answer waits 10 s for the body: the channel stays `starting`. */
async function held(ctx: PlayContext): Promise<PlayContext> {
  await mock.use({
    scenario: 'ok',
    options: { route: 'stream', params: { file: `${ctx.item.id}.m3u8` }, bodyLatencyMs: 10_000 },
  });
  return ctx;
}

interface Logged {
  readonly level: string;
  readonly message: string;
  readonly fields?: LogFields;
}

let t: TestVideo;
let lease: StreamLease;
let pc: PlaybackControllerHandle;
let logged: Logged[];
let page: PageVisibility;
let lifecycle: WebLifecycle;
let asked: PlaybackPrefs[];
let holders: string[];
let log: Logger;

function logger(): Logger {
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      logged.push(fields === undefined ? { level, message } : { level, message, fields });
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}

/** The 302 answers: the requests to a stream's original URL (its `/play/` answers name a token). */
const redirects = (requests: readonly MockRequest[]): MockRequest[] =>
  requests.filter((r) => r.params['kind'] !== undefined);

/** The files asked on `/play/` (playlists, segments, cues): the stream's own requests. */
const playedFiles = (requests: readonly MockRequest[]): string[] =>
  requests.flatMap((r) => (r.params['file'] === undefined ? [] : [r.params['file']]));

/**
 * The controller on the real engines, lease and Lifecycle of this file, with the placeholder
 * account. `extra` adds deps (PLY-01f: the track policy).
 */
function controller(extra: Partial<PlaybackControllerDeps> = {}): PlaybackControllerHandle {
  const engines = [
    createHtml5EngineFactory({ clock: realClock() }),
    createHlsjsEngineFactory({ clock: realClock() }),
  ];
  return createPlaybackController({
    clock: realClock(),
    log,
    resolver: {
      // What the Xtream adapter builds (03 §4.5; core/sources/xtream/playback.ts), on the mock,
      // with the placeholder account: live in the format of `prefs.liveFormat`.
      resolvePlayback: (_account, target, prefs) => {
        asked.push(prefs);
        const live = target.kind === 'live';
        const container = live ? prefs.liveFormat : (target.container ?? 'mp4');
        return Promise.resolve({
          url: mock.streamUrl(live ? 'live' : 'movie', target.id, container),
          mode: live ? 'live' : 'vod',
          container,
        });
      },
    },
    // US-43's selector over the desktop table: live to hls.js (Chromium's native HLS answer
    // promotes nothing), films to html5.
    routes: createRouteSelector({
      device: DEVICE,
      profile: capabilityProfileFor(DEVICE),
      dataVersion: CAPABILITY_TABLE.dataVersion,
      engines,
      clock: realClock(),
      log,
    }),
    profile: capabilityProfileFor(DEVICE),
    device: DEVICE,
    engines,
    host: t.host,
    external: { options: () => [], open: () => Promise.resolve('failed') },
    lifecycle,
    input: { mode: writable<InputMode>('keys'), subscribe: () => () => undefined },
    lease,
    strict: true,
    ...extra,
  });
}

/** Every CSP violation of the current test, as `<directive> <blocked URI>`. */
const violations: string[] = [];
let stopWatching: () => void = () => undefined;

beforeAll(() => {
  // The app's worker and media policies (03 §7.3): hls.js's worker, the subtitles the track policy
  // turns on and the films on html5 all play under them (BUG-CSP-VTT-1).
  stopWatching = watchAppMediaPolicy(violations);
});

afterAll(() => {
  stopWatching();
});

beforeEach(async () => {
  assertAutoplayRefused();
  await mock.reset();
  logged = [];
  asked = [];
  holders = [];
  t = testVideo();
  log = logger();
  // The real Lifecycle adapter (PLY-01e) on the real document, its visibility overridden.
  page = pageVisibility();
  page.set('visible');
  lifecycle = createWebLifecycle({ document, window, navigator, log });
  lease = createStreamLease({ log });
  lease.holder.subscribe((holder) => {
    if (holder !== null) holders.push(holder.engine ?? holder.via);
  });
  pc = controller();
});

afterEach(async () => {
  await pc.stop('back');
  pc.dispose();
  lifecycle.dispose();
  page.restore();
  t.remove();
  await connectionsClosed(mock, WAIT);
  // Never a stream URL, the account or the mock's address in a log line (AGENTS.md rule 12).
  const text = JSON.stringify(logged);
  if (text.includes(mock.url) || /USER|PASS|127\.0\.0\.1|tok\d/.test(text)) {
    throw new Error('a log line holds the stream URL, the account, a token or the mock address');
  }
  // Any CSP violation fails the test that caused it (AGENTS.md rule 11).
  assertNoViolation(violations);
});

describe('live goes to hls.js in .m3u8, films stay with html5', () => {
  it('a channel reaches playing, muted, through one 302 in .m3u8 on the hlsjs route', async () => {
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'playing', muted: true, paused: false });
    expect(t.video.muted).toBe(true);
    expect(t.video.paused).toBe(false);
    expect(asked).toEqual([{ liveFormat: 'm3u8' }]);
    expect(lease.holder.get()).toMatchObject({ via: 'direct', engine: 'hlsjs' });
    const { counters, requests } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0, badTokens: 0 });
    const asks = redirects(requests);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.params).toMatchObject({ kind: 'live', ext: 'm3u8' });
    expect(logged.map((l) => l.message)).toContain('playback: muted start');
  });

  it('unmute() gives the sound back on the same stream', async () => {
    await pc.play(channel());
    pc.unmute();
    expect(pc.state.get()).toMatchObject({ s: 'playing', muted: false });
    expect(t.video.muted).toBe(false);
    expect((await mock.counters()).streamStarts).toBe(1);
  });

  it('the tracks of the live stream reach the state: fr and ar audio, ar subtitles', async () => {
    await pc.play(channel());
    await vi.waitFor(() => {
      const tracks = pc.tracks.get();
      expect(tracks.audio.map((a) => [a.lang, a.label])).toEqual([
        ['fr', 'Français'],
        ['ar', 'العربية'],
      ]);
      expect(tracks.text.map((s) => s.lang)).toEqual(['ar']);
      expect(tracks.audioId).toBe('audio-0');
    }, WAIT);
  });
});

describe('one connection: the lease releases before the next start (ADR-0005 §1)', () => {
  it('live, a film, live again: hlsjs, html5, hlsjs, one stream at a time, none refused', async () => {
    await pc.play(channel());
    await pc.play(film());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(holders).toEqual(['hlsjs', 'html5', 'hlsjs']);
    expect(await mock.counters()).toMatchObject({
      streamStarts: 3,
      streamRefusals: 0,
      badTokens: 0,
      maxActiveStreams: 1,
    });
  });

  it('a new channel while the last one is still starting: never two streams, none refused', async () => {
    // The next 302 answers after 200 ms: the mock sees the aborted answer close a moment after
    // the client closed it, as any server does (see hlsjs-engine.test.ts, `answeredLate`).
    const next = channel();
    await mock.use({
      scenario: 'ok',
      options: { route: 'stream', params: { id: next.item.id }, latencyMs: 200 },
    });
    const first = pc.play(await held(channel()));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await pc.play(next);
    await first;
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: next.item.id } } });
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('stop() mid-start lets the stream go: idle, the lease free, no request after it', async () => {
    const starting = pc.play(await held(channel()));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await pc.stop('back');
    await starting;
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(lease.holder.get()).toBeNull();
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed(mock, WAIT);
    const before = (await mock.state()).requests.length;
    await quietFor(2_500);
    expect((await mock.state()).requests).toHaveLength(before);
  });

  it('stop() while playing: no playlist reload after it', async () => {
    await pc.play(channel());
    await pc.stop('back');
    expect(lease.holder.get()).toBeNull();
    // What was asked before the stop has reached the mock and closed: only then is it all counted.
    await connectionsClosed(mock, WAIT);
    const before = (await mock.state()).requests.length;
    await quietFor(2_500);
    expect((await mock.state()).requests).toHaveLength(before);
  });
});

describe('zapping: a burst tunes only its last channel (US-20 AC1, AC3, AC4)', () => {
  it('five presses from the fourth channel: the banner follows each at once, one 302 for the last, 400 ms after it', async () => {
    const start = zapList(3);
    const entries = start.zapList?.entries ?? [];
    await pc.play(start);
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: start.itemKey } });
    const before = await mock.state();
    expect(redirects(before.requests).map((r) => r.params['id'])).toEqual([start.item.id]);

    // The stream starts the controller observes: when each `starting` is written.
    const starts: { readonly id: string; readonly at: number }[] = [];
    const stopStarts = pc.state.subscribe((state) => {
      if (state.s === 'starting') starts.push({ id: state.ctx.item.id, at: performance.now() });
    });
    // A burst: 4 → 5 → 0 → 1 → 2 (it wraps at the end), the banner set within each press.
    const shown: string[] = [];
    for (let press = 1; press <= 5; press += 1) {
      pc.zap(1);
      shown.push(pc.banner.get()?.itemKey ?? '');
    }
    const lastPress = performance.now();
    expect(shown).toEqual([4, 5, 0, 1, 2].map((i) => entries[i]?.itemKey));
    // The channel watched plays on through the settle delay: nothing asked yet.
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: start.itemKey } });

    const target = entries[2];
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: target?.itemKey } });
    }, WAIT);
    stopStarts();
    // Only the target was started (a muted start may write `starting` again for the same one).
    expect(new Set(starts.map((s) => s.id))).toEqual(new Set([target?.item.id]));
    // Timers never run early; a little slack for the clock's own rounding.
    expect((starts[0]?.at ?? 0) - lastPress).toBeGreaterThanOrEqual(395);
    const after = await mock.state();
    expect(redirects(after.requests).map((r) => r.params['id'])).toEqual([
      start.item.id,
      target?.item.id,
    ]);
    expect(after.counters).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
    expect(holders).toEqual(['hlsjs', 'hlsjs']);
  });

  it('a burst down from the first channel wraps to the end and tunes the last press only', async () => {
    const start = zapList(0);
    const entries = start.zapList?.entries ?? [];
    await pc.play(start);
    for (let press = 1; press <= 5; press += 1) pc.zap(-1);
    // 0 → 5 → 4 → 3 → 2 → 1.
    const target = entries[1];
    expect(pc.banner.get()).toMatchObject({ itemKey: target?.itemKey, title: 'Channel' });
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: target?.itemKey } });
    }, WAIT);
    const { counters, requests } = await mock.state();
    expect(redirects(requests).map((r) => r.params['id'])).toEqual([
      start.item.id,
      target?.item.id,
    ]);
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 0, maxActiveStreams: 1 });
  });
});

describe('failures: the status hls.js sees reaches the classifier, no retry against the provider', () => {
  it('a 404 at the 302 is TITLE_REMOVED', async () => {
    await mock.use({ reply: { status: 404 }, options: { route: 'stream', times: 1 } });
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'TITLE_REMOVED', httpStatus: 404 },
    });
    expect(redirects((await mock.state()).requests)).toHaveLength(1);
  });

  it('a 503 at the 302 is PROVIDER_DOWN', async () => {
    await mock.use({ reply: { status: 503 }, options: { route: 'stream' } });
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'PROVIDER_DOWN', httpStatus: 503 },
    });
  });

  it('the provider refusing the next stream (its slot still held) is STREAM_FAILED with its 403', async () => {
    await mock.configure({ holdMs: 3_000 });
    await pc.play(channel());
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'STREAM_FAILED', httpStatus: 403 },
    });
    expect(await mock.counters()).toMatchObject({ streamStarts: 1, streamRefusals: 1 });
  });

  it('the same with the account Active (03 §6.3): ACCOUNT_BUSY by its 403, one retry, then it plays once the slot is free', async () => {
    await mock.configure({ holdMs: 1_500 });
    pc.dispose();
    pc = controller({
      classify: createFailureClassifier({
        online: lifecycle.online,
        check: () => Promise.resolve({ state: 'active' as const }),
      }),
      timings: { busyRetryMs: 2_000 },
    });
    await pc.play(channel());
    const next = channel();
    await pc.play(next);
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: next.itemKey } });
    // hls.js sees the refusal, so it is a busy account's; html5 can't (BUG-PLY-13).
    expect(
      logged.find((l) => l.message === 'playback: account busy, one retry')?.fields,
    ).toMatchObject({ afterMs: 2_000 });
    expect(await mock.counters()).toMatchObject({ streamStarts: 2, streamRefusals: 1 });
  }, 15_000);

  it('a stream chain with no CORS header is STREAM_FAILED, asked once, nothing after', async () => {
    await mock.configure({ cors: 'off' });
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(lease.holder.get()).toBeNull();
    const { requests } = await mock.state();
    expect(requests).toHaveLength(1);
    await quietFor(300);
    expect((await mock.state()).requests).toHaveLength(1);
  });
});

describe('recovery on hls.js (PLY-01b; US-24 AC1, AC3, AC4)', () => {
  // Shorter than the PRD's 8 s and 1, 2, 4 s, so a test sees all of it; the order is the same.
  const FAST = { stallLiveMs: 500, recoveryWaitsMs: [300, 600, 1_200] };
  const RECOVERS = { timeout: 25_000, interval: 50 };

  beforeEach(() => {
    pc.dispose();
    pc = controller({ timings: FAST });
  });

  /** The token of the one stream the mock has seen so far. */
  async function onlyToken(): Promise<string> {
    const { streams } = await mock.state();
    expect(streams).toHaveLength(1);
    const token = streams[0]?.token;
    if (token === undefined) throw new Error('no stream');
    return token;
  }

  const causes = (): unknown[] =>
    logged.filter((l) => l.message === 'playback: recovering').map((l) => l.fields?.['cause']);

  /** After a recovery: a second 302 with its own token, one stream at a time, none refused. */
  async function recoveredWithANewToken(first: string): Promise<void> {
    const { counters, streams, requests } = await mock.state();
    expect(redirects(requests)).toHaveLength(2);
    expect(streams.map((s) => s.token)).toHaveLength(2);
    expect(streams[1]?.token).not.toBe(first);
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 0, maxActiveStreams: 1 });
    // The new token's playlists and segments were asked: it plays from the fresh URL.
    const second = streams[1]?.token ?? '';
    expect(requests.some((r) => r.params['token'] === second && r.status === 200)).toBe(true);
  }

  it('a stall (the old token’s requests hang): released, the original URL again, a new token, playing', async () => {
    await pc.play(channel());
    const first = await onlyToken();
    await mock.use({
      scenario: 'timeout',
      options: { route: 'stream', params: { token: first } },
    });
    await vi.waitFor(() => {
      expect(logged.map((l) => l.message)).toContain('playback: recovered');
    }, RECOVERS);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(causes()).toEqual(['stall']);
    expect(asked).toHaveLength(2);
    await recoveredWithANewToken(first);
  }, 30_000);

  it('a drop (the old token’s connections fail): recovered the same way, one stream at a time', async () => {
    await pc.play(channel());
    const first = await onlyToken();
    await mock.use({
      scenario: 'unreachable',
      options: { route: 'stream', params: { token: first } },
    });
    await vi.waitFor(() => {
      expect(logged.map((l) => l.message)).toContain('playback: recovered');
    }, RECOVERS);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    // hls.js gives a dropped reload up (an error), or the buffer runs dry first (a stall).
    expect(causes()).toHaveLength(1);
    expect(['stall', 'error']).toContain(causes()[0]);
    await recoveredWithANewToken(first);
  }, 30_000);

  it('Stop while it waits for a try: idle, the lease free, no 302 and no request after', async () => {
    pc.dispose();
    pc = controller({ timings: { ...FAST, recoveryWaitsMs: [2_000, 2_000, 2_000] } });
    await pc.play(channel());
    const first = await onlyToken();
    await mock.use({
      scenario: 'unreachable',
      options: { route: 'stream', params: { token: first } },
    });
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    }, RECOVERS);
    await pc.stop('back');
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(lease.holder.get()).toBeNull();
    await connectionsClosed(mock, WAIT);
    const before = (await mock.state()).requests.length;
    await quietFor(2_500);
    const { requests } = await mock.state();
    expect(requests).toHaveLength(before);
    expect(redirects(requests)).toHaveLength(1);
  }, 30_000);
});

describe('live auto-reconnect, cancelled by a zap (US-24 AC1–AC3; DESIGN.md §7.1, §8.2)', () => {
  // Shorter than the PRD's 8 s and 1, 2, 4 s, so a test sees all of it; the order is the same.
  const FAST = { stallLiveMs: 500, recoveryWaitsMs: [300, 600, 1_200] };
  const RECOVERS = { timeout: 25_000, interval: 50 };

  /** How many times recovery started. */
  const recoveries = (): number =>
    logged.filter((l) => l.message === 'playback: recovering').length;

  const playingNow = (entry: { readonly itemKey: ItemKey } | undefined): void => {
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: entry?.itemKey } });
  };

  it('a stalled channel: Up during a reconnect try lets that try’s stream go before the next channel’s 302; the old one is asked no more', async () => {
    pc.dispose();
    pc = controller({ timings: FAST });
    const start = zapList(0);
    const next = start.zapList?.entries[1];
    await pc.play(start);
    const first = (await mock.state()).streams[0]?.token ?? '';
    // Every new start of the channel waits 10 s for its master playlist: a try loads with its
    // connection open. Then the line stalls: the playing token's requests hang.
    await mock.use({
      scenario: 'ok',
      options: {
        route: 'stream',
        params: { file: `${start.item.id}.m3u8` },
        bodyLatencyMs: 10_000,
      },
    });
    await mock.use({ scenario: 'timeout', options: { route: 'stream', params: { token: first } } });
    await vi.waitFor(async () => {
      expect(pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
      const { streams } = await mock.state();
      expect(streams.map((s) => s.open)).toEqual([0, 1]);
    }, RECOVERS);

    pc.zap(1);
    // At once (AC3): the try is let go, nothing is held through the settle delay.
    expect(pc.state.get()).toMatchObject({ s: 'releasing', reason: 'zap' });
    expect(pc.banner.get()).toMatchObject({ itemKey: next?.itemKey });
    await vi.waitFor(() => {
      playingNow(next);
    }, WAIT);
    // Longer than the old channel's next wait (600 ms) and a try: none comes.
    await quietFor(2_000);
    playingNow(next);
    const { counters, requests, streams } = await mock.state();
    const asked = redirects(requests);
    expect(asked.map((r) => r.params['id'])).toEqual([start.item.id, start.item.id, next?.item.id]);
    // The try's connection closed before the next 302: the one connection was free (none
    // refused), and the try's token was asked nothing after it.
    expect(counters).toMatchObject({ streamStarts: 3, streamRefusals: 0, maxActiveStreams: 1 });
    const nextAt = asked[2]?.seq ?? 0;
    const tryToken = streams[1]?.token;
    expect(requests.filter((r) => r.params['token'] === tryToken && r.seq > nextAt)).toEqual([]);
    expect(recoveries()).toBe(1);
    expect(holders).toEqual(['hlsjs', 'hlsjs', 'hlsjs']);
  }, 40_000);

  it('a channel that stays down: three tries, then “This channel isn’t playing” (not a busy account); Next channel plays the next one', async () => {
    pc.dispose();
    // The root's classifier (apps/web): 03 §6.3 with an account check, here Active.
    pc = controller({
      timings: FAST,
      classify: createFailureClassifier({
        online: lifecycle.online,
        check: () => Promise.resolve({ state: 'active' as const }),
      }),
    });
    const start = zapList(0);
    const next = start.zapList?.entries[1];
    await pc.play(start);
    const first = (await mock.state()).streams[0]?.token ?? '';
    // The channel goes down at the provider: its stream drops, and so does every new 302 for it.
    await mock.use({
      scenario: 'unreachable',
      options: { route: 'stream', params: { id: start.item.id } },
    });
    await mock.use({
      scenario: 'unreachable',
      options: { route: 'stream', params: { token: first } },
    });
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'failed', ctx: { itemKey: start.itemKey } });
    }, RECOVERS);
    // After the first frame and three tries: STREAM_FAILED, the words "This channel isn’t
    // playing" with Try again, Next channel and Back (05 §4.14.2), not ACCOUNT_BUSY.
    expect(pc.state.get()).toMatchObject({ error: { code: 'STREAM_FAILED', op: 'play' } });
    expect(
      logged.filter((l) => l.message === 'playback: recovery try failed').map((l) => l.fields),
    ).toEqual([1, 2, 3].map((n) => ({ kind: 'live', id: start.item.id, try: n })));
    // AC2: no more tries by itself.
    await quietFor(1_500);
    const down = await mock.state();
    const downIds = Array.from({ length: 4 }, () => start.item.id);
    expect(redirects(down.requests).map((r) => r.params['id'])).toEqual(downIds);

    pc.zap(1);
    await vi.waitFor(() => {
      playingNow(next);
    }, WAIT);
    const { counters, requests } = await mock.state();
    expect(redirects(requests).map((r) => r.params['id'])).toEqual([...downIds, next?.item.id]);
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 0, maxActiveStreams: 1 });
  }, 40_000);
});

describe('the page hidden lets the stream go (PLY-01e; US-47 AC1, AC4)', () => {
  it('hidden mid-channel: hls.js stops within 2 s, the lease is free, no playlist or segment after', async () => {
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    const hiddenAt = performance.now();
    page.hide();
    expect(pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    await connectionsClosed(mock, WAIT);
    await vi.waitFor(() => {
      expect(pc.state.get()).toEqual({ s: 'idle' });
    }, WAIT);
    expect(performance.now() - hiddenAt).toBeLessThan(2_000);
    expect(lease.holder.get()).toBeNull();
    expect(t.video.hasAttribute('src')).toBe(false);
    const asked = (await mock.state()).requests.length;
    // Live playlists reload every target duration (2 s): longer than that, nothing.
    await quietFor(2_500);
    expect((await mock.state()).requests).toHaveLength(asked);
    page.show();
    await quietFor(500);
    expect((await mock.state()).requests).toHaveLength(asked);
    expect(pc.state.get()).toEqual({ s: 'idle' });
  });

  it('frozen (the Page Lifecycle freeze) lets it go the same way', async () => {
    await pc.play(channel());
    page.dispatch('freeze');
    expect(pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    await connectionsClosed(mock, WAIT);
    await vi.waitFor(() => {
      expect(pc.state.get()).toEqual({ s: 'idle' });
    }, WAIT);
    expect(lease.holder.get()).toBeNull();
    const asked = (await mock.state()).requests.length;
    page.dispatch('resume');
    await quietFor(2_500);
    expect((await mock.state()).requests).toHaveLength(asked);
  });
});

/**
 * A master playlist over the synthetic media (QA-02's `hls/` playlists), with renditions written
 * here: languages and names only, no content. `audio` and `subtitles` are the EXT-X-MEDIA
 * attributes after TYPE and GROUP-ID.
 */
function master(audio: readonly string[], subtitles: readonly string[]): string {
  return [
    '#EXTM3U',
    '#EXT-X-VERSION:4',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    ...audio.map((a) => `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",${a},CHANNELS="1"`),
    ...subtitles.map((s) => `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",${s},FORCED=NO`),
    '#EXT-X-STREAM-INF:BANDWIDTH=200000,CODECS="avc1.42c01e,mp4a.40.2",RESOLUTION=320x180,' +
      'FRAME-RATE=25.000,AUDIO="aud",SUBTITLES="subs"',
    'hls/video.m3u8',
    '',
  ].join('\n');
}

/** One EXT-X-MEDIA's attributes; `lang` null leaves LANGUAGE out, as many panels do. */
const rendition = (name: string, lang: string | null, uri: string, on: boolean): string =>
  [
    `NAME="${name}"`,
    ...(lang === null ? [] : [`LANGUAGE="${lang}"`]),
    `DEFAULT=${on ? 'YES' : 'NO'}`,
    'AUTOSELECT=YES',
    `URI="${uri}"`,
  ].join(',');

/** The channel's `/play/` master answers `playlist` (the media playlists stay the mock's own). */
async function serving(ctx: PlayContext, playlist: string): Promise<PlayContext> {
  await mock.use({
    reply: { status: 200, body: playlist, contentType: 'application/vnd.apple.mpegurl' },
    options: { route: 'stream', params: { file: `${ctx.item.id}.m3u8` } },
  });
  return ctx;
}

describe('track preferences on hls.js (PLY-01f; ADR-0019 §6, US-44 AC4–AC7)', () => {
  const showing = (): TextTrack | undefined =>
    [...t.video.textTracks].find((track) => track.mode === 'showing');

  beforeEach(() => {
    // The same controller with the policy and the household's defaults: FR → AR → EN audio,
    // AR → FR → EN subtitles for another language (no memory: nothing is remembered here).
    pc.dispose();
    pc = controller({ tracks: createTrackPolicy({ log, clock: realClock() }) });
  });

  it('French audio is picked over the default Arabic rendition, on the same stream; subtitles stay off', async () => {
    const ctx = await serving(
      channel(),
      master(
        [
          rendition('العربية', 'ar', 'hls/audio-ar.m3u8', true),
          rendition('Français', 'fr', 'hls/audio-fr.m3u8', false),
        ],
        [rendition('العربية', 'ar', 'hls/subs-ar.m3u8', false)],
      ),
    );
    await pc.play(ctx);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    await vi.waitFor(async () => {
      const tracks = pc.tracks.get();
      expect(tracks).toMatchObject({
        audioId: 'audio-1',
        audioBy: 'auto',
        textId: null,
        textBy: 'auto',
      });
      // hls.js plays it: the engine reports the French rendition as the one playing.
      expect(tracks.audio.find((a) => a.isDefault === true)?.trackLang).toBe('fr');
      const files = playedFiles((await mock.state()).requests);
      expect(files).toContain('hls/audio-fr.m3u8');
      expect(files.some((f) => f.startsWith('hls/audio-fr-'))).toBe(true);
    }, WAIT);
    expect(showing()).toBeUndefined();
    // A switch, never a reload: one 302, one stream.
    const { counters, requests } = await mock.state();
    expect(redirects(requests)).toHaveLength(1);
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0, maxActiveStreams: 1 });
  });

  it('Arabic subtitles turn on when the audio is another language, before French ones', async () => {
    const ctx = await serving(
      channel(),
      master(
        [rendition('Türkçe', 'tr', 'hls/audio-fr.m3u8', true)],
        [
          rendition('Français', 'fr', 'hls/subs-ar.m3u8', false),
          rendition('العربية', 'ar', 'hls/subs-ar.m3u8', false),
        ],
      ),
    );
    await pc.play(ctx);
    await vi.waitFor(async () => {
      const tracks = pc.tracks.get();
      // No audio in FR → AR → EN: hls.js's stays; Turkish is another language.
      expect(tracks).toMatchObject({
        audioId: 'audio-0',
        audioBy: 'engine',
        textId: 'text-1',
        textBy: 'auto',
      });
      expect(tracks.text.find((s) => s.isDefault === true)?.trackLang).toBe('ar');
      const files = playedFiles((await mock.state()).requests);
      expect(files.some((f) => f.startsWith('hls/subs-ar-'))).toBe(true);
      expect(showing()?.language).toBe('ar');
    }, WAIT);
    expect(redirects((await mock.state()).requests)).toHaveLength(1);
  });

  it('with no language in the playlist, the category decides: Sub turns subtitles on, FR keeps them off', async () => {
    const plain = master(
      [rendition('Audio 1', null, 'hls/audio-fr.m3u8', true)],
      [rendition('Subtitles 1', null, 'hls/subs-ar.m3u8', false)],
    );
    await pc.play(await serving(channel(['sub']), plain));
    await vi.waitFor(() => {
      expect(pc.tracks.get()).toMatchObject({ textId: 'text-0', textBy: 'auto' });
      expect(showing()).toBeDefined();
    }, WAIT);
    expect(pc.tracks.get().text[0]).not.toHaveProperty('lang');

    await pc.play(await serving(channel(['fr']), plain));
    await vi.waitFor(() => {
      expect(pc.tracks.get()).toMatchObject({ textId: null, textBy: 'auto' });
      expect(pc.tracks.get().text).toHaveLength(1);
    }, WAIT);
    expect(showing()).toBeUndefined();
    expect(await mock.counters()).toMatchObject({ streamStarts: 2, maxActiveStreams: 1 });
  });
});

describe('the Audio menu on the synthetic media’s two renditions (US-44b; US-44 AC1, AC7)', () => {
  /** What salon-library keeps of an item's choices (CORE-11b), here in memory. */
  let saved: Map<ItemKey, ItemPrefs>;

  /** The track policy with the household's defaults, remembering into `saved`. */
  const remembering = () =>
    createTrackPolicy({
      log,
      clock: realClock(),
      memory: {
        itemPrefs: (key) => Promise.resolve(saved.get(key)),
        setItemPrefs: (prefs) => {
          saved.set(prefs.itemKey, prefs);
          return Promise.resolve();
        },
      },
    });

  beforeEach(() => {
    saved = new Map();
    pc.dispose();
    pc = controller({ tracks: remembering() });
  });

  it('a pick plays the Arabic rendition on the same stream, is the user’s, and wins over the order on the next play', async () => {
    const ctx = channel();
    await pc.play(ctx);
    // `master.m3u8`: Français (DEFAULT) then العربية. French is first in the order: automatic.
    await vi.waitFor(() => {
      const tracks = pc.tracks.get();
      expect(tracks.audio.map((a) => a.trackLang)).toEqual(['fr', 'ar']);
      expect(tracks).toMatchObject({ audioId: 'audio-0', audioBy: 'auto' });
    }, WAIT);
    const arabic = pc.tracks.get().audio[1];
    if (arabic === undefined) throw new Error('no Arabic rendition');

    // What the menu does with the option the user chose (track-menu.tsx → PlayerModel.chooseTrack).
    chooseTrack(pc, arabic);
    expect(pc.tracks.get()).toMatchObject({ audioId: 'audio-1', audioBy: 'user' });
    await vi.waitFor(async () => {
      // hls.js plays it: the engine reports the Arabic rendition, and its segments are asked.
      expect(pc.tracks.get().audio.find((a) => a.isDefault === true)?.trackLang).toBe('ar');
      const files = playedFiles((await mock.state()).requests);
      expect(files).toContain('hls/audio-ar.m3u8');
      expect(files.some((f) => f.startsWith('hls/audio-ar-'))).toBe(true);
      // Remembered for the item: its place, language and name, never a URL.
      expect(saved.get(ctx.itemKey)?.audioTrack).toEqual({
        index: 1,
        lang: 'ar',
        label: 'العربية',
      });
    }, WAIT);
    // A switch, never a reload: one 302, one stream.
    expect(redirects((await mock.state()).requests)).toHaveLength(1);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });

    // The next play of the same channel, by a new controller and policy (a reload of the app):
    // the remembered Arabic rendition wins over French, credited to the user, with no menu.
    await pc.stop('back');
    pc.dispose();
    pc = controller({ tracks: remembering() });
    await pc.play(ctx);
    await vi.waitFor(() => {
      expect(pc.tracks.get()).toMatchObject({ audioId: 'audio-1', audioBy: 'user' });
      expect(pc.tracks.get().audio.find((a) => a.isDefault === true)?.trackLang).toBe('ar');
    }, WAIT);
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });
});
