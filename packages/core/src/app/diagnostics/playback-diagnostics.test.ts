// Playback in the perf log and the M8 counters (CORE-14; DIAG-10; PRD M2–M4, M8): the observer and
// the state watch on stand-ins, then on the real controller with the spec harness's fakes (whose
// end-of-spec checks run too: one stream, nothing open after stop, no URL in a value).
import { afterEach, describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import {
  writable,
  type PlayContext,
  type PlaybackRoute,
  type PlaybackState,
} from '../../ports/index.ts';
import { createFakeClock, flush } from '../playback/testing/fake-clock.ts';
import { HTML5, channelList, film, liveContext, vodContext } from '../playback/testing/fixtures.ts';
import { createSpecs } from '../playback/testing/spec.ts';
import type { PlaybackObserver } from '../playback/types.ts';
import { createDiagnosticsService } from './diagnostics-service.ts';
import { createLogger } from './logger.ts';
import type { PerfSpan } from './perf-log.ts';
import { createPlaybackDiagnostics, joinObservers } from './playback-diagnostics.ts';

function recorder() {
  const spans: PerfSpan[] = [];
  const calls: string[] = [];
  return {
    spans,
    calls,
    recordSpan: (span: PerfSpan) => spans.push(span),
    countStart: () => calls.push('started'),
    countFailure: (code: string, phase: string) => calls.push(`failed ${code} ${phase}`),
    recordError: (error: { code: string }) => calls.push(`error ${error.code}`),
  };
}

const FILM = vodContext(film());
const RESUMED = vodContext(film('202'), 600);
const CHANNEL = liveContext(channelList(3), 0);
const HLSJS_ROUTE: PlaybackRoute = { via: 'direct', engine: 'hlsjs', confidence: 'unknown' };
const info = (ctx: PlayContext) => ({
  accountId: ctx.accountId,
  itemKey: ctx.itemKey,
  kind: ctx.item.kind,
});
const playing = (ctx: PlayContext): PlaybackState => ({
  s: 'playing',
  ctx,
  route: HTML5,
  paused: false,
  muted: false,
});

describe('the observer: one perf event and one start per first frame', () => {
  it('a channel, a zap with its settle delay, a film; the provider’s id only, and the engine', () => {
    const r = recorder();
    const { observer } = createPlaybackDiagnostics(r);
    observer.started?.(
      info(CHANNEL),
      HLSJS_ROUTE,
      { input: 0, request: 120, firstFrame: 2_000 },
      CHANNEL,
    );
    observer.started?.(
      info(CHANNEL),
      HLSJS_ROUTE,
      {
        input: 5_000,
        settled: 5_400,
        request: 5_450,
        firstFrame: 7_000,
      },
      CHANNEL,
    );
    observer.started?.(
      info(FILM),
      HTML5,
      { input: 9_000, request: 9_200, firstFrame: 12_000 },
      FILM,
    );
    expect(r.spans).toEqual([
      {
        type: 'play-live',
        start: 0,
        request: 120,
        end: 2_000,
        kind: 'live',
        id: '101',
        engine: 'hlsjs',
      },
      {
        type: 'zap',
        start: 5_000,
        settled: 5_400,
        request: 5_450,
        end: 7_000,
        kind: 'live',
        id: '101',
        engine: 'hlsjs',
      },
      {
        type: 'play-vod',
        start: 9_000,
        request: 9_200,
        end: 12_000,
        kind: 'movie',
        id: '201',
        engine: 'html5',
      },
    ]);
    expect(JSON.stringify(r.spans)).not.toContain('provider.example');
    expect(r.calls).toEqual(['started', 'started', 'started']);
  });

  it('a film started at a saved position is a resume, once the state is watched', () => {
    const r = recorder();
    const diagnostics = createPlaybackDiagnostics(r);
    const marks = { input: 0, request: 10, firstFrame: 20 };
    // Unwatched: it can't tell.
    diagnostics.observer.started?.(info(RESUMED), HTML5, marks, RESUMED);
    const state = writable<PlaybackState>({ s: 'idle' });
    diagnostics.watch(state);
    state.set(playing(RESUMED));
    diagnostics.observer.started?.(info(RESUMED), HTML5, marks, RESUMED);
    // Another item playing now: not this one's position.
    state.set(playing(FILM));
    diagnostics.observer.started?.(info(RESUMED), HTML5, marks, RESUMED);
    expect(r.spans.map((span) => span.type)).toEqual(['play-vod', 'resume', 'play-vod']);
  });

  it('a route with no engine (a relay) records none', () => {
    const r = recorder();
    createPlaybackDiagnostics(r).observer.started?.(
      info(FILM),
      { via: 'relay', confidence: 'expected' },
      { input: 0, request: 10, firstFrame: 20 },
      FILM,
    );
    expect(r.spans[0]).not.toHaveProperty('engine');
  });
});

describe('the state watch: failures by code, before or after the first frame', () => {
  it('a start failure, a failure after playing, each once; the error kept', () => {
    const r = recorder();
    const diagnostics = createPlaybackDiagnostics(r);
    const state = writable<PlaybackState>({ s: 'idle' });
    const stop = diagnostics.watch(state);
    const failed = (ctx: PlayContext, code: 'STREAM_FAILED' | 'TITLE_REMOVED'): PlaybackState => ({
      s: 'failed',
      ctx,
      error: appError(code, 'play'),
      external: [],
    });
    state.set({ s: 'starting', ctx: FILM, route: HTML5, since: 0 });
    state.set(failed(FILM, 'TITLE_REMOVED'));
    state.set(playing(CHANNEL));
    state.set({ s: 'recovering', ctx: CHANNEL, attempt: 1 });
    const dropped = failed(CHANNEL, 'STREAM_FAILED');
    state.set(dropped);
    // The same value again is no new failure.
    diagnostics.watch(state);
    stop();
    state.set(failed(FILM, 'STREAM_FAILED'));
    expect(r.calls).toEqual([
      'failed TITLE_REMOVED start',
      'error TITLE_REMOVED',
      'failed STREAM_FAILED playing',
      'error STREAM_FAILED',
      'failed STREAM_FAILED start',
      'error STREAM_FAILED',
    ]);
  });

  it('a play that reached its first frame only through `started` counts as played', () => {
    const r = recorder();
    const diagnostics = createPlaybackDiagnostics(r);
    const state = writable<PlaybackState>(playing(FILM));
    diagnostics.watch(state);
    diagnostics.observer.started?.(
      info(FILM),
      HTML5,
      { input: 0, request: 1, firstFrame: 2 },
      FILM,
    );
    state.set({ s: 'failed', ctx: FILM, error: appError('STREAM_FAILED', 'play'), external: [] });
    expect(r.calls).toContain('failed STREAM_FAILED playing');
  });
});

describe('joinObservers', () => {
  it('calls each in order; one that throws doesn’t stop the others, and its error comes after', () => {
    const calls: string[] = [];
    const broken = new Error('a broken observer');
    const first: PlaybackObserver = {
      position: () => calls.push('first position'),
      started: () => {
        throw broken;
      },
    };
    const second: PlaybackObserver = {
      started: () => calls.push('second started'),
      releasing: () => calls.push('second releasing'),
    };
    const both = joinObservers(first, second);
    expect(() =>
      both.started?.(info(FILM), HTML5, { input: 0, request: 1, firstFrame: 2 }, FILM),
    ).toThrow(broken);
    both.releasing?.(info(FILM), 'back', { current: 1 });
    both.position?.(FILM, { current: 1 }, 'tick');
    expect(calls).toEqual(['second started', 'second releasing', 'first position']);
  });
});

describe('on the real controller (spec harness)', () => {
  const specs = createSpecs();
  afterEach(specs.verify);

  /** A controller on the harness, its observer and state feeding a memory-only service. */
  function open() {
    const service = createDiagnosticsService({
      clock: createFakeClock().clock,
      logger: createLogger({ thread: 'main', clock: createFakeClock().clock }),
    });
    const playback = createPlaybackDiagnostics(service);
    const spec = specs.open({ deps: { observer: playback.observer } });
    playback.watch(spec.pc.state);
    return { spec, service };
  }

  it('a channel, a zap and a film: their marks, the settle delay apart, the engines', async () => {
    const { spec, service } = open();
    const channel = liveContext(channelList(3), 0);
    const live = spec.pc.play(channel);
    await spec.h.time.run(150);
    spec.h.hlsjs.engine.firstFrame();
    await live;
    spec.pc.zap(1);
    await spec.h.time.run(400);
    await spec.h.time.run(1_000);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    const vod = spec.pc.play(FILM);
    await spec.h.time.run(2_000);
    spec.h.html5.engine.firstFrame();
    await vod;
    const { perf, counters } = service.snapshot();
    expect(perf).toMatchObject([
      { type: 'play-live', kind: 'live', id: '101', engine: 'hlsjs', totalMs: 150, networkMs: 150 },
      { type: 'zap', kind: 'live', id: '102', engine: 'hlsjs', settleMs: 400, networkMs: 1_000 },
      { type: 'play-vod', kind: 'movie', id: '201', engine: 'html5', totalMs: 2_000 },
    ]);
    expect(perf[1]?.totalMs).toBe(1_400);
    expect(counters.started).toBe(3);
    expect(JSON.stringify(service.snapshot())).not.toMatch(/provider\.example|USER|PASS/);
  });

  it('a start that fails counts against its code; it is in the last errors', async () => {
    const { spec, service } = open();
    spec.h.provider.failNext(appError('TITLE_REMOVED', 'play'));
    void spec.pc.play(FILM);
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed' });
    const { counters, errors, m8 } = service.snapshot();
    const code = errors[0]?.code;
    expect(code).toBeDefined();
    expect(counters.started).toBe(0);
    expect(counters.failed).toEqual(code === undefined ? {} : { [code]: 1 });
    expect(m8.started).toBe(0);
  });

  it('a stream that drops after playing counts apart from the starts', async () => {
    const { spec, service } = open();
    const done = spec.pc.play(CHANNEL);
    await flush();
    spec.h.hlsjs.engine.firstFrame();
    await done;
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    for (const wait of [1_000, 2_000, 4_000]) {
      await spec.h.time.run(wait);
      spec.h.hlsjs.engine.failLoad({ kind: 'network' });
      await flush();
    }
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed' });
    const { counters } = service.snapshot();
    expect(counters.started).toBe(1);
    expect(counters.failed).toEqual({});
    expect(Object.values(counters.dropped)).toEqual([1]);
  });
});
