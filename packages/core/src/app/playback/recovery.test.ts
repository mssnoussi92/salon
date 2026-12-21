// Recovery, the long-pause reload and the busy retry (PLY-01b; DESIGN.md §4.2 T9–T13, §7.1, §7.3;
// PRD US-24, US-46, US-47 AC3; 03 §4.5, §6.1; ADR-0005 §1). On the harness's fakes and the fake
// clock; every spec ends with ./testing/spec.ts's checks: never two streams open (each try
// re-acquires after the release), nothing open or requested after stop(), no timer left, no URL.
import { afterEach, describe, expect, it } from 'vitest';
import { appError, type AppError } from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { LONG_PAUSE_MS, type FailureClassifier } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3);
const ch = (index: number): PlayContext => liveContext(entries, index);
const FILM = vodContext(film());

/** Every state the controller writes, by name (`recovering n`, `releasing(reason)`). */
function trace(spec: Spec): string[] {
  const seen: string[] = [];
  spec.pc.state.subscribe((st) => {
    if (st.s === 'releasing') seen.push(`releasing(${st.reason})`);
    else if (st.s === 'recovering') seen.push(`recovering ${String(st.attempt)}`);
    else seen.push(st.s);
  });
  return seen;
}

const engineOf = (spec: Spec, ctx: PlayContext): FakePlayerEngine =>
  ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;

/** `ctx` played to its first frame; the engine that plays it. */
async function watching(ctx: PlayContext, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open(options);
  const engine = engineOf(spec, ctx);
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  return spec;
}

const loads = (engine: FakePlayerEngine): string[] =>
  engine.calls.filter((c) => c.startsWith('load') || c === 'release');

const errorOf = (spec: Spec): AppError | null => {
  const st = spec.pc.state.get();
  return st.s === 'failed' ? st.error : null;
};

describe('recovery: a stall, an error, a live end (T9; US-24 AC1, US-46 AC1)', () => {
  it('a live stall over 8 s: released at once, the original URL again after 1 s, playing again (T9, T12)', async () => {
    const spec = await watching(ch(0));
    const engine = spec.h.hlsjs.engine;
    const seen = trace(spec);
    engine.emit('stall', undefined);
    await spec.h.time.run(7_999);
    expect(spec.pc.state.get().s).toBe('playing');
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1, ctx: ch(0) });
    // The lease is free for the wait (03 §4.5): nothing open, nothing asked yet.
    expect(spec.lease.holder.get()).toBeNull();
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(999);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(loads(engine)).toEqual([
      'load 101.m3u8 muted=false at=-',
      'release',
      'load 101.m3u8 muted=false at=-',
    ]);
    expect(spec.lease.holder.get()).toMatchObject({ engine: 'hlsjs' });
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    engine.firstFrame();
    await flush();
    expect(seen).toEqual(['recovering 1', 'playing']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false, muted: false });
    // Not a new start, and nothing was released to the observer: one playback.
    expect(spec.observed.started).toHaveLength(1);
    expect(spec.observed.releasing).toEqual([]);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: recovering',
      fields: {
        kind: 'live',
        id: '101',
        engine: 'hlsjs',
        cause: 'stall',
        error: undefined,
        httpStatus: undefined,
      },
    });
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: recovered',
      fields: { kind: 'live', id: '101', engine: 'hlsjs', try: 1 },
    });
  });

  it('a film stalled over 10 s comes back at the last position, with the sound as it was (US-46 AC1)', async () => {
    const spec = await watching(vodContext(film(), 600), { startsMuted: true });
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 1_234.5);
    engine.emit('stall', undefined);
    await spec.h.time.run(9_999);
    expect(spec.pc.state.get().s).toBe('playing');
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    // The seek bar keeps the place meanwhile.
    expect(spec.pc.position.get()).toEqual({ current: 1_234.5, duration: 5_400 });
    await spec.h.time.run(1_000);
    expect(engine.calls.slice(-1)).toEqual(['load 201.mp4 muted=true at=1234.5']);
    expect(spec.pc.position.get()).toEqual({ current: 1_234.5, duration: 5_400 });
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: true });
    expect(spec.pc.position.get()).toEqual({ current: 1_234.5, duration: 5_400 });
  });

  it('an engine error, and a live stream that ends, recover at once (no stall count)', async () => {
    const film1 = await watching(FILM);
    film1.h.html5.engine.emit('error', { kind: 'network', mediaErrorCode: 2 });
    await flush();
    expect(film1.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(film1.h.logger.entries).toContainEqual(
      expect.objectContaining({
        message: 'playback: recovering',
        fields: expect.objectContaining({ cause: 'error', error: 'network' }) as unknown,
      }),
    );
    const live = await watching(ch(0));
    live.h.hlsjs.engine.emit('ended', undefined);
    await flush();
    expect(live.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });

  it('a short stall, a stall while paused, and a stall counted twice start nothing early', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    engine.emit('stall', undefined);
    await spec.h.time.run(9_000);
    engine.emit('playing', undefined);
    engine.emit('stall', undefined);
    await spec.h.time.run(9_000);
    // A second `waiting` (a seek during the stall) keeps the first one's start.
    engine.emit('stall', undefined);
    await spec.h.time.run(500);
    expect(spec.pc.state.get().s).toBe('playing');
    // The user's pause ends the count; a stall while paused counts nothing.
    spec.pc.togglePause();
    engine.emit('stall', undefined);
    await spec.h.time.run(20_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    spec.pc.togglePause();
    engine.emit('stall', undefined);
    await spec.h.time.run(10_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });
});

describe('the three tries (T11, T13; US-24 AC1, AC2)', () => {
  it('waits 1, 2 then 4 s, releasing before each wait and resolving each time; then releasing(error) → failed', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 300);
    const seen = trace(spec);
    engine.emit('error', { kind: 'network' });
    for (const [n, wait] of [
      [1, 1_000],
      [2, 2_000],
      [3, 4_000],
    ] as const) {
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: n });
      await spec.h.time.run(wait - 1);
      expect(spec.h.provider.calls).toHaveLength(n);
      expect(spec.h.meter.openCount).toBe(0);
      await spec.h.time.run(1);
      expect(spec.h.provider.calls).toHaveLength(n + 1);
      expect(engine.calls.slice(-1)).toEqual(['load 201.mp4 muted=false at=300']);
      engine.failLoad({ kind: 'network' });
      await flush();
    }
    expect(seen).toEqual([
      'recovering 1',
      'recovering 2',
      'recovering 3',
      'releasing(error)',
      'failed',
    ]);
    expect(errorOf(spec)).toEqual({ code: 'STREAM_FAILED', op: 'play' });
    // AC2: it stops retrying by itself; the observer heard one end, at the last position.
    const asked = spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;
    await spec.h.time.run(60_000);
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(asked);
    expect(spec.observed.releasing).toEqual([
      expect.objectContaining({ reason: 'error', at: { current: 300, duration: 5_400 } }),
    ]);
  });

  it('a try with no first frame in 15 s, or whose URL can’t be resolved, counts as failed', async () => {
    const spec = await watching(ch(0));
    const engine = spec.h.hlsjs.engine;
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    await spec.h.time.run(15_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 2 });
    expect(engine.calls.slice(-1)).toEqual(['release']);
    spec.h.provider.failNext(appError('PROVIDER_UNREACHABLE', 'play'));
    await spec.h.time.run(2_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 3 });
    spec.h.provider.failNext(appError('PROVIDER_UNREACHABLE', 'play'));
    await spec.h.time.run(4_000);
    expect(errorOf(spec)).toEqual({ code: 'PROVIDER_UNREACHABLE', op: 'play' });
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['error']);
  });

  it('a try that plays ends recovery: a later error starts again at try 1', async () => {
    const spec = await watching(ch(0));
    const engine = spec.h.hlsjs.engine;
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    engine.failLoad({ kind: 'network' });
    await spec.h.time.run(2_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get().s).toBe('playing');
    engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });
});

describe('cancelled at once (US-24 AC3; US-47 AC1, AC4)', () => {
  it('a zap during the wait: released as zap, no further try, the next channel after the settle', async () => {
    const spec = await watching(ch(0));
    const engine = spec.h.hlsjs.engine;
    engine.emit('error', { kind: 'network' });
    await flush();
    const seen = trace(spec);
    spec.pc.zap(1);
    expect(seen).toEqual(['releasing(zap)', 'idle']);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
    await spec.h.time.run(400);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: '102' } } });
    expect(spec.h.provider.calls.map((c) => c.target.id)).toEqual(['101', '102']);
    await spec.h.time.run(10_000);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['zap']);
  });

  it('Stop during a try’s load: released, idle, nothing asked after', async () => {
    const spec = await watching(ch(0));
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    expect(spec.h.meter.openCount).toBe(1);
    const seen = trace(spec);
    await spec.pc.stop('back');
    expect(seen).toEqual(['releasing(back)', 'idle']);
    expect(spec.lease.holder.get()).toBeNull();
    const asked = spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;
    await spec.h.time.run(30_000);
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(asked);
    expect(spec.h.provider.calls).toHaveLength(2);
  });

  it('the page hidden during the wait, and a newer play() during a try, end recovery', async () => {
    const hidden = await watching(FILM);
    hidden.h.html5.engine.emit('error', { kind: 'network' });
    await flush();
    const seen = trace(hidden);
    hidden.h.lifecycle.fire('hidden');
    await flush();
    expect(seen).toEqual(['releasing(hidden)', 'idle']);
    await hidden.h.time.run(10_000);
    expect(hidden.h.provider.calls).toHaveLength(1);

    const newer = await watching(ch(0));
    newer.h.hlsjs.engine.emit('error', { kind: 'network' });
    await newer.h.time.run(1_000);
    const order = trace(newer);
    const next = newer.pc.play(FILM);
    await flush();
    newer.h.html5.engine.firstFrame();
    await next;
    expect(order).toEqual(['releasing(zap)', 'starting', 'playing']);
    await newer.h.time.run(10_000);
    expect(newer.h.provider.calls.map((c) => c.target.id)).toEqual(['101', '101', '201']);
  });

  it('a newer play() during the wait releases as zap, then starts (T13, T16)', async () => {
    const spec = await watching(ch(0));
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await flush();
    const seen = trace(spec);
    const next = spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.firstFrame();
    await next;
    expect(seen).toEqual(['releasing(zap)', 'starting', 'playing']);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['zap']);
  });

  it('Back during the wait: idle with the position emptied, not the film’s last one (CHORE-UI-9)', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 1_234);
    engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.position.get()).toEqual({ current: 1_234, duration: 5_400 });
    await spec.pc.stop('back');
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.position.get()).toEqual({ current: 0 });
    // The film keeps its place for Continue watching all the same.
    expect(spec.observed.positions.slice(-1)).toEqual([
      expect.objectContaining({ moment: 'back', at: { current: 1_234, duration: 5_400 } }),
    ]);
  });

  it('a newer play() during the wait: the next item starts from 0, not the film’s place', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 1_234);
    engine.emit('error', { kind: 'network' });
    await flush();
    const seen: number[] = [];
    spec.pc.state.subscribe((st) => {
      if (st.s === 'starting') seen.push(spec.pc.position.get().current);
    });
    const next = spec.pc.play(ch(0));
    await flush();
    expect(seen).toEqual([0]);
    spec.h.hlsjs.engine.firstFrame();
    await next;
  });

  it('play() of the same channel while it recovers adopts the new context: no new request', async () => {
    const spec = await watching(ch(0));
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await flush();
    const again = { ...ch(0), langHint: ['fr'] as const };
    await spec.pc.play(again);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1, ctx: again });
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1_000);
    expect(spec.h.provider.calls).toHaveLength(2);
  });
});

describe('"Still watching?" through recovery (US-47 AC2; DESIGN.md §9)', () => {
  it('the live idle count runs on while it recovers; no answer stops it, and nothing is asked after', async () => {
    const timings = { watchdogMs: 0, liveIdleMs: 5_000, stillWatchingMs: 3_000 };
    const spec = await watching(ch(0), { timings });
    spec.h.time.advance(4_000);
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: 8_000 });
    const seen = trace(spec);
    await spec.h.time.run(3_000);
    expect(seen).toEqual(['releasing(idle-timeout)', 'idle']);
    expect(spec.pc.stillWatching.get()).toBeNull();
    await spec.h.time.run(30_000);
    expect(spec.h.provider.calls).toHaveLength(2);
  });
});

describe('the long pause (T10; US-46 AC2)', () => {
  it('Play after more than 5 min paused: the original URL again, at the paused position, playing', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 1_800);
    spec.pc.togglePause();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    await spec.h.time.run(LONG_PAUSE_MS + 1);
    const seen = trace(spec);
    spec.pc.togglePause();
    // At once (US-46): the reload under way, the old stream no longer heard.
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    await flush();
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(loads(engine)).toEqual([
      'load 201.mp4 muted=false at=-',
      'release',
      'load 201.mp4 muted=false at=1800',
    ]);
    expect(spec.pc.position.get()).toEqual({ current: 1_800, duration: 5_400 });
    engine.firstFrame();
    await flush();
    expect(seen.filter((st) => st !== 'starting')).toEqual(['playing']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(spec.observed.started).toHaveLength(1);
    expect(spec.observed.releasing).toEqual([]);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: reopen',
      fields: { kind: 'movie', id: '201', engine: 'html5', why: 'long-pause' },
    });
  });

  it('a pause of 5 min or less resumes the same stream; live never reloads', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    await spec.h.time.run(LONG_PAUSE_MS);
    spec.pc.togglePause();
    await flush();
    expect(spec.h.provider.calls).toHaveLength(1);
    expect(engine.calls.slice(-1)).toEqual(['play']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });

    // A platform pause of a channel (live can't be paused by the user, LIVE-20) resumes as it is.
    const live = await watching(ch(0));
    live.h.hlsjs.engine.emit('pause', undefined);
    await live.h.time.run(LONG_PAUSE_MS + 1);
    live.pc.togglePause();
    await flush();
    expect(live.h.provider.calls).toHaveLength(1);
  });

  it('Back while the reopen loads keeps the paused position, not the new engine’s 0', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', 1_800);
    spec.pc.togglePause();
    await spec.h.time.run(LONG_PAUSE_MS + 1);
    spec.pc.togglePause();
    await flush();
    await spec.pc.stop('back');
    expect(spec.observed.releasing).toEqual([
      expect.objectContaining({ reason: 'back', at: { current: 1_800, duration: 5_400 } }),
    ]);
  });

  it('Pause while the long pause’s reopen loads: it ends paused (CHORE-UI-9)', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    await spec.h.time.run(LONG_PAUSE_MS + 1);
    spec.pc.togglePause();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    spec.pc.togglePause();
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(spec.h.provider.calls).toHaveLength(2);
  });

  it('a paused film that fails recovers paused (§7.3)', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(engine.calls.slice(-1)).toEqual(['pause']);
  });
});

describe('the busy retry (03 §6.1 ACCOUNT_BUSY; PRD §5.5 "1-connection limit")', () => {
  const busy = (retryAfterMs?: number) => () =>
    Promise.resolve(
      appError('ACCOUNT_BUSY', 'play', retryAfterMs === undefined ? {} : { retryAfterMs }),
    );

  it('a refused start is tried once more after 3 s, still "starting" to the player meanwhile', async () => {
    const spec = specs.open({ deps: { classify: busy() } });
    const engine = spec.h.html5.engine;
    const seen = trace(spec);
    const done = spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    expect(spec.lease.holder.get()).toBeNull();
    await spec.h.time.run(2_999);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1);
    expect(spec.h.provider.calls).toHaveLength(2);
    engine.firstFrame();
    await done;
    expect(seen).toEqual(['starting', 'releasing(error)', 'starting', 'playing']);
    expect(spec.observed.started).toHaveLength(1);
  });

  it('busy again: failed with ACCOUNT_BUSY; the classifier’s own delay wins', async () => {
    const spec = specs.open({ deps: { classify: busy(5_000) } });
    const engine = spec.h.html5.engine;
    const done = spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'network' });
    await spec.h.time.run(4_999);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1);
    engine.failLoad({ kind: 'network' });
    await done;
    expect(errorOf(spec)).toEqual({ code: 'ACCOUNT_BUSY', op: 'play', retryAfterMs: 5_000 });
    await spec.h.time.run(30_000);
    expect(spec.h.provider.calls).toHaveLength(2);
  });

  it('a start that may have been refused (no status to say so, BUG-PLY-13): one quiet retry too, then its own code; the hint is in no state', async () => {
    const classify: FailureClassifier = () =>
      Promise.resolve({ ...appError('STREAM_FAILED', 'play'), maybeRefused: true });
    const spec = specs.open({ deps: { classify } });
    const engine = spec.h.html5.engine;
    const seen = trace(spec);
    const done = spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
    await spec.h.time.run(2_999);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1);
    expect(spec.h.provider.calls).toHaveLength(2);
    engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
    await done;
    expect(errorOf(spec)).toEqual(appError('STREAM_FAILED', 'play'));
    expect(seen).toEqual([
      'starting',
      'releasing(error)',
      'starting',
      'releasing(error)',
      'failed',
    ]);
    const messages = spec.h.logger.entries.map((e) => e.message);
    expect(messages.filter((m) => m === 'playback: failed, one retry')).toHaveLength(1);
    expect(messages).not.toContain('playback: account busy, one retry');
    await spec.h.time.run(30_000);
    expect(spec.h.provider.calls).toHaveLength(2);
  });

  it('none after recovery’s three tries, and a zap or Stop during the wait cancels it', async () => {
    const recovered = await watching(ch(0), { deps: { classify: busy() } });
    const engine = recovered.h.hlsjs.engine;
    engine.emit('error', { kind: 'network' });
    for (const wait of [1_000, 2_000, 4_000]) {
      await recovered.h.time.run(wait);
      engine.failLoad({ kind: 'network' });
      await flush();
    }
    expect(errorOf(recovered)?.code).toBe('ACCOUNT_BUSY');
    await recovered.h.time.run(10_000);
    expect(recovered.h.provider.calls).toHaveLength(4);

    const stopped = specs.open({ deps: { classify: busy() } });
    void stopped.pc.play(FILM);
    await flush();
    stopped.h.html5.engine.failLoad({ kind: 'network' });
    await flush();
    await stopped.pc.stop('back');
    expect(stopped.pc.state.get()).toEqual({ s: 'idle' });
    await stopped.h.time.run(10_000);
    expect(stopped.h.provider.calls).toHaveLength(1);
  });
});
