// The PlaybackController: construction, the US-47 state machine and the lease guarantees
// (DESIGN.md §3–§5; PRD US-20 AC4, US-47; ADR-0005 §1; 03 §4.5, §4.9, §6.3). Every spec runs on
// the harness's fakes and the fake clock, and ends with the shared checks of ./testing/spec.ts:
// never two streams open, nothing open or requested after stop(), no URL in any log or value.
import { afterEach, describe, expect, it } from 'vitest';
import { AppFailure, appError } from '../../domain/index.ts';
import type { LeaseHolder, PlaybackState, StreamLease } from '../../ports/index.ts';
import { createStateCell } from './state.ts';
import { flush } from './testing/fake-clock.ts';
import { createFakeLogger } from './testing/fake-platform.ts';
import {
  ACCOUNT,
  HLSJS,
  HTML5,
  channelList,
  film,
  keyOf,
  liveContext,
  vodContext,
} from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(5);
const ch = (index: number) => liveContext(entries, index);
const FILM = vodContext(film());

/** Every state the controller writes, by name (with the reason for `releasing`). */
function trace(spec: Spec): string[] {
  const seen: string[] = [];
  spec.pc.state.subscribe((st) => {
    seen.push(st.s === 'releasing' ? `releasing(${st.reason})` : st.s);
  });
  return seen;
}

/** Whether `p` has settled by now. */
async function settledYet(p: Promise<unknown>): Promise<boolean> {
  let done = false;
  void p.then(() => {
    done = true;
  });
  await flush();
  return done;
}

/** Plays a live channel (hls.js) or a film (html5) to its first frame. */
async function toPlaying(spec: Spec, ctx = ch(0)): Promise<void> {
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
}

const requests = (spec: Spec): string[] => spec.h.meter.events.map((e) => `${e.type} ${e.target}`);

describe('construction and wiring (DESIGN.md §3)', () => {
  it('starts idle, with no banner, position { current: 0 }, empty tracks, no "Still watching?"', () => {
    const { pc } = specs.open();
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(pc.banner.get()).toBeNull();
    expect(pc.position.get()).toEqual({ current: 0 });
    expect(pc.tracks.get()).toEqual({
      audio: [],
      text: [],
      audioId: null,
      textId: null,
      audioBy: 'engine',
      textBy: 'engine',
    });
    expect(pc.stillWatching.get()).toBeNull();
  });

  it('subscribes once to each Lifecycle event (hidden and frozen stop; visible and resumed let a start come, BUG-PLY-12), and once to InputSource', () => {
    const { h } = specs.open();
    expect(h.lifecycle.listenerCount()).toBe(4);
    expect(h.input.listenerCount()).toBe(1);
  });

  it('dispose() removes those listeners and cancels every timer it armed', async () => {
    const { h, pc } = specs.open();
    void pc.play(ch(0));
    await flush();
    pc.zap(1);
    expect(h.time.pending()).toBeGreaterThan(0);
    pc.dispose();
    expect(h.time.pending()).toBe(0);
    expect(h.lifecycle.listenerCount()).toBe(0);
    expect(h.input.listenerCount()).toBe(0);
  });

  it('never consumes an input event: its listener returns nothing', () => {
    const { h } = specs.open();
    expect(h.input.press('ok')).toBe(false);
    expect(h.input.press('channelUp')).toBe(false);
  });

  it('creates no engine and resolves no URL before the first play()', async () => {
    const { h, pc } = specs.open();
    pc.zap(1);
    pc.previousChannel();
    pc.togglePause();
    await pc.stop('back');
    expect(h.html5.created + h.hlsjs.created).toBe(0);
    expect(h.provider.calls).toEqual([]);
  });
});

describe('the state machine (DESIGN.md §4; US-47)', () => {
  it('writes each change through canTransition: a refused one throws with deps.strict (the harness)', () => {
    const logger = createFakeLogger();
    const cell = createStateCell({ log: logger.log, strict: true });
    const playing: PlaybackState = {
      s: 'playing',
      ctx: ch(0),
      route: HLSJS,
      paused: false,
      muted: false,
    };
    expect(() => cell.write(playing, cell.gen)).toThrow('refused transition idle → playing');
    expect(cell.store.get()).toEqual({ s: 'idle' });
    expect(cell.write({ s: 'starting', ctx: ch(0), route: HLSJS, since: 0 }, cell.gen)).toBe(true);
    expect(cell.store.get().s).toBe('starting');
  });

  it('without deps.strict, a refused write logs an error and keeps the old state', () => {
    const logger = createFakeLogger();
    const cell = createStateCell({ log: logger.log, strict: false });
    const failed: PlaybackState = {
      s: 'failed',
      ctx: ch(0),
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    };
    expect(cell.write({ s: 'starting', ctx: ch(0), route: HLSJS, since: 0 }, cell.gen)).toBe(true);
    expect(cell.write(failed, cell.gen)).toBe(false);
    expect(cell.store.get().s).toBe('starting');
    expect(logger.entries).toEqual([
      {
        level: 'error',
        message: 'playback: refused transition',
        fields: { from: 'starting', to: 'failed' },
      },
    ]);
  });

  it('drops a state write from a superseded attempt', async () => {
    const cell = createStateCell({ log: createFakeLogger().log, strict: true });
    const old = cell.next();
    cell.next();
    expect(cell.write({ s: 'starting', ctx: ch(0), route: HLSJS, since: 0 }, old)).toBe(false);
    expect(cell.store.get()).toEqual({ s: 'idle' });

    const spec = specs.open();
    const { h, pc } = spec;
    h.provider.hold = true;
    void pc.play(ch(0));
    h.provider.hold = false;
    void pc.play(ch(1));
    await flush();
    h.provider.releaseHeld();
    await flush();
    const st = pc.state.get();
    expect(st.s === 'starting' && st.ctx.item.id).toBe('102');
    expect(requests(spec)).toEqual(['request 102.m3u8']);
  });

  it('play(): idle → starting → playing on the first frame, and play() resolves then (T1, T5)', async () => {
    const spec = specs.open();
    const seen = trace(spec);
    const done = spec.pc.play(ch(0));
    expect(await settledYet(done)).toBe(false);
    expect(seen).toEqual(['starting']);
    spec.h.hlsjs.engine.firstFrame();
    expect(await settledYet(done)).toBe(true);
    expect(seen).toEqual(['starting', 'playing']);
    expect(spec.pc.state.get()).toEqual({
      s: 'playing',
      ctx: ch(0),
      route: HLSJS,
      paused: false,
      muted: false,
    });
  });

  it('starting names the route being tried and since = Clock.monotonic() at entry', async () => {
    const { h, pc } = specs.open();
    h.time.advance(1_234);
    void pc.play(ch(0));
    await flush();
    expect(pc.state.get()).toEqual({ s: 'starting', ctx: ch(0), route: HLSJS, since: 1_234 });
  });

  it('play() resolves on failed or when a newer play, committed zap or stop supersedes it; never rejects', async () => {
    const { h, pc } = specs.open();
    h.provider.failNext(appError('UNKNOWN', 'play'));
    await expect(pc.play(ch(0))).resolves.toBeUndefined();
    expect(pc.state.get().s).toBe('failed');

    const byPlay = pc.play(ch(1));
    await flush();
    void pc.play(ch(2));
    expect(await settledYet(byPlay)).toBe(true);

    const byZap = pc.play(ch(3));
    await flush();
    pc.zap(1);
    await h.time.run(400);
    expect(await settledYet(byZap)).toBe(true);

    const byStop = pc.play(ch(0));
    await flush();
    void pc.stop('back');
    expect(await settledYet(byStop)).toBe(true);
  });

  it('playing → playing is written only when paused or muted really changed (T7)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    const engine = spec.h.hlsjs.engine;
    engine.emit('playing', undefined);
    expect(seen).toEqual([]);
    engine.emit('pause', undefined);
    engine.emit('pause', undefined);
    expect(seen).toEqual(['playing']);
    engine.emit('playing', undefined);
    expect(seen).toEqual(['playing', 'playing']);
    spec.pc.unmute();
    expect(seen).toHaveLength(2);
  });

  it('stop() from playing: releasing(reason), then idle once the detach resolved (T8, T15)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const stopped = spec.pc.stop('back');
    expect(seen).toEqual(['releasing(back)']);
    expect(await settledYet(stopped)).toBe(false);
    spec.h.hlsjs.engine.finishRelease();
    await stopped;
    expect(seen).toEqual(['releasing(back)', 'idle']);
  });

  it('stop() from failed or idle: idle at once, nothing released (T20, T3)', async () => {
    const spec = specs.open();
    const seen = trace(spec);
    await spec.pc.stop('back');
    expect(seen).toEqual([]);
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(0));
    expect(seen).toEqual(['failed']);
    await spec.pc.stop('back');
    expect(seen).toEqual(['failed', 'idle']);
    expect(spec.h.hlsjs.engine.calls).toEqual([]);
  });

  it('a stop() during a release takes the newer reason and still ends idle (T14)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const first = spec.pc.stop('back');
    const second = spec.pc.stop('hidden');
    expect(seen).toEqual(['releasing(back)', 'releasing(hidden)']);
    spec.h.hlsjs.engine.finishRelease();
    await Promise.all([first, second]);
    expect(seen).toEqual(['releasing(back)', 'releasing(hidden)', 'idle']);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['back']);
  });

  it('a stop("ended") during a release keeps the reason under way (T14 refuses ended)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    void spec.pc.stop('back');
    void spec.pc.stop('ended');
    expect(seen).toEqual(['releasing(back)']);
    spec.h.hlsjs.engine.finishRelease();
    await flush();
    expect(seen).toEqual(['releasing(back)', 'idle']);
  });

  it('a newer play() during a release goes releasing → starting once its grant arrives (T16)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const stopped = spec.pc.stop('back');
    void spec.pc.play(ch(1));
    await flush();
    expect(seen).toEqual(['releasing(back)']);
    spec.h.hlsjs.engine.finishRelease();
    await stopped;
    await flush();
    expect(seen).toEqual(['releasing(back)', 'starting']);
    expect(requests(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 102.m3u8']);
  });

  it('failed → starting on play() (Retry) and on a settled zap (T18)', async () => {
    const spec = specs.open();
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(0));
    const seen = trace(spec);
    void spec.pc.play(ch(0));
    await flush();
    expect(seen).toEqual(['starting']);
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    expect(seen).toEqual(['starting', 'releasing(error)', 'failed']);
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(seen.slice(3)).toEqual(['starting']);
    const st = spec.pc.state.get();
    expect(st.s === 'starting' && st.ctx.item.id).toBe('102');
  });

  it('failed → failed when the next play() again finds no URL or route (T19)', async () => {
    const spec = specs.open();
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(0));
    const seen = trace(spec);
    spec.h.routes.live = [];
    await spec.pc.play(ch(0));
    expect(seen).toEqual(['failed']);
    const st = spec.pc.state.get();
    expect(st.s === 'failed' && st.error.code).toBe('FORMAT_UNSUPPORTED');
  });

  it('an engine error while playing takes T9 (recovering), not the failure path (PLY-01b)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await flush();
    expect(seen).toEqual(['recovering']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(spec.observed.releasing).toEqual([]);
  });
});

describe('the lease and the release() guarantees (DESIGN.md §5)', () => {
  it('never has two streams open: meter.maxOpen stays 1 through every scenario (G1)', async () => {
    const spec = specs.open();
    const { h, pc } = spec;
    h.hlsjs.engine.loadMode = 'frame';
    h.html5.engine.loadMode = 'frame';
    h.hlsjs.engine.releaseMode = 'hold';
    void pc.play(ch(0));
    await flush();
    pc.zap(1);
    pc.zap(1);
    await h.time.run(400);
    pc.previousChannel();
    void pc.play(FILM);
    await flush();
    h.hlsjs.engine.finishRelease();
    await flush();
    pc.zap(-1);
    await h.time.run(400);
    void pc.play(ch(4));
    await flush();
    h.hlsjs.engine.finishRelease();
    await flush();
    expect(h.meter.maxOpen).toBe(1);
    expect(h.meter.openCount).toBe(1);
  });

  it('a zap to B requests B only after A’s engine.release() resolved; a held release holds B (US-20 AC4)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const engine = spec.h.hlsjs.engine;
    engine.releaseMode = 'hold';
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    expect(engine.calls.slice(-1)[0]).toBe('release');
    expect(requests(spec)).toEqual(['request 101.m3u8']);
    await spec.h.time.run(5_000);
    expect(requests(spec)).toEqual(['request 101.m3u8']);
    engine.finishRelease();
    await flush();
    expect(requests(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 102.m3u8']);
  });

  it('play() of a film while a channel plays releases the channel before the film’s request', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    await toPlaying(spec, FILM);
    expect(requests(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 201.mp4']);
    expect(spec.observed.releasing.map((r) => [r.info.kind, r.reason])).toEqual([['live', 'zap']]);
  });

  it('the lease holder is { itemKey, via, engine } while starting and playing, null after stop', async () => {
    const spec = specs.open();
    void spec.pc.play(ch(0));
    await flush();
    const holder: LeaseHolder = {
      itemKey: keyOf(entries[0]?.item ?? film()),
      via: 'direct',
      engine: 'hlsjs',
    };
    expect(spec.lease.holder.get()).toEqual(holder);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.lease.holder.get()).toEqual(holder);
    await spec.pc.stop('back');
    expect(spec.lease.holder.get()).toBeNull();
  });

  it('stop() resolves only after engine.release() resolved; concurrent stops share that run (G2)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const engine = spec.h.hlsjs.engine;
    engine.releaseMode = 'hold';
    const first = spec.pc.stop('back');
    const second = spec.pc.stop('back');
    expect(await settledYet(Promise.race([first, second]))).toBe(false);
    expect(engine.calls.filter((c) => c === 'release')).toHaveLength(1);
    engine.finishRelease();
    await Promise.all([first, second]);
    expect(spec.h.meter.openCount).toBe(0);
  });

  it('stop() with nothing playing resolves at once and calls no engine', async () => {
    const spec = specs.open();
    expect(await settledYet(spec.pc.stop('back'))).toBe(true);
    expect(spec.h.hlsjs.engine.calls).toEqual([]);
    expect(spec.h.html5.engine.calls).toEqual([]);
  });

  it('after stop() no request reaches an engine, even if a late URL or first frame arrives (US-47 AC4, G3)', async () => {
    const spec = specs.open();
    const { h, pc } = spec;
    h.provider.hold = true;
    void pc.play(ch(0));
    await pc.stop('back');
    h.provider.releaseHeld();
    await flush();
    expect(h.meter.events).toEqual([]);

    h.provider.hold = false;
    void pc.play(FILM);
    await flush();
    await pc.stop('back');
    const before = h.meter.events.length;
    h.html5.engine.firstFrame();
    h.html5.engine.emit('playing', undefined);
    pc.togglePause();
    pc.seekTo(30);
    await flush();
    expect(h.meter.events.slice(before)).toEqual([]);
    expect(h.html5.engine.calls).toEqual(['load 201.mp4 muted=false at=-', 'release']);
    expect(pc.state.get()).toEqual({ s: 'idle' });
  });

  it('removes every listener it put on an engine when it detaches it', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    expect(spec.h.hlsjs.engine.listenerCount()).toBe(7);
    await toPlaying(spec, FILM);
    expect(spec.h.hlsjs.engine.listenerCount()).toBe(0);
    expect(spec.h.html5.engine.listenerCount()).toBe(7);
    await spec.pc.stop('back');
    expect(spec.h.html5.engine.listenerCount()).toBe(0);
  });

  it('a detach still running after timings.releaseWarnMs (2 s) logs one warning with the engine; the lease stays held until it resolves', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const stopped = spec.pc.stop('hidden');
    await spec.h.time.run(1_999);
    const warnings = () => spec.h.logger.entries.filter((e) => e.level === 'warn');
    expect(warnings()).toEqual([]);
    await spec.h.time.run(1);
    await spec.h.time.run(60_000);
    expect(warnings()).toEqual([
      {
        level: 'warn',
        message: 'playback: release is slow',
        fields: { engine: 'hlsjs', reason: 'hidden' },
      },
    ]);
    expect(spec.lease.holder.get()).not.toBeNull();
    spec.h.hlsjs.engine.finishRelease();
    await stopped;
    expect(spec.lease.holder.get()).toBeNull();
  });

  it('an attempt superseded while waiting for the lease is not granted and requests nothing', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const granted: (LeaseHolder | null)[] = [];
    spec.lease.holder.subscribe((holder) => granted.push(holder));
    void spec.pc.play(ch(1));
    await flush();
    void spec.pc.play(ch(2));
    await flush();
    spec.h.hlsjs.engine.finishRelease();
    await flush();
    expect(granted.map((g) => (g === null ? null : g.itemKey))).toEqual([
      null,
      keyOf(entries[2]?.item ?? film()),
    ]);
    expect(requests(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 103.m3u8']);
  });

  it('an attempt that receives its grant after it was superseded releases it at once (G4)', async () => {
    const base = specs.open();
    let onGrant = (): void => undefined;
    const lease: StreamLease = {
      holder: base.lease.holder,
      acquire: (holder, detach, signal) =>
        base.lease.acquire(holder, detach, signal).then((grant) => {
          onGrant();
          return grant;
        }),
    };
    const spec = specs.open({ deps: { lease } });
    onGrant = () => {
      onGrant = () => undefined;
      void spec.pc.stop('back');
    };
    await spec.pc.play(ch(0));
    await flush();
    expect(spec.h.hlsjs.engine.calls).toEqual(['release']);
    expect(spec.h.meter.events).toEqual([]);
    expect(base.lease.holder.get()).toBeNull();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });

  it('page hidden or frozen: stop("hidden"), engine.release() called within the event, position read first (US-47 AC1, G6)', async () => {
    for (const event of ['hidden', 'frozen'] as const) {
      const spec = specs.open();
      await toPlaying(spec, vodContext(film(), 30));
      spec.h.html5.engine.emit('timeupdate', 42);
      spec.h.html5.engine.releaseMode = 'hold';
      spec.h.lifecycle.fire(event);
      expect(spec.h.html5.engine.calls.slice(-1)[0]).toBe('release');
      expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
      expect(spec.observed.releasing).toEqual([
        {
          info: { accountId: ACCOUNT, itemKey: FILM.itemKey, kind: 'movie' },
          reason: 'hidden',
          at: { current: 42, duration: 5_400 },
        },
      ]);
      spec.h.html5.engine.finishRelease();
      await flush();
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    }
  });

  it('visible and resumed start nothing: only a new play() does, with a fresh URL (US-47 AC3)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    spec.h.lifecycle.fire('hidden');
    await flush();
    spec.h.lifecycle.fire('visible');
    spec.h.lifecycle.fire('resumed');
    await spec.h.time.run(10_000);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.provider.calls).toHaveLength(1);
    await toPlaying(spec);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(requests(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 101.m3u8']);
  });

  it('stop("account-switch") has released when it resolves, before the session closes (03 §4.9)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    spec.h.hlsjs.engine.releaseMode = 'hold';
    const switched = spec.pc.stop('account-switch').then(() => spec.h.meter.openCount);
    await flush();
    spec.h.hlsjs.engine.finishRelease();
    expect(await switched).toBe(0);
    expect(spec.lease.holder.get()).toBeNull();
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['account-switch']);
  });

  it('observer.releasing gets kind and ID, the reason and the last position before the detach; if it throws, the release goes on', async () => {
    const at: number[] = [];
    const spec = specs.open({
      deps: {
        observer: {
          releasing(info, reason, position) {
            at.push(position.current);
            expect([info.kind, info.itemKey, reason]).toEqual(['movie', FILM.itemKey, 'back']);
            throw new Error('observer bug');
          },
          started() {
            throw new Error('observer bug');
          },
        },
      },
    });
    await toPlaying(spec, vodContext(film(), 75));
    await spec.pc.stop('back');
    expect(at).toEqual([75]);
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.h.logger.entries.filter((e) => e.level === 'error')).toEqual([
      { level: 'error', message: 'playback: observer failed', fields: { hook: 'started' } },
      { level: 'error', message: 'playback: observer failed', fields: { hook: 'releasing' } },
    ]);
  });

  it('recovery’s last failed try releases first, then classifies with the lease free (03 §6.3)', async () => {
    const seen: string[] = [];
    const spec: Spec = specs.open({
      deps: {
        classify: (failure) => {
          seen.push(
            `holder ${spec.lease.holder.get() === null ? 'null' : 'held'}, open ${String(spec.h.meter.openCount)}`,
          );
          expect(failure).toEqual({ phase: 'playing', engine: { kind: 'decode' } });
          return Promise.resolve(appError('FORMAT_UNSUPPORTED', 'play'));
        },
      },
    });
    await toPlaying(spec);
    const engine = spec.h.hlsjs.engine;
    engine.emit('error', { kind: 'decode' });
    for (const wait of [1_000, 2_000, 4_000]) {
      await spec.h.time.run(wait);
      engine.failLoad({ kind: 'decode' });
      await flush();
    }
    expect(seen).toEqual(['holder null, open 0']);
    expect(spec.pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'FORMAT_UNSUPPORTED' },
    });
  });

  it('a VOD ended event releases with "ended" and ends idle', async () => {
    const spec = specs.open();
    await toPlaying(spec, FILM);
    const seen = trace(spec);
    spec.h.html5.engine.emit('ended', undefined);
    await flush();
    expect(seen).toEqual(['releasing(ended)', 'idle']);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['ended']);
  });

  it('a route fallback or muted retry re-acquires without releasing state and without observer.releasing', async () => {
    const spec = specs.open({ live: [HLSJS, HTML5] });
    const seen = trace(spec);
    // The muted start on the attached source is refused too: the muted reload re-acquires.
    spec.h.html5.engine.playBlocked = true;
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'cors' });
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'blocked' });
    await flush();
    spec.h.html5.engine.firstFrame();
    await flush();
    expect(seen).toEqual(['starting', 'starting', 'starting', 'playing']);
    expect(spec.observed.releasing).toEqual([]);
    expect(spec.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=false at=-', 'release']);
    expect(spec.h.html5.engine.calls).toEqual([
      'load 101.m3u8 muted=false at=-',
      'setMuted true',
      'play',
      'release',
      'load 101.m3u8 muted=true at=-',
    ]);
  });

  it('a resolve that fails while another channel plays releases it, then fails (T8, T17)', async () => {
    const spec = specs.open();
    await toPlaying(spec);
    const seen = trace(spec);
    spec.h.provider.failNext(new AppFailure(appError('UNKNOWN', 'play')).error);
    await spec.pc.play(ch(1));
    expect(seen).toEqual(['releasing(zap)', 'failed']);
    expect(spec.h.meter.openCount).toBe(0);
  });
});
