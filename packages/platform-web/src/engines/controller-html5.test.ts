// The PlaybackController driving the html5 engine (PLY-01c; core/app/playback/DESIGN.md §5.3,
// §6.3): the real controller, lease, route selector and engine, in a real Chromium against QA-02's
// mock provider. What the engine's own contract test can't show: the controller's muted start after
// Chromium refuses autoplay with sound, its release before the next start, counted by the mock, and
// (PLY-01e) the release when the page is hidden, through the real Lifecycle adapter, and (PLY-01b)
// the long-pause reload (a fresh 302 at the paused position) and the one retry of a start the
// provider refused while the last film's slot was still held, and (BUG-PLY-13) a film that never
// plays, on an Active account: "isn't playing", never "in use", and (BUG-SEEK-1) the far seek: a
// fresh 302 at the place, under the lease, on a provider whose tokens are short-lived or that counts
// every request as a connection, (US-46) a film whose line stalls recovering at its place with a
// fresh token, and Back during a recovery asking nothing more, and (PLY-07a) subtitles from outside
// the stream: their cues active at their time on the element, the offset applied, back on a reload
// of the same film, and (CORE-20) a copy that this browser can't draw, or that hangs: its account's
// next copy follows, one stream at a time. Every film plays in html5 here (the desktop table sends a raw .ts film to
// copy-link first).
import {
  OUTSIDE_TEXT_ID,
  createFailureClassifier,
  createOtherSources,
  createPlaybackController,
  createRouteSelector,
  createStreamLease,
  describeError,
  loadSubtitleReader,
  type AccountView,
  type OtherSourcesHandle,
  type PlaybackControllerDeps,
  type PlaybackControllerHandle,
} from '@salon/core/app';
import { CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AppError,
  type ItemSummary,
} from '@salon/core/domain';
import {
  writable,
  type CapabilityProfile,
  type Db,
  type DeviceInfo,
  type InputMode,
  type LogFields,
  type Logger,
  type PlaybackRoute,
  type PlayContext,
  type StreamLease,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageVisibility, type PageVisibility } from '../lifecycle/test-support.ts';
import { createWebLifecycle, type WebLifecycle } from '../lifecycle/web-lifecycle.ts';
import { createHtml5EngineFactory } from './html5-engine.ts';
import {
  MockClient,
  assertAutoplayRefused,
  connectionsClosed,
  quietFor,
  realClock,
  testVideo,
  type MockRequest,
  type TestVideo,
} from './test-support.ts';

const mock = MockClient.of('html5-controller');
const WAIT = { timeout: 4_000, interval: 20 };
const ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(7));
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const HTML5: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'expected' };

const DEVICE: DeviceInfo = {
  family: 'desktop-chromium',
  engine: { name: 'chromium', major: 120 },
  uiModeHint: 'desktop',
  screen: { w: 1920, h: 1080, dpr: 1 },
  secureContext: false,
  userAgent: 'test',
  canPlayType: (mime) => document.createElement('video').canPlayType(mime),
};
const PROFILE: CapabilityProfile = {
  ...capabilityProfileFor(DEVICE),
  rules: [{ when: {}, routes: [HTML5] }],
};

let ids = 93_100;

/** A film with a new id each time. */
function film(container = 'mp4'): PlayContext {
  ids += 1;
  const item: ItemSummary = {
    kind: 'movie',
    id: String(ids),
    name: 'Film',
    title: 'Film',
    categoryIds: ['2'],
    container,
  };
  return { accountId: ACCOUNT, item, itemKey: itemKeyOf(LIBRARY, 'movie', item.id) };
}

/** Its media answers wait 10 s for the body: a stream that stays `starting`, connection open. */
async function slow(ctx: PlayContext): Promise<PlayContext> {
  const file = `${ctx.item.id}.${ctx.item.container ?? 'mp4'}`;
  await mock.use({
    scenario: 'ok',
    options: { route: 'stream', params: { file }, bodyLatencyMs: 10_000 },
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

/** The controller on the real engine, lease and Lifecycle of this file; `extra` adds deps. */
function controller(extra: Partial<PlaybackControllerDeps> = {}): PlaybackControllerHandle {
  const engines = [createHtml5EngineFactory({ clock: realClock() })];
  return createPlaybackController({
    clock: realClock(),
    log,
    resolver: {
      // What the Xtream adapter builds (03 §4.5), on the mock, with the placeholder account.
      resolvePlayback: (_account, target) => {
        const container = target.container ?? 'mp4';
        return Promise.resolve({
          url: mock.streamUrl('movie', target.id, container),
          mode: 'vod',
          container,
        });
      },
    },
    // US-43's selector over this file's table: every film on html5 (a raw .ts film too, demoted
    // behind nothing, as the element says it can't play it).
    routes: createRouteSelector({
      device: DEVICE,
      profile: PROFILE,
      dataVersion: CAPABILITY_TABLE.dataVersion,
      engines,
      clock: realClock(),
      log,
    }),
    profile: PROFILE,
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

beforeEach(async () => {
  assertAutoplayRefused();
  await mock.reset();
  logged = [];
  t = testVideo();
  log = logger();
  // The real Lifecycle adapter (PLY-01e) on the real document, its visibility overridden.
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
  // Never a stream URL, the account or the mock's address in a log line (AGENTS.md rule 12).
  const text = JSON.stringify(logged);
  if (text.includes(mock.url) || /USER|PASS|127\.0\.0\.1/.test(text)) {
    throw new Error('a log line holds the stream URL, the account or the mock address');
  }
});

describe('the muted start: Chromium refuses sound, the same stream starts muted', () => {
  it('a film reaches playing, muted, from its one request: no reload, no second 302', async () => {
    const ctx = film();
    await pc.play(ctx);
    expect(pc.state.get()).toMatchObject({ s: 'playing', muted: true, paused: false });
    expect(t.video.muted).toBe(true);
    expect(t.video.paused).toBe(false);
    const { counters, requests } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 1, streamRefusals: 0 });
    expect(redirects(requests)).toHaveLength(1);
    expect(logged.map((l) => l.message)).toContain('playback: muted start');
    expect(logged.map((l) => l.message)).not.toContain('playback: muted start failed');
    expect(lease.holder.get()).toMatchObject({ via: 'direct', engine: 'html5' });
  });

  it('unmute() gives the sound back without a new request', async () => {
    await pc.play(film());
    pc.unmute();
    expect(pc.state.get()).toMatchObject({ s: 'playing', muted: false });
    expect(t.video.muted).toBe(false);
    expect((await mock.counters()).streamStarts).toBe(1);
  });

  it('a resume point survives the refusal: the film starts muted at startAtSec', async () => {
    await pc.play({ ...film(), startAtSec: 5 });
    expect(pc.state.get()).toMatchObject({ s: 'playing', muted: true });
    expect(t.video.currentTime).toBeGreaterThanOrEqual(4.9);
  });
});

describe('one connection: the lease releases before the next start (ADR-0005 §1)', () => {
  it('a new film while the last one is still starting: never two streams, none refused', async () => {
    const first = pc.play(await slow(film()));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    const next = film();
    await pc.play(next);
    await first;
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: next.item.id } } });
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('three films in a row, each to its first frame: one stream at a time', async () => {
    for (let i = 0; i < 3; i += 1) await pc.play(film());
    expect(await mock.counters()).toMatchObject({
      streamStarts: 3,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('stop() mid-download lets the stream go: idle, the lease free, no request after it', async () => {
    const starting = pc.play(await slow(film()));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    await pc.stop('back');
    await starting;
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(lease.holder.get()).toBeNull();
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed(mock, WAIT);
    const asked = (await mock.state()).requests.length;
    await quietFor(500);
    expect((await mock.state()).requests).toHaveLength(asked);
  });
});

describe('failures reach the failed state, with no retry against the provider', () => {
  it('a 404 at the 302 is STREAM_FAILED: html5 can’t see the status (PLY-01b classifies)', async () => {
    await mock.use({ reply: { status: 404 }, options: { route: 'stream', times: 1 } });
    await pc.play(film());
    expect(pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'STREAM_FAILED' },
      external: [],
    });
    // One 302: the muted start found the source failed, so nothing reloaded it.
    expect(redirects((await mock.state()).requests)).toHaveLength(1);
  });

  it('the provider refusing the next stream (its slot still held) fails it after one request', async () => {
    await mock.configure({ holdMs: 3_000 });
    await pc.play(film());
    await pc.play(film());
    expect(pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(await mock.counters()).toMatchObject({ streamStarts: 1, streamRefusals: 1 });
  });

  it('a container this Chromium can’t play (a raw .ts film) is FORMAT_UNSUPPORTED', async () => {
    await pc.play(film('ts'));
    expect(pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'FORMAT_UNSUPPORTED' } });
    expect(redirects((await mock.state()).requests)).toHaveLength(1);
  });
});

describe('a copy that doesn’t start: its account’s next one follows (CORE-20; OD-26)', () => {
  const account = (id: AccountView['id'], order: number): AccountView => ({
    id,
    sourceType: 'xtream',
    nickname: `Example ${String(order)}`,
    maskedHost: 'http://pro•••:8080',
    order,
    isActive: order === 1,
    status: { state: 'active', checkedAt: 0 },
    countdown: { band: 'never', minutesLeft: null },
    checkError: null,
    checking: false,
  });
  const TWO = [account(ACCOUNT, 1), account(accountIdFromBytes(new Array<number>(16).fill(8)), 2)];
  let policy: OtherSourcesHandle | null = null;
  afterEach(() => policy?.dispose());

  /** The policy over this file's controller, Switch automatically; `copies` are one card's. */
  async function carded(
    copies: readonly PlayContext[],
    timings?: PlaybackControllerDeps['timings'],
  ): Promise<OtherSourcesHandle> {
    pc.dispose();
    pc = controller({
      engines: [createHtml5EngineFactory({ clock: realClock(), pictureSize: true })],
      movesOn: (ctx) => policy?.movesOn(ctx) === true,
      ...(timings === undefined ? {} : { timings }),
      // The account answers Active, so a start that hangs may have been refused (BUG-PLY-13).
      classify: createFailureClassifier({
        online: writable(true),
        check: () => Promise.resolve({ state: 'active' } as never),
      }),
    });
    const [first, ...others] = copies.map(({ accountId, item, itemKey }) => ({
      accountId,
      libraryKey: LIBRARY,
      item,
      itemKey,
      langHint: [],
    }));
    const card = first === undefined ? undefined : { key: 'film', sources: [first, ...others] };
    const made = createOtherSources({
      playback: pc,
      intents: pc.intents,
      finder: {
        find: () => ({ results: writable([]), done: Promise.resolve([]) }),
      },
      accounts: writable(TWO),
      cards: {
        of: () => card as never,
        choice: () => ({ accounts: TWO.map(({ id }) => id), languages: [] }),
        same: () => Promise.resolve(null),
      },
      db: { put: () => Promise.resolve() } as unknown as Db,
      clock: realClock(),
      log,
    });
    policy = made;
    await made.setMode('auto');
    return made;
  }
  /** The films asked for, in order (their 302s). */
  const asked = async (): Promise<(string | undefined)[]> =>
    redirects((await mock.state()).requests).map(({ params }) => params['id']);
  const plays = (ctx: PlayContext): Promise<void> =>
    vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ctx.itemKey } });
    }, WAIT);

  it('an HEVC picture: FORMAT_UNSUPPORTED at the first frame, then the next copy plays; never two streams', async () => {
    const [in4K, hd] = [film(), film()];
    await mock.configure({ hevcStreams: [in4K.item.id] });
    const made = await carded([in4K, hd]);
    const errors: AppError[] = [];
    pc.state.subscribe((st) => {
      if (st.s === 'failed') errors.push(st.error);
    });
    await pc.play(in4K);
    await plays(hd);
    // Its words are about the picture, not the MP4 (CHORE-CARDS-18).
    expect(errors).toEqual([appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' })]);
    expect(errors.map((error) => describeError(error).condition)).toEqual(['no-picture']);
    expect(t.video.videoWidth).toBe(320);
    expect(made.notice.get()).toBe('version');
    expect(await mock.counters()).toMatchObject({
      streamStarts: 2,
      streamRefusals: 0,
      maxActiveStreams: 1,
    });
  });

  it('one that hangs is let go at the timeout, asked for once, and the next one plays; never two streams', async () => {
    const [in4K, hd] = [await slow(film()), film()];
    await carded([in4K, hd], { startTimeoutMs: 800, busyRetryMs: 100 });
    void pc.play(in4K);
    await plays(hd);
    expect(await asked()).toEqual([in4K.item.id, hd.item.id]);
    expect(await mock.counters()).toMatchObject({ streamRefusals: 0, maxActiveStreams: 1 });
  });

  it('one that hangs and has no next copy is asked for twice, as before', async () => {
    const in4K = await slow(film());
    await carded([in4K], { startTimeoutMs: 400, busyRetryMs: 100 });
    await pc.play(in4K);
    expect(pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(await asked()).toEqual([in4K.item.id, in4K.item.id]);
  });
});

describe('the page hidden lets the stream go (PLY-01e; US-47 AC1, AC3, AC4)', () => {
  it('hidden mid-film: released within 2 s, the lease free, nothing asked after; back, nothing restarts', async () => {
    const ctx = film();
    await pc.play(ctx);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    const hiddenAt = performance.now();
    page.hide();
    // Inside the browser's event: the state says why, and the source is already gone (G6).
    expect(pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    expect(t.video.hasAttribute('src')).toBe(false);
    await connectionsClosed(mock, WAIT);
    await vi.waitFor(() => {
      expect(pc.state.get()).toEqual({ s: 'idle' });
    }, WAIT);
    expect(performance.now() - hiddenAt).toBeLessThan(2_000);
    expect(lease.holder.get()).toBeNull();
    const asked = (await mock.state()).requests.length;
    page.show();
    await quietFor(1_000);
    expect((await mock.state()).requests).toHaveLength(asked);
    expect(pc.state.get()).toEqual({ s: 'idle' });
    // Only a new play() starts it again, with a fresh 302 (US-47 AC3).
    await pc.play(ctx);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    const { counters, requests } = await mock.state();
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 0, maxActiveStreams: 1 });
    expect(redirects(requests)).toHaveLength(2);
    expect(logged.map((l) => l.message)).toEqual(
      expect.arrayContaining(['playback: release', 'lifecycle: hidden', 'lifecycle: visible']),
    );
  });

  it('pagehide while a film is still starting: released, its play() settles, nothing asked after', async () => {
    const starting = pc.play(await slow(film()));
    await vi.waitFor(async () => {
      expect((await mock.counters()).openConnections).toBe(1);
    }, WAIT);
    page.pagehide();
    await starting;
    await vi.waitFor(() => {
      expect(pc.state.get()).toEqual({ s: 'idle' });
    }, WAIT);
    expect(lease.holder.get()).toBeNull();
    await connectionsClosed(mock, WAIT);
    const asked = (await mock.state()).requests.length;
    await quietFor(500);
    expect((await mock.state()).requests).toHaveLength(asked);
  });
});

/**
 * BUG-SEEK-1's provider: the 60-s film, sent at 24 kB/s (about four times its rate, so some seconds
 * are held at a time). Its tokens are short-lived: `spendTokens` ends them when the test says so.
 */
const SLOW_LINE = { longFilm: true, mediaBytesPerSec: 24_000 } as const;
/**
 * A load at a place can take a while on this slow line: Chromium may read up to the place on the
 * one connection rather than ask for a range, and the whole suite runs at once in CI.
 */
const SEEK_WAIT = { timeout: 40_000, interval: 50 };
/**
 * The controller's own limits, past what that load takes on a busy machine: these specs are about
 * what the provider is asked and where the film plays (the core's are about each limit, on a fake
 * clock).
 */
const PATIENT = { startTimeoutMs: 40_000, stallVodMs: 40_000, seekStallMs: 40_000 } as const;

/** The controller again, with `PATIENT`'s limits and `timings`. */
function patiently(timings: PlaybackControllerDeps['timings'] = {}): void {
  pc.dispose();
  pc = controller({ timings: { ...PATIENT, ...timings } });
}

/**
 * Every token given out so far takes no new request from now on, while an answer already open goes
 * on: a short-lived token past its life. At the test's moment and never by the clock: a life of 5 s
 * (the mock's `tokenLifeMs`) also ran out on the *new* token when a busy machine took longer than
 * that between its 302 and the range at the place, which recovery then had to play (BUG-PLY-13).
 * Answers how many requests a spent token was refused since.
 */
async function spendTokens(): Promise<() => Promise<number>> {
  const spent = (await mock.state()).streams.map((stream) => stream.token);
  for (const token of spent) {
    await mock.use({ reply: { status: 403 }, options: { route: 'stream', params: { token } } });
  }
  return async () =>
    (await mock.state()).requests.filter(
      (r) => r.status === 403 && spent.includes(r.params['token'] ?? ''),
    ).length;
}

/** The film's head passed `sec`: its first frames, and some of it held. */
async function playedTo(sec: number): Promise<void> {
  await vi.waitFor(() => {
    expect(t.video.currentTime).toBeGreaterThanOrEqual(sec);
  }, SEEK_WAIT);
}

/**
 * How long the film's media answers wait before the mock counts them, in the test whose provider
 * counts every request. A load at a place sends the index (from byte 0), then the range there, and
 * Chromium closes the first as it opens the second. The mock shares Vitest's main process: with the
 * whole suite running, its event loop got to that close only after the range had arrived, on every
 * try, so each range was refused and recovery ended `failed` (CI, 2026-12-18: `302 206 403` four
 * times; CHORE-FLAKE-9). The wait lets the mock see a close the page already made, as a provider
 * would; a range sent while the index is still open is still refused.
 */
const CLOSE_SEEN_MS = 500;

/** The film's `/play/` answers start CLOSE_SEEN_MS after they arrive (its 302 at once). */
async function closesSeen(ctx: PlayContext): Promise<PlayContext> {
  const file = `${ctx.item.id}.${ctx.item.container ?? 'mp4'}`;
  await mock.use({
    scenario: 'ok',
    options: { route: 'stream', params: { file }, latencyMs: CLOSE_SEEN_MS },
  });
  return ctx;
}

/** Every state the controller writes from now, by name, each change once. */
function trace(): string[] {
  const seen: string[] = [pc.state.get().s];
  pc.state.subscribe((st) => {
    if (seen[seen.length - 1] !== st.s) seen.push(st.s);
  });
  return seen;
}

/**
 * Playing, with frames at `at` (±2 s); else what happened, for the failure. The film plays on
 * between two polls, however late the second one: the time since the call counts for it, which a
 * film still at another place never gains on.
 */
async function playingAt(at: number, seen: readonly string[]): Promise<void> {
  const from = performance.now();
  try {
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing' });
      const passed = (performance.now() - from) / 1000;
      expect(t.video.currentTime).toBeGreaterThanOrEqual(at - 2);
      expect(t.video.currentTime).toBeLessThanOrEqual(at + 2 + passed);
      expect(t.video.readyState).toBeGreaterThanOrEqual(HTMLMediaElement.HAVE_CURRENT_DATA);
    }, SEEK_WAIT);
  } catch (caught) {
    const { counters, requests } = await mock.state();
    const asked = requests.map((r) => `${r.call} ${String(r.status)}`);
    const what = { at, time: t.video.currentTime, seen, logged, counters, asked };
    throw new Error(`not playing at ${String(at)}: ${JSON.stringify(what)}; ${String(caught)}`);
  }
}

/**
 * The provider saw one stream at a time (the old one's connections all closed before the next 302),
 * never refused one, and never a stale token. A stream's own two requests at a place (its index,
 * then the range there) can overlap for a moment, as Chromium closes the first after it opened the
 * second (seen with the whole suite running): counted per stream, that is one stream.
 */
async function oneStreamAtATime(): Promise<void> {
  const { counters, streams } = await mock.state();
  const seen = JSON.stringify({ counters, streams: streams.map((s) => [s.requests, s.maxOpen]) });
  expect(counters, seen).toMatchObject({ streamRefusals: 0, badTokens: 0, maxActiveStreams: 1 });
}

describe('a far seek (BUG-SEEK-1; DESIGN.md §7.3): a fresh 302 at the place, one stream', () => {
  beforeEach(() => {
    patiently();
  });

  it('outside what Chromium holds, on a short-lived token: starting at once, then playing there, no recovery, no error', async () => {
    await mock.configure(SLOW_LINE);
    await pc.play(film());
    const seen = trace();
    await playedTo(0.5);
    const refused = await spendTokens();
    pc.seekTo(45);
    // At once: the film opens again at the place; the head is there already.
    expect(pc.state.get()).toMatchObject({ s: 'starting' });
    expect(pc.position.get().current).toBe(45);
    await playingAt(45, seen);
    expect(seen).toEqual(['playing', 'starting', 'playing']);
    expect(lease.holder.get()).toMatchObject({ engine: 'html5' });
    const { requests, streams } = await mock.state();
    expect(redirects(requests)).toHaveLength(2);
    expect(streams[1]?.token).not.toBe(streams[0]?.token);
    // Nothing more on the spent token: the place is asked on the fresh one only.
    expect(await refused()).toBe(0);
    await oneStreamAtATime();
    expect(logged.find((l) => l.message === 'playback: reopen')?.fields).toMatchObject({
      why: 'seek',
    });
  }, 90_000);

  it('a provider that counts every request: never two connections; a refused range at the place is recovery’s, then playing', async () => {
    await mock.configure({ ...SLOW_LINE, connectionsPer: 'request' });
    await pc.play(await closesSeen(film()));
    const seen = trace();
    await playedTo(0.5);
    const refused = await spendTokens();
    pc.seekTo(45);
    await playingAt(45, seen);
    const { counters } = await mock.state();
    expect(counters).toMatchObject({ badTokens: 0, maxActiveStreams: 1, maxOpenConnections: 1 });
    expect(await refused()).toBe(0);
    // Chromium may ask for the range at the place before it lets its first request go: this
    // provider refuses it, and recovery's try at the place plays (T21). Otherwise, no recovery.
    expect(seen).toEqual(
      counters.streamRefusals === 0
        ? ['playing', 'starting', 'playing']
        : ['playing', 'starting', 'recovering', 'playing'],
    );
    expect(seen).not.toContain('failed');
  }, 90_000);

  it('five quick +10 s presses, each its own seek, then a drag back: each ends playing at its place', async () => {
    await mock.configure(SLOW_LINE);
    await pc.play(film());
    const seen = trace();
    await playedTo(2);
    const refused = await spendTokens();
    // Back near the start first (held: in place), so five presses stay inside the 60-s film.
    pc.seekTo(1);
    await playingAt(1, seen);
    const from = t.video.currentTime;
    for (let i = 0; i < 5; i += 1) {
      pc.seekBy(10);
      await quietFor(100);
    }
    await playingAt(from + 50, seen);
    expect(await refused()).toBe(0);
    // A drag ends in one seek (the seek bar commits on lifting): back to 20 s.
    const refusedAgain = await spendTokens();
    pc.seekTo(20);
    await playingAt(20, seen);
    expect(await refusedAgain()).toBe(0);
    expect(seen).not.toContain('recovering');
    expect(seen).not.toContain('failed');
    await oneStreamAtATime();
  }, 150_000);

  it('a seek inside what Chromium holds stays in place: no new request, never starting', async () => {
    await mock.configure(SLOW_LINE);
    await pc.play(film());
    const seen = trace();
    await playedTo(2);
    await spendTokens();
    const asked = (await mock.state()).requests.length;
    pc.seekTo(0.5);
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    await quietFor(1_000);
    expect(seen).toEqual(['playing']);
    expect((await mock.state()).requests).toHaveLength(asked);
  }, 60_000);
});

describe('the long pause and the busy retry (PLY-01b; US-46 AC2, 03 §6.1)', () => {
  it('Play after a pause longer than longPauseMs: a fresh 302, the same place (±2 s), one stream at a time', async () => {
    pc.dispose();
    pc = controller({ timings: { longPauseMs: 300 } });
    await pc.play(film());
    pc.seekTo(4);
    await vi.waitFor(() => {
      expect(t.video.currentTime).toBeGreaterThanOrEqual(4);
    }, WAIT);
    pc.togglePause();
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    }, WAIT);
    const pausedAt = t.video.currentTime;
    await quietFor(500);
    pc.togglePause();
    // At once (US-46): the reload under way at the paused place, the old stream no longer heard.
    expect(pc.state.get()).toMatchObject({ s: 'starting' });
    await vi.waitFor(() => {
      expect(logged.map((l) => l.message)).toContain('playback: playing');
      expect(logged.filter((l) => l.message === 'playback: playing')).toHaveLength(2);
    }, WAIT);
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: false, muted: true });
    expect(Math.abs(t.video.currentTime - pausedAt)).toBeLessThanOrEqual(2);
    expect(logged.find((l) => l.message === 'playback: reopen')?.fields).toMatchObject({
      why: 'long-pause',
    });
    const { counters, streams, requests } = await mock.state();
    expect(redirects(requests)).toHaveLength(2);
    expect(streams[1]?.token).not.toBe(streams[0]?.token);
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 0, maxActiveStreams: 1 });
  });

  it('a start refused while the last film’s slot is still held: one retry after busyRetryMs, then it plays', async () => {
    // The provider keeps a released stream's slot for 2 s (U5); the account check says Active.
    // html5 doesn't see the 403, so the retry is the quiet one (BUG-PLY-13).
    await mock.configure({ holdMs: 2_000 });
    pc.dispose();
    pc = controller({
      classify: createFailureClassifier({
        online: lifecycle.online,
        check: () => Promise.resolve({ state: 'active' }),
      }),
      timings: { busyRetryMs: 2_500 },
    });
    await pc.play(film());
    const next = film();
    await pc.play(next);
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: next.item.id } } });
    expect(logged.find((l) => l.message === 'playback: failed, one retry')?.fields).toMatchObject({
      afterMs: 2_500,
    });
    const { counters, requests } = await mock.state();
    expect(redirects(requests)).toHaveLength(3);
    expect(counters).toMatchObject({ streamStarts: 2, streamRefusals: 1, maxActiveStreams: 1 });
  }, 15_000);

  it('a film that never plays, the account Active (BUG-PLY-13): tried twice, then STREAM_FAILED, never ACCOUNT_BUSY', async () => {
    const broken = film();
    // A broken file: an answer Chromium can't read, as a panel gives for a title gone bad.
    await mock.use({
      reply: { status: 200, contentType: 'video/mp4', body: 'gone' },
      options: { route: 'stream', params: { id: broken.item.id } },
    });
    pc.dispose();
    pc = controller({
      classify: createFailureClassifier({
        online: lifecycle.online,
        check: () => Promise.resolve({ state: 'active' }),
      }),
      timings: { busyRetryMs: 200 },
    });
    const seen = trace();
    await pc.play(broken);
    const state = pc.state.get();
    expect(state).toMatchObject({ s: 'failed' });
    expect(state.s === 'failed' ? state.error : null).toEqual({
      code: 'STREAM_FAILED',
      op: 'play',
    });
    expect(seen).toEqual(['idle', 'starting', 'releasing', 'starting', 'releasing', 'failed']);
    expect(redirects((await mock.state()).requests)).toHaveLength(2);
    expect(logged.map((l) => l.message)).not.toContain('playback: account busy, one retry');
  });
});

describe('film recovery (US-46; DESIGN.md §7.1, §7.3): a line that stalls, a pause past the token’s life', () => {
  it('a film whose line stalls: "Reconnecting", then a fresh 302 plays it where it stopped (±2 s), one stream at a time; Back during the next stall’s recovery asks nothing more', async () => {
    // BUG-SEEK-1's slow line and short-lived tokens: the try needs a fresh token. The PRD's 10-s
    // stall is 2 s here (the core specs hold the 10 s to the millisecond).
    await mock.configure(SLOW_LINE);
    patiently({ stallVodMs: 2_000 });
    await pc.play(film());
    const seen = trace();
    await playedTo(1);
    const refused = await spendTokens();
    // The line stalls: the film plays what it holds, waits, and after 2 s recovery starts.
    await mock.configure({ stallStreams: true });
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    }, SEEK_WAIT);
    // Where it stopped: the seek bar keeps it while the try loads.
    const stoppedAt = pc.position.get().current;
    expect(stoppedAt).toBeGreaterThan(1);
    await playingAt(stoppedAt, seen);
    expect(seen).toEqual(['playing', 'recovering', 'playing']);
    expect(logged.find((l) => l.message === 'playback: recovering')?.fields).toMatchObject({
      cause: 'stall',
    });
    const { requests, streams } = await mock.state();
    expect(redirects(requests)).toHaveLength(2);
    expect(streams[1]?.token).not.toBe(streams[0]?.token);
    expect(await refused()).toBe(0);
    await oneStreamAtATime();

    // It stalls again; the person leaves the player while it recovers.
    await mock.configure({ stallStreams: true });
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    }, SEEK_WAIT);
    await pc.stop('back');
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(lease.holder.get()).toBeNull();
    await connectionsClosed(mock, WAIT);
    const asked = (await mock.state()).requests.length;
    // Longer than the wait before a try: nothing is asked.
    await quietFor(2_000);
    expect((await mock.state()).requests).toHaveLength(asked);
    expect(await mock.counters()).toMatchObject({ streamStarts: 2, streamRefusals: 0 });
  }, 90_000);

  it('Play after a pause past longPauseMs and the token’s life: at once a fresh 302, playing at the paused place (±2 s), nothing asked on the old token', async () => {
    await mock.configure(SLOW_LINE);
    patiently({ longPauseMs: 500 });
    await pc.play(film());
    await playedTo(2);
    pc.togglePause();
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    }, WAIT);
    const pausedAt = t.video.currentTime;
    const seen = trace();
    const refused = await spendTokens();
    await quietFor(1_000);
    pc.togglePause();
    expect(pc.state.get()).toMatchObject({ s: 'starting' });
    expect(Math.abs(pc.position.get().current - pausedAt)).toBeLessThanOrEqual(0.5);
    await playingAt(pausedAt, seen);
    expect(seen).toEqual(['playing', 'starting', 'playing']);
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    const { counters, requests, streams } = await mock.state();
    expect(redirects(requests)).toHaveLength(2);
    expect(streams[1]?.token).not.toBe(streams[0]?.token);
    expect(counters).toMatchObject({ streamRefusals: 0, badTokens: 0, maxActiveStreams: 1 });
    expect(await refused()).toBe(0);
  }, 90_000);
});

describe('subtitles from outside the stream (PLY-07a; DESIGN.md §10.2)', () => {
  /** Written for the test: no real film's words. */
  const FILE = [
    ['00:00:01,000 --> 00:00:02,500', 'Une première ligne', ''],
    ['00:00:05,000 --> 00:00:07,000', 'Une seconde ligne', ''],
  ]
    .flat()
    .join('\n');

  /** The one `<track>` on the element. */
  function outside(): HTMLTrackElement | undefined {
    const [element, more] = Array.from(t.video.querySelectorAll('track'));
    expect(more).toBeUndefined();
    return element;
  }

  /** The words of the cues active now. */
  function active(): string[] {
    const cues = outside()?.track.activeCues;
    return cues === null || cues === undefined ? [] : Array.from(cues, (c) => (c as VTTCue).text);
  }

  /** Seeks to `sec`, then waits for the head there and `words` active. */
  async function shows(sec: number, words: readonly string[]): Promise<void> {
    pc.seekTo(sec);
    await vi.waitFor(() => {
      expect(Math.abs(t.video.currentTime - sec)).toBeLessThan(0.5);
      expect(active()).toEqual(words);
    }, WAIT);
  }

  async function paused(): Promise<void> {
    pc.togglePause();
    await vi.waitFor(() => {
      expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    }, WAIT);
  }

  it('active at their time, the offset applied; back on a reload of the same film; gone after Back', async () => {
    const ctx = film();
    await pc.play(ctx);
    await paused();
    const read = await loadSubtitleReader();
    const file = read('Film.fr.srt', new TextEncoder().encode(FILE));
    expect(file.ok && pc.addSubtitles(file.subtitles)).toBe(true);
    expect(outside()?.track.mode).toBe('showing');
    await shows(1.5, ['Une première ligne']);
    await shows(4, []);
    for (let i = 0; i < 4; i += 1) pc.shiftSubtitles(0.5);
    expect(pc.outsideText.get()).toMatchObject({ offsetSec: 2 });
    await shows(1.5, []);
    await shows(4, ['Une première ligne']);
    await shows(8, ['Une seconde ligne']);
    // Off is hidden: still on the element, nothing shown; on again at once.
    pc.selectText(null);
    expect(outside()?.track.mode).toBe('hidden');
    pc.selectText(OUTSIDE_TEXT_ID);
    expect(outside()?.track.mode).toBe('showing');
    // The page hidden, then Try again: a new load of the same film, the track back with its offset.
    await pc.stop('hidden');
    expect(outside()).toBeUndefined();
    await pc.play(ctx);
    await paused();
    expect(outside()?.track.mode).toBe('showing');
    await shows(4, ['Une première ligne']);
    expect(pc.tracks.get().text.map((track) => track.id)).toEqual([OUTSIDE_TEXT_ID]);
    await pc.stop('back');
    expect(outside()).toBeUndefined();
    expect(pc.outsideText.get()).toBeNull();
    expect(JSON.stringify(logged)).not.toContain('ligne');
  }, 20_000);
});
