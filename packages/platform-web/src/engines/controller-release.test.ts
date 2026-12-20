// US-47 acceptance against the mock provider (PRD US-47 AC1–AC4, PLY-27; OD-14; DESIGN.md §5.2,
// §9, §9.1): the real controller, lease, route selector, both web engines and the real Lifecycle
// adapter, in a real Chromium, counted by QA-02's mock with its own suite. The mock counts every
// request on a stream's path whatever the answer (`streamRequests`), and keeps when its last
// stream answer closed (`lastStreamClosedAt`, on the same wall clock as the page's `Date.now()`),
// so "released within 2 s" is measured where the provider sees it, and "no request afterwards" is
// one number staying put: the page hidden (`visibilitychange`) on a live channel, the page left
// (`pagehide`) on a film, "Still watching?" unanswered, Back and the next item at once, and the
// watchdog after a pause the platform made. The fake clock's version of each, at every moment a
// stream can be in, is core/app/playback/release.test.ts.
import {
  createPlaybackController,
  createRouteSelector,
  createStreamLease,
  type PlaybackControllerDeps,
  type PlaybackControllerHandle,
  type PositionSnapshot,
} from '@salon/core/app';
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemSummary,
} from '@salon/core/domain';
import {
  writable,
  type DeviceInfo,
  type InputMode,
  type LogFields,
  type Logger,
  type PlayContext,
  type ReleaseReason,
  type StreamLease,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageVisibility, type PageVisibility } from '../lifecycle/test-support.ts';
import { createWebLifecycle, type WebLifecycle } from '../lifecycle/web-lifecycle.ts';
import { createHlsjsEngineFactory } from './hlsjs-factory.ts';
import { createHtml5EngineFactory } from './html5-engine.ts';
import {
  MockClient,
  assertAutoplayRefused,
  connectionsClosed,
  quietFor,
  realClock,
  testVideo,
  type MockCounters,
  type TestVideo,
} from './test-support.ts';

const mock = MockClient.of('release');
const WAIT = { timeout: 6_000, interval: 20 };
/** US-47 AC1. */
const RELEASE_BUDGET_MS = 2_000;
/** Longer than a live playlist's reload (its target duration, 2 s): hls.js would have asked by then. */
const QUIET_MS = 2_500;
const ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(5));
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

let ids = 97_100;

function contextOf(item: ItemSummary): PlayContext {
  return { accountId: ACCOUNT, item, itemKey: itemKeyOf(LIBRARY, item.kind, item.id) };
}

/** A live channel with a new id each time (hls.js, .m3u8). */
function channel(): PlayContext {
  ids += 1;
  const id = String(ids);
  return contextOf({ kind: 'live', id, name: 'Channel', title: 'Channel', categoryIds: ['1'] });
}

/** A film with a new id each time (html5, .mp4). */
function film(): PlayContext {
  ids += 1;
  const id = String(ids);
  const item: ItemSummary = {
    kind: 'movie',
    id,
    name: 'Film',
    title: 'Film',
    categoryIds: ['2'],
    container: 'mp4',
  };
  return contextOf(item);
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
let log: Logger;
/** What the observer heard: each release's reason, and a film's positions with their moment. */
let released: ReleaseReason[];
let positions: { readonly at: PositionSnapshot; readonly moment: string }[];

function logger(): Logger {
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      logged.push(fields === undefined ? { level, message } : { level, message, fields });
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}

/** The controller on this file's real engines, lease and Lifecycle; `extra` adds deps. */
function controller(extra: Partial<PlaybackControllerDeps> = {}): PlaybackControllerHandle {
  const engines = [
    createHtml5EngineFactory({ clock: realClock() }),
    createHlsjsEngineFactory({ clock: realClock() }),
  ];
  return createPlaybackController({
    clock: realClock(),
    log,
    resolver: {
      // What the Xtream adapter builds (03 §4.5), on the mock, with the placeholder account.
      resolvePlayback: (_account, target, prefs) => {
        const live = target.kind === 'live';
        const container = live ? prefs.liveFormat : (target.container ?? 'mp4');
        return Promise.resolve({
          url: mock.streamUrl(live ? 'live' : 'movie', target.id, container),
          mode: live ? 'live' : 'vod',
          container,
        });
      },
    },
    // US-43's selector over the desktop table: live to hls.js, films to html5.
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
    observer: {
      releasing: (_info, reason) => released.push(reason),
      position: (_ctx, at, moment) => positions.push({ at, moment }),
    },
    strict: true,
    ...extra,
  });
}

/**
 * Released, as the provider sees it: no answer open, and the last one closed within the budget of
 * `since` (the page's `Date.now()`; the mock's clock is the same wall clock). It may have closed
 * before (hls.js between two playlist reloads holds none). Then `QUIET_MS` with no stream request,
 * the page shown again included. Returns the counters at the end.
 */
async function releasedSince(since: number): Promise<MockCounters> {
  await connectionsClosed(mock, WAIT);
  const closed = await mock.counters();
  expect(closed.lastStreamClosedAt ?? since).toBeLessThan(since + RELEASE_BUDGET_MS);
  await quietFor(QUIET_MS);
  page.show();
  await quietFor(500);
  const after = await mock.counters();
  expect(after.streamRequests).toBe(closed.streamRequests);
  expect(after.lastStreamRequestAt).toBe(closed.lastStreamRequestAt);
  expect(pc.state.get()).toEqual({ s: 'idle' });
  expect(lease.holder.get()).toBeNull();
  expect(t.video.hasAttribute('src')).toBe(false);
  return after;
}

beforeEach(async () => {
  assertAutoplayRefused();
  await mock.reset();
  logged = [];
  released = [];
  positions = [];
  t = testVideo();
  log = logger();
  page = pageVisibility();
  page.set('visible');
  lifecycle = createWebLifecycle({ document, window, navigator, log });
  lease = createStreamLease({ log });
  pc = controller();
});

afterEach(async () => {
  await pc.stop('back');
  pc.dispose();
  lifecycle.dispose();
  page.restore();
  t.remove();
  await connectionsClosed(mock, WAIT);
  // Never a stream URL, the account, a token or the mock's address in a log line (rule 12).
  const text = JSON.stringify(logged);
  if (text.includes(mock.url) || /USER|PASS|127\.0\.0\.1|tok\d/.test(text)) {
    throw new Error('a log line holds the stream URL, the account, a token or the mock address');
  }
});

describe('AC1, AC4: the page hidden lets the stream go within 2 s; nothing is asked afterwards', () => {
  it('a live channel, the phone switching apps (visibilitychange): closed at the provider within 2 s; back, nothing until Play', async () => {
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    const hiddenAt = Date.now();
    page.hide();
    expect(pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    const quiet = await releasedSince(hiddenAt);
    expect(released).toEqual(['hidden']);
    // AC3: Play again asks for a fresh URL; never two streams, none refused.
    await pc.play(channel());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(await mock.counters()).toMatchObject({
      streamStarts: quiet.streamStarts + 1,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('a film, the page left (pagehide): its place kept before the release, closed within 2 s, nothing after', async () => {
    const ctx = film();
    await pc.play(ctx);
    await vi.waitFor(() => {
      expect(t.video.currentTime).toBeGreaterThan(0.5);
    }, WAIT);
    const leftAt = Date.now();
    page.pagehide();
    // Read before the release: where the film was, not 0.
    const kept = positions.slice(-1)[0];
    expect(kept?.moment).toBe('hidden');
    expect(kept?.at.current).toBeGreaterThan(0.5);
    const quiet = await releasedSince(leftAt);
    expect(released).toEqual(['hidden']);
    await pc.play(ctx);
    expect(await mock.counters()).toMatchObject({
      streamStarts: quiet.streamStarts + 1,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });
});

describe('AC2: "Still watching?" unanswered lets the stream go', () => {
  it('a live channel with no input: the question, then the release at its deadline; nothing after', async () => {
    pc.dispose();
    pc = controller({ timings: { liveIdleMs: 1_500, stillWatchingMs: 1_000 } });
    await pc.play(channel());
    await vi.waitFor(() => {
      expect(pc.stillWatching.get()).not.toBeNull();
    }, WAIT);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect((await mock.counters()).streamRefusals).toBe(0);
    await vi.waitFor(() => {
      expect(pc.stillWatching.get()).toBeNull();
    }, WAIT);
    const timedOutAt = Date.now();
    expect(released).toEqual(['idle-timeout']);
    await releasedSince(timedOutAt);
  });
});

describe('AC3: Back lets the stream go before the next item asks', () => {
  it('Back on a channel and a film at once: the channel closed at the provider before the film’s 302, none refused', async () => {
    await pc.play(channel());
    const back = pc.stop('back');
    const next = pc.play(film());
    await back;
    await next;
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { kind: 'movie' } } });
    // The mock refuses a 302 while another stream's answer is open (one connection, holdMs 0).
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
    expect(released).toEqual(['back']);
  });
});

describe('the watchdog: a page that says nothing (GA-4)', () => {
  it('a film the platform paused (a TV switching input): released as hidden after the quiet time, nothing after', async () => {
    pc.dispose();
    pc = controller({ timings: { watchdogMs: 1_000 } });
    await pc.play(film());
    // Not through the controller: the platform paused the picture.
    t.video.pause();
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    }, WAIT);
    const pausedAt = Date.now();
    await vi.waitFor(() => {
      expect(released).toEqual(['hidden']);
    }, WAIT);
    expect(logged.map((l) => l.message)).toContain('playback: watchdog');
    await releasedSince(pausedAt + 1_000);
  });
});
