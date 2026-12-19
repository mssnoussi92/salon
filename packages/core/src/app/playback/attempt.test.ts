// A start attempt and the engine events (DESIGN.md §6, §7; PRD US-43 AC3, US-28 AC3; 03 §6.3):
// resolve, routes, engine, lease, load; the route fallback, the start timeout, the classifier and
// the external kinds offered on failure. Shared end-of-spec checks: ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { appError, type AppError, type ItemSummary } from '../../domain/index.ts';
import type {
  CapabilityProfile,
  PlaybackRoute,
  PlaybackSource,
  ServerCapabilities,
} from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import { classifyFailure } from './classify.ts';
import { flush } from './testing/fake-clock.ts';
import {
  ACCOUNT,
  HLSJS,
  HTML5,
  RELAY,
  channelList,
  episode,
  externalRoute,
  film,
  keyOf,
  liveContext,
  vodContext,
} from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';
import type { StartFailure } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3);
const ch = (index: number) => liveContext(entries, index);
const FILM = vodContext(film());
const MPEGTS: PlaybackRoute = { via: 'direct', engine: 'mpegts', confidence: 'unknown' };

const requests = (spec: Spec): string[] => spec.h.meter.events.map((e) => `${e.type} ${e.target}`);

const errorOf = (spec: Spec): AppError | null => {
  const st = spec.pc.state.get();
  return st.s === 'failed' ? st.error : null;
};

describe('a start attempt (DESIGN.md §6)', () => {
  it('resolves through the resolver with the context’s account, its PlayTarget and the prefs (live: m3u8)', async () => {
    const spec = specs.open({ load: 'frame' });
    await spec.pc.play(ch(0));
    await spec.pc.play(vodContext(film('201', 'mkv')));
    await spec.pc.play(vodContext(episode('301')));
    await spec.pc.play(
      vodContext({ ...film('202'), container: undefined } as unknown as ItemSummary),
    );
    expect(spec.h.accounts).toEqual([ACCOUNT, ACCOUNT, ACCOUNT, ACCOUNT]);
    expect(spec.h.provider.calls).toEqual([
      { target: { kind: 'live', id: '101' }, prefs: { liveFormat: 'm3u8' } },
      { target: { kind: 'movie', id: '201', container: 'mkv' }, prefs: { liveFormat: 'm3u8' } },
      { target: { kind: 'episode', id: '301', container: 'mkv' }, prefs: { liveFormat: 'm3u8' } },
      { target: { kind: 'movie', id: '202' }, prefs: { liveFormat: 'm3u8' } },
    ]);
    const ts = specs.open({
      load: 'frame',
      live: [HTML5],
      deps: { prefs: () => ({ liveFormat: 'ts' }) },
    });
    await ts.pc.play(ch(0));
    expect(ts.h.provider.calls[0]?.prefs).toEqual({ liveFormat: 'ts' });
    expect(requests(ts)).toEqual(['request 101.ts']);
  });

  it('fails a series item with UNKNOWN without resolving anything', async () => {
    const spec = specs.open();
    const series: ItemSummary = {
      kind: 'series',
      id: '401',
      name: 'S',
      title: 'S',
      categoryIds: [],
    };
    await spec.pc.play(vodContext(series));
    expect(spec.pc.state.get()).toEqual({
      s: 'failed',
      ctx: vodContext(series),
      error: { code: 'UNKNOWN', op: 'play' },
      external: [],
    });
    expect(spec.h.provider.calls).toEqual([]);
  });

  it('asks the route selector with the source, the device profile and null server capabilities', async () => {
    const asked: { mode: string; profile: CapabilityProfile; server: ServerCapabilities | null }[] =
      [];
    const base = specs.open();
    const routes = {
      ...base.h.routes.selector,
      routes: (
        source: PlaybackSource,
        profile: CapabilityProfile,
        server: ServerCapabilities | null,
      ) => {
        asked.push({ mode: source.mode, profile, server });
        return [HLSJS];
      },
    };
    const spec = specs.open({ load: 'frame', deps: { routes } });
    await spec.pc.play(ch(0));
    expect(asked).toEqual([{ mode: 'live', profile: spec.h.deps.profile, server: null }]);
    const server = { capabilities: true } as unknown as ServerCapabilities;
    const withServer = specs.open({ load: 'frame', deps: { routes, server: writable(server) } });
    await withServer.pc.play(ch(0));
    expect(asked[1]?.server).toBe(server);
  });

  it('tries in-app routes only: skips external routes, relay (v0.1) and engines without an available factory', async () => {
    const spec = specs.open({
      live: [externalRoute('copy-link'), RELAY, MPEGTS, HTML5, HLSJS],
    });
    spec.h.html5.available = false;
    void spec.pc.play(ch(0));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: HLSJS });
    expect(spec.h.html5.created).toBe(0);
    expect(
      spec.h.logger.entries.some((e) => e.message === 'playback: relay route skipped in v0.1'),
    ).toBe(true);
  });

  it('with no in-app route, fails FORMAT_UNSUPPORTED before any stream request, offering the external kinds', async () => {
    const spec = specs.open({ live: [externalRoute('copy-link')], externalKinds: ['copy-link'] });
    await spec.pc.play(ch(0));
    expect(spec.pc.state.get()).toEqual({
      s: 'failed',
      ctx: ch(0),
      error: { code: 'FORMAT_UNSUPPORTED', op: 'play' },
      external: ['copy-link'],
    });
    expect(spec.h.meter.events).toEqual([]);
    expect(spec.h.hlsjs.created + spec.h.html5.created).toBe(0);
  });

  it('creates each engine once, on first use, on the one host, before acquiring the lease', async () => {
    const spec = specs.open({ load: 'frame' });
    await spec.pc.play(ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.h.hlsjs.created).toBe(1);
    expect(spec.h.html5.created).toBe(0);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    void spec.pc.play(FILM);
    await flush();
    expect(spec.h.html5.created).toBe(1);
    expect(spec.lease.holder.get()?.engine).toBe('hlsjs');
    spec.h.hlsjs.engine.finishRelease();
    await flush();
    await spec.pc.play(vodContext(film('202')));
    expect(spec.h.html5.created).toBe(1);
    expect([...spec.h.hlsjs.hosts, ...spec.h.html5.hosts]).toEqual([
      spec.h.deps.host,
      spec.h.deps.host,
    ]);
  });

  it('keeps the old channel playing while the next engine is created and the URL resolved', async () => {
    const spec = specs.open({ load: 'frame' });
    await spec.pc.play(ch(0));
    spec.h.provider.hold = true;
    void spec.pc.play(FILM);
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
    expect(spec.h.hlsjs.engine.calls).not.toContain('release');
    spec.h.provider.releaseHeld();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: FILM });
  });

  it('an engine that fails to create fails the attempt (network); the next play() creates again', async () => {
    const spec = specs.open({ load: 'frame' });
    spec.h.hlsjs.createFails = true;
    await spec.pc.play(ch(0));
    expect(errorOf(spec)).toEqual({ code: 'STREAM_FAILED', op: 'play' });
    spec.h.hlsjs.createFails = false;
    await spec.pc.play(ch(0));
    expect(spec.h.hlsjs.created).toBe(2);
    expect(spec.pc.state.get().s).toBe('playing');
  });

  it('loads with the context’s startAtSec and the attempt’s signal', async () => {
    const spec = specs.open();
    void spec.pc.play(vodContext(film(), 90));
    await flush();
    expect(spec.h.html5.engine.calls).toEqual(['load 201.mp4 muted=false at=90']);
    expect(spec.h.html5.engine.loading).toBe(true);
    void spec.pc.play(ch(0));
    await flush();
    // The newer attempt aborted the load's signal: its wait ended.
    expect(spec.h.html5.engine.loading).toBe(false);
  });

  it('format or decode: the next in-app route once; only a format failure is remembered (container, engine, no URL) (US-43 AC3, US-28 AC3)', async () => {
    for (const kind of ['format', 'decode'] as const) {
      const spec = specs.open({ live: [HLSJS, HTML5] });
      void spec.pc.play(ch(0));
      await flush();
      spec.h.hlsjs.engine.failLoad({ kind });
      await flush();
      expect(spec.h.routes.failures).toEqual(
        kind === 'format' ? [{ container: 'm3u8', engine: 'hlsjs' }] : [],
      );
      expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: HTML5 });
      spec.h.html5.engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', route: HTML5 });
    }
  });

  it('cors: the next in-app route once, with no memo', async () => {
    const spec = specs.open({ live: [HLSJS, HTML5] });
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'cors' });
    await flush();
    expect(spec.h.routes.failures).toEqual([]);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: HTML5 });
  });

  it('a second format or CORS failure goes to the failure path: never a third route', async () => {
    const third: PlaybackRoute = { via: 'direct', engine: 'hlsjs', confidence: 'expected' };
    const spec = specs.open({ live: [HLSJS, HTML5, third] });
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'cors' });
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'format' });
    await flush();
    expect(errorOf(spec)).toEqual({ code: 'FORMAT_UNSUPPORTED', op: 'play' });
    expect(requests(spec).filter((r) => r.startsWith('request'))).toHaveLength(2);
    expect(spec.h.routes.failures).toEqual([{ container: 'm3u8', engine: 'html5' }]);
  });

  it('aborted (superseded) does nothing more', async () => {
    const spec = specs.open();
    void spec.pc.play(ch(0));
    await flush();
    void spec.pc.play(ch(1));
    await flush();
    const st = spec.pc.state.get();
    expect(st.s === 'starting' && st.ctx.item.id).toBe('102');
    expect(spec.h.logger.entries.filter((e) => e.message === 'playback: load failed')).toEqual([]);
    expect(spec.h.routes.failures).toEqual([]);
  });

  it('network, http and timeout errors go to the failure path at once', async () => {
    const cases = [
      [{ kind: 'network' }, 'STREAM_FAILED'],
      [{ kind: 'http', httpStatus: 404 }, 'TITLE_REMOVED'],
      [{ kind: 'http', httpStatus: 503 }, 'PROVIDER_DOWN'],
      [{ kind: 'timeout' }, 'STREAM_FAILED'],
    ] as const;
    for (const [error, code] of cases) {
      const spec = specs.open({ live: [HLSJS, HTML5] });
      void spec.pc.play(ch(0));
      await flush();
      spec.h.hlsjs.engine.failLoad(error);
      await flush();
      expect(errorOf(spec)?.code).toBe(code);
      expect(spec.h.html5.created).toBe(0);
    }
  });

  it('fails STREAM_FAILED 15 s after entering starting: the load is aborted and released first', async () => {
    const holders: string[] = [];
    const spec: Spec = specs.open({
      deps: {
        classify: (failure) => {
          holders.push(spec.lease.holder.get() === null ? 'null' : 'held');
          return Promise.resolve(classifyFailure(failure, true));
        },
      },
    });
    void spec.pc.play(ch(0));
    await spec.h.time.run(14_999);
    expect(spec.pc.state.get().s).toBe('starting');
    await spec.h.time.run(1);
    expect(spec.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=false at=-', 'release']);
    expect(holders).toEqual(['null']);
    expect(errorOf(spec)).toEqual({ code: 'STREAM_FAILED', op: 'play' });
    const timeouts = specs.open({ live: [HLSJS, HTML5], timings: { startTimeoutMs: 1_000 } });
    void timeouts.pc.play(ch(0));
    await timeouts.h.time.run(1_000);
    expect(errorOf(timeouts)?.code).toBe('STREAM_FAILED');
    expect(timeouts.h.html5.created).toBe(0);
  });

  it('drops a resolved URL that arrives for a superseded attempt: no routes, engine or request', async () => {
    let asked = 0;
    const base = specs.open();
    const routes = {
      ...base.h.routes.selector,
      routes: () => {
        asked += 1;
        return [HTML5];
      },
    };
    const spec = specs.open({ deps: { routes } });
    spec.h.provider.hold = true;
    void spec.pc.play(ch(0));
    await flush();
    spec.h.provider.hold = false;
    void spec.pc.play(FILM);
    await flush();
    spec.h.provider.releaseHeld();
    await flush();
    expect(asked).toBe(1);
    expect(requests(spec)).toEqual(['request 201.mp4']);
  });

  it('minimal classifier: offline → DEVICE_OFFLINE, a resolve failure keeps its code, 404 → TITLE_REMOVED, 5xx → PROVIDER_DOWN, format/decode → FORMAT_UNSUPPORTED, else STREAM_FAILED; op play', async () => {
    const cases: [StartFailure, boolean, AppError][] = [
      [{ phase: 'start', engine: { kind: 'network' } }, false, appError('DEVICE_OFFLINE', 'play')],
      [
        { phase: 'resolve', error: appError('ACCOUNT_EXPIRED', 'check-account') },
        true,
        appError('ACCOUNT_EXPIRED', 'play'),
      ],
      [
        { phase: 'resolve', error: appError('UNKNOWN', 'play') },
        false,
        appError('UNKNOWN', 'play'),
      ],
      [{ phase: 'start', timedOut: true }, true, appError('STREAM_FAILED', 'play')],
      [
        { phase: 'start', engine: { kind: 'http', httpStatus: 404 } },
        true,
        appError('TITLE_REMOVED', 'play', { httpStatus: 404 }),
      ],
      [
        { phase: 'start', engine: { kind: 'http', httpStatus: 500 } },
        true,
        appError('PROVIDER_DOWN', 'play', { httpStatus: 500 }),
      ],
      [
        { phase: 'start', engine: { kind: 'http', httpStatus: 526 } },
        true,
        appError('PROVIDER_DOWN', 'play', { httpStatus: 526 }),
      ],
      [
        { phase: 'start', engine: { kind: 'http', httpStatus: 403 } },
        true,
        appError('STREAM_FAILED', 'play', { httpStatus: 403 }),
      ],
      [
        { phase: 'start', engine: { kind: 'format' } },
        true,
        appError('FORMAT_UNSUPPORTED', 'play'),
      ],
      [
        { phase: 'playing', engine: { kind: 'decode' } },
        true,
        appError('FORMAT_UNSUPPORTED', 'play'),
      ],
      [{ phase: 'start', engine: { kind: 'cors' } }, true, appError('STREAM_FAILED', 'play')],
      [{ phase: 'playing' }, true, appError('STREAM_FAILED', 'play')],
    ];
    for (const [failure, online, expected] of cases) {
      expect(classifyFailure(failure, online)).toEqual(expected);
    }
    const spec = specs.open();
    spec.h.lifecycle.online.set(false);
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    expect(errorOf(spec)).toEqual({ code: 'DEVICE_OFFLINE', op: 'play' });
    spec.h.provider.failNext(appError('ACCOUNT_DISABLED', 'play'));
    await spec.pc.play(ch(1));
    expect(errorOf(spec)).toEqual({ code: 'ACCOUNT_DISABLED', op: 'play' });
  });

  it('uses deps.classify when given, after the release, with a signal a newer action aborts', async () => {
    let signal: AbortSignal | null = null;
    let answer: (error: AppError) => void = () => undefined;
    const spec: Spec = specs.open({
      deps: {
        classify: (_failure, ctx, s) => {
          signal = s;
          expect(ctx.item.id).toBe('101');
          expect(spec.h.meter.openCount).toBe(0);
          return new Promise<AppError>((resolve) => {
            answer = resolve;
          });
        },
      },
    });
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    // Released, and classifying: `failed` comes with the answer (T17).
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    expect(spec.lease.holder.get()).toBeNull();
    expect(signal).not.toBeNull();
    expect((signal as AbortSignal | null)?.aborted).toBe(false);
    void spec.pc.play(ch(1));
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    answer(appError('ACCOUNT_BUSY', 'play'));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', ctx: ch(1) });

    const throwing = specs.open({ deps: { classify: () => Promise.reject(new Error('bug')) } });
    void throwing.pc.play(ch(0));
    await flush();
    throwing.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    expect(errorOf(throwing)).toEqual({ code: 'UNKNOWN', op: 'play' });
  });

  it('failed.external: the route list’s external kinds the device offers, in order, once each; [] after a resolve failure', async () => {
    const live = [
      HLSJS,
      externalRoute('vlc-ios'),
      externalRoute('copy-link'),
      externalRoute('android-intent'),
      externalRoute('copy-link'),
    ];
    const spec = specs.open({ live, externalKinds: ['copy-link', 'vlc-ios'] });
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', external: ['vlc-ios', 'copy-link'] });
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(1));
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', external: [] });
    expect(spec.h.external.asked).toContainEqual({ mode: 'live', container: 'm3u8' });
  });

  it('observer.started gets kind and ID, the route and the marks (settled for zaps only)', async () => {
    const spec = specs.open();
    spec.h.time.advance(100);
    void spec.pc.play(ch(0));
    await spec.h.time.run(50);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    spec.h.time.advance(1_000);
    spec.pc.zap(1);
    await spec.h.time.run(400);
    await spec.h.time.run(30);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.observed.started).toEqual([
      {
        info: { accountId: ACCOUNT, itemKey: keyOf(entries[0]?.item ?? film()), kind: 'live' },
        route: HLSJS,
        marks: { input: 100, request: 100, firstFrame: 150 },
      },
      {
        info: { accountId: ACCOUNT, itemKey: keyOf(entries[1]?.item ?? film()), kind: 'live' },
        route: HLSJS,
        marks: { input: 1_150, settled: 1_550, request: 1_550, firstFrame: 1_580 },
      },
    ]);
  });
});

describe('engine events (DESIGN.md §7)', () => {
  async function playing(spec: Spec, ctx = ch(0)) {
    const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
    const done = spec.pc.play(ctx);
    await flush();
    engine.firstFrame();
    await done;
    return engine;
  }

  it('pause and playing while playing set paused, whoever paused (a platform pause counts)', async () => {
    const spec = specs.open();
    const engine = await playing(spec, FILM);
    engine.emit('pause', undefined);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    engine.emit('playing', undefined);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('pause, playing, error, ended and stall during starting change nothing: load() decides', async () => {
    const spec = specs.open();
    void spec.pc.play(ch(0));
    await flush();
    const before = spec.pc.state.get();
    const engine = spec.h.hlsjs.engine;
    engine.emit('pause', undefined);
    engine.emit('playing', undefined);
    engine.emit('error', { kind: 'network' });
    engine.emit('ended', undefined);
    engine.emit('stall', undefined);
    await flush();
    expect(spec.pc.state.get()).toBe(before);
  });

  it('a stall that ends with playing before 8 s changes nothing (PLY-01b counts it, §7.1)', async () => {
    const spec = specs.open();
    const engine = await playing(spec);
    const before = spec.pc.state.get();
    engine.emit('stall', undefined);
    await spec.h.time.run(7_999);
    engine.emit('playing', undefined);
    // Past the 8 s, under the watchdog's 30 s (§9.1).
    await spec.h.time.run(20_000);
    expect(spec.pc.state.get()).toBe(before);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'debug',
      message: 'playback: stall',
      fields: { kind: 'live', id: '101', engine: 'hlsjs' },
    });
  });

  it('ended on a live stream starts recovery (PLY-01b, §7.1)', async () => {
    const spec = specs.open();
    const engine = await playing(spec);
    engine.emit('ended', undefined);
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(spec.observed.releasing).toEqual([]);
  });

  it('tracks updates the tracks store during starting and playing', async () => {
    const spec = specs.open();
    void spec.pc.play(ch(0));
    await flush();
    const engine = spec.h.hlsjs.engine;
    engine.emit('tracks', { audio: [{ id: 'a1', kind: 'audio' }], text: [] });
    expect(spec.pc.tracks.get().audio.map((t) => t.id)).toEqual(['a1']);
    engine.firstFrame();
    await flush();
    engine.emit('tracks', {
      audio: [
        { id: 'a1', kind: 'audio' },
        { id: 'a2', kind: 'audio' },
      ],
      text: [],
    });
    expect(spec.pc.tracks.get().audio.map((t) => t.id)).toEqual(['a1', 'a2']);
  });

  it('timeupdate feeds the position store', async () => {
    const spec = specs.open();
    const engine = await playing(spec, FILM);
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 12);
    expect(spec.pc.position.get()).toEqual({ current: 12, duration: 5_400 });
  });

  it('events from a released engine or a superseded attempt change nothing', async () => {
    const spec = specs.open();
    const engine = await playing(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    void spec.pc.play(FILM);
    await flush();
    // The channel's listeners went with its detach, while its release still runs.
    expect(engine.listenerCount()).toBe(0);
    engine.emit('error', { kind: 'network' });
    engine.emit('pause', undefined);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    engine.finishRelease();
    await flush();
    await spec.pc.stop('back');
    engine.emit('ended', undefined);
    spec.h.html5.engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });
});
