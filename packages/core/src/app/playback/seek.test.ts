// The far seek (BUG-SEEK-1; DESIGN.md §7.3, §10, T21): a place the engine holds is a plain seek; any
// other opens the stream again there with a fresh 302 under the lease, as do an error or a lasting
// stall just after a seek made in place; a reopen that gives no first frame goes on as recovery at
// the seek's place. On the harness's fakes and the fake clock; every spec ends with
// ./testing/spec.ts's checks: never two streams open, nothing after stop(), no timer, no URL.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayContext } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { SEEK_STALL_MS, SEEK_WATCH_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const FILM = vodContext(film());
/** What the fake html5 engine holds of the film: its first two minutes. */
const HELD: readonly (readonly [number, number])[] = [[0, 120]];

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

/** `ctx` played to its first frame, the engine holding HELD, 30 s in. */
async function watching(ctx: PlayContext = FILM, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open(options);
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  engine.held = HELD;
  spec.h.time.advance(1_000);
  engine.emit('timeupdate', 30);
  return spec;
}

const html5 = (spec: Spec): FakePlayerEngine => spec.h.html5.engine;
const loads = (engine: FakePlayerEngine): string[] =>
  engine.calls.filter((c) => c.startsWith('load') || c === 'release');

describe('a seek the engine holds stays in place (§10)', () => {
  it('seeks the stream itself: no release, no new request, the head moves at once', async () => {
    const spec = await watching();
    spec.pc.seekTo(90);
    expect(html5(spec).calls.slice(-1)).toEqual(['seek 90']);
    expect(spec.pc.position.get()).toEqual({ current: 90, duration: 5_400 });
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    await spec.h.time.run(SEEK_WATCH_MS + 1);
    expect(spec.h.provider.calls).toHaveLength(1);
    expect(loads(html5(spec))).toEqual(['load 201.mp4 muted=false at=-']);
  });

  it('an engine that can’t tell (no canSeekInPlace, as hls.js) seeks in place, as before', async () => {
    const spec = await watching();
    Object.defineProperty(html5(spec), 'canSeekInPlace', { value: undefined });
    spec.pc.seekTo(4_000);
    expect(html5(spec).calls.slice(-1)).toEqual(['seek 4000']);
    await flush();
    expect(spec.h.provider.calls).toHaveLength(1);
  });

  it('live never seeks', async () => {
    const live = liveContext(channelList(2), 0);
    const spec = await watching(live);
    spec.pc.seekTo(4_000);
    await flush();
    expect(spec.h.hlsjs.engine.calls.filter((c) => c.startsWith('seek'))).toEqual([]);
    expect(spec.h.provider.calls).toHaveLength(1);
  });
});

describe('a seek outside what it holds opens the stream again there (§7.3, BUG-SEEK-1)', () => {
  it('starting at once, the old stream let go before a fresh URL, then playing at the target', async () => {
    const spec = await watching();
    const engine = html5(spec);
    const seen = trace(spec);
    spec.pc.seekTo(2_700);
    // At once: the head at the target, the old stream paused and no longer heard.
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    expect(spec.pc.position.get()).toEqual({ current: 2_700, duration: 5_400 });
    expect(engine.calls.slice(-1)).toEqual(['pause']);
    expect(engine.calls).not.toContain('seek 2700');
    engine.emit('timeupdate', 31);
    expect(spec.pc.position.get()).toEqual({ current: 2_700, duration: 5_400 });
    await flush();
    // The original URL again (a fresh 302), loaded at the target after the release (G1).
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(loads(engine)).toEqual([
      'load 201.mp4 muted=false at=-',
      'release',
      'load 201.mp4 muted=false at=2700',
    ]);
    expect(spec.pc.position.get()).toEqual({ current: 2_700, duration: 5_400 });
    expect(spec.h.meter.openCount).toBe(1);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false, muted: false });
    expect(seen.filter((s) => s !== 'starting')).toEqual(['playing']);
    // One playback: no new start, no release told to the observer.
    expect(spec.observed.started).toHaveLength(1);
    expect(spec.observed.releasing).toEqual([]);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: reopen',
      fields: { kind: 'movie', id: '201', engine: 'html5', why: 'seek' },
    });
  });

  it('a paused film stays paused at the target; a muted one stays muted', async () => {
    const spec = await watching(FILM, { startsMuted: true });
    const engine = html5(spec);
    spec.pc.togglePause();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    spec.pc.seekTo(3_000);
    await flush();
    expect(loads(engine).slice(-1)).toEqual(['load 201.mp4 muted=true at=3000 paused']);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true, muted: true });
    expect(engine.calls.slice(-1)).toEqual(['pause']);
  });

  it('seekBy past what it holds does the same; seeks before the load move the place it loads at', async () => {
    const spec = await watching();
    spec.pc.seekBy(+150);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    expect(spec.pc.position.get()).toEqual({ current: 180, duration: 5_400 });
    spec.pc.seekBy(+10);
    spec.pc.seekBy(+10);
    expect(spec.pc.position.get()).toEqual({ current: 200, duration: 5_400 });
    spec.pc.seekTo(99_999);
    expect(spec.pc.position.get()).toEqual({ current: 5_400, duration: 5_400 });
    spec.pc.seekBy(-5_000);
    await flush();
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(loads(html5(spec)).slice(-1)).toEqual(['load 201.mp4 muted=false at=400']);
  });

  it('a seek once the load is asked waits for its first frame: in place if held, else once more', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.seekTo(2_700);
    await flush();
    spec.pc.seekTo(60);
    expect(spec.pc.position.get()).toEqual({ current: 60, duration: 5_400 });
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(engine.calls.slice(-1)).toEqual(['seek 60']);
    expect(spec.h.provider.calls).toHaveLength(2);

    spec.pc.seekTo(4_000);
    await flush();
    spec.pc.seekTo(4_500);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    expect(spec.pc.position.get()).toEqual({ current: 4_500, duration: 5_400 });
    expect(spec.h.provider.calls).toHaveLength(4);
    expect(loads(engine).slice(-2)).toEqual(['release', 'load 201.mp4 muted=false at=4500']);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(spec.h.meter.openCount).toBe(1);
  });

  it('Back while it reopens keeps the target, not 0, and loads nothing more', async () => {
    const spec = await watching();
    spec.pc.seekTo(2_700);
    await spec.pc.stop('back');
    expect(spec.observed.releasing).toEqual([
      expect.objectContaining({ reason: 'back', at: { current: 2_700, duration: 5_400 } }),
    ]);
    expect(spec.observed.positions.slice(-1)).toEqual([
      expect.objectContaining({ moment: 'back', at: { current: 2_700, duration: 5_400 } }),
    ]);
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(loads(html5(spec))).toEqual(['load 201.mp4 muted=false at=-', 'release']);
  });
});

describe('Play/Pause while a seek’s reopen loads sets how it ends (§7.3, CHORE-UI-9)', () => {
  it('a playing film paused before the load, or once it is asked: paused at its first frame', async () => {
    for (const when of ['before the load', 'during the load'] as const) {
      const spec = await watching();
      const engine = html5(spec);
      spec.pc.seekTo(2_700);
      if (when === 'during the load') await flush();
      spec.pc.togglePause();
      await flush();
      const asked = when === 'before the load' ? ' paused' : '';
      expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=2700${asked}`]);
      engine.firstFrame();
      await flush();
      expect(spec.pc.state.get(), when).toMatchObject({ s: 'playing', paused: true });
      expect(engine.calls.slice(-1), when).toEqual(['pause']);
      // The user's pause (§9.1): Play goes on with the same stream.
      spec.pc.togglePause();
      expect(engine.calls.slice(-1)).toEqual(['play']);
      expect(spec.h.provider.calls).toHaveLength(2);
    }
  });

  it('pressed twice: it plays, as it did; a paused film pressed once plays at its first frame', async () => {
    const twice = await watching();
    twice.pc.seekTo(2_700);
    twice.pc.togglePause();
    twice.pc.togglePause();
    await flush();
    html5(twice).firstFrame();
    await flush();
    expect(twice.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(html5(twice).calls.slice(-1)).not.toEqual(['pause']);

    const paused = await watching();
    paused.pc.togglePause();
    paused.pc.seekTo(3_000);
    await flush();
    paused.pc.togglePause();
    html5(paused).firstFrame();
    await flush();
    expect(paused.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('a reopen that goes on as recovery (T21) keeps the pause asked for', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.seekTo(2_700);
    await flush();
    spec.pc.togglePause();
    engine.failLoad({ kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    await spec.h.time.run(1_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
  });

  it('a first start, live and recovery still ignore it', async () => {
    const spec = specs.open();
    const done = spec.pc.play(FILM);
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    spec.pc.togglePause();
    html5(spec).firstFrame();
    await done;
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });

    const live = specs.open();
    const tuning = live.pc.play(liveContext(channelList(2), 0));
    await flush();
    live.pc.togglePause();
    live.h.hlsjs.engine.firstFrame();
    await tuning;
    expect(live.pc.state.get()).toMatchObject({ s: 'playing', paused: false });

    const recovering = await watching();
    html5(recovering).emit('error', { kind: 'network' });
    await flush();
    expect(recovering.pc.state.get()).toMatchObject({ s: 'recovering' });
    recovering.pc.togglePause();
    await recovering.h.time.run(1_000);
    html5(recovering).firstFrame();
    await flush();
    expect(recovering.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });
});

describe('a reopen that gives no first frame goes on as recovery at the target (T21)', () => {
  it('try 1 after 1 s at the target, and it plays', async () => {
    const spec = await watching();
    const engine = html5(spec);
    const seen = trace(spec);
    spec.pc.seekTo(2_700);
    await flush();
    engine.failLoad({ kind: 'network', mediaErrorCode: 2 });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    // The lease is free for the wait, and the head stays at the target.
    expect(spec.lease.holder.get()).toBeNull();
    expect(spec.pc.position.get()).toEqual({ current: 2_700, duration: 5_400 });
    await spec.h.time.run(1_000);
    expect(spec.h.provider.calls).toHaveLength(3);
    expect(loads(engine).slice(-1)).toEqual(['load 201.mp4 muted=false at=2700']);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(seen.filter((s) => s !== 'starting')).toEqual(['recovering 1', 'playing']);
    expect(spec.h.logger.entries).toContainEqual(
      expect.objectContaining({
        message: 'playback: recovering',
        fields: expect.objectContaining({ cause: 'seek', error: 'network' }) as unknown,
      }),
    );
  });

  it('three failed tries: failed after the first frame (phase playing), never a start’s busy retry', async () => {
    const failures: string[] = [];
    const spec = await watching(FILM, {
      deps: {
        classify: (failure) => {
          failures.push(failure.phase);
          return Promise.resolve({ code: 'STREAM_FAILED', op: 'play' });
        },
      },
    });
    const engine = html5(spec);
    const seen = trace(spec);
    spec.pc.seekTo(2_700);
    await flush();
    engine.failLoad({ kind: 'network' });
    for (const wait of [1_000, 2_000, 4_000]) {
      await spec.h.time.run(wait);
      expect(loads(engine).slice(-1)).toEqual(['load 201.mp4 muted=false at=2700']);
      engine.failLoad({ kind: 'network' });
      await flush();
    }
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(failures).toEqual(['playing']);
    expect(seen.filter((s) => s !== 'starting')).toEqual([
      'recovering 1',
      'recovering 2',
      'recovering 3',
      'releasing(error)',
      'failed',
    ]);
    // The failure keeps the target for Continue watching and Retry.
    expect(spec.observed.positions.slice(-1)).toEqual([
      expect.objectContaining({ moment: 'error', at: { current: 2_700, duration: 5_400 } }),
    ]);
  });

  it('a reopen that times out goes to recovery too', async () => {
    const spec = await watching(FILM, { timings: { startTimeoutMs: 5_000 } });
    spec.pc.seekTo(2_700);
    await spec.h.time.run(5_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });
});

describe('just after a seek made in place, an error or a lasting stall reopens (§7.3)', () => {
  it('an error within seekWatchMs: the stream opens again at the seek’s place, no recovering', async () => {
    const spec = await watching();
    const engine = html5(spec);
    const seen = trace(spec);
    spec.pc.seekTo(100);
    spec.h.time.advance(SEEK_WATCH_MS);
    engine.emit('error', { kind: 'network', mediaErrorCode: 2 });
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    await flush();
    expect(loads(engine).slice(-1)).toEqual(['load 201.mp4 muted=false at=100']);
    engine.firstFrame();
    await flush();
    expect(seen.filter((s) => s !== 'starting')).toEqual(['playing']);
    expect(spec.h.logger.entries).toContainEqual(
      expect.objectContaining({
        message: 'playback: reopen',
        fields: expect.objectContaining({ why: 'seek-error' }) as unknown,
      }),
    );
  });

  it('an error after the watch is recovery’s, as before (T9)', async () => {
    const spec = await watching();
    spec.pc.seekTo(100);
    spec.h.time.advance(SEEK_WATCH_MS + 1);
    html5(spec).emit('error', { kind: 'network' });
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });

  it('a stall within the watch reopens after seekStallMs; the seek’s own short wait doesn’t', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.seekTo(100);
    engine.emit('stall', undefined);
    await spec.h.time.run(SEEK_STALL_MS - 1);
    engine.emit('playing', undefined);
    await spec.h.time.run(10_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(spec.h.provider.calls).toHaveLength(1);

    spec.pc.seekTo(110);
    engine.emit('stall', undefined);
    await spec.h.time.run(SEEK_STALL_MS - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    await flush();
    expect(loads(engine).slice(-1)).toEqual(['load 201.mp4 muted=false at=110']);
  });

  it('a seek restarts a stall already counting, with the seek’s threshold', async () => {
    const spec = await watching();
    const engine = html5(spec);
    engine.emit('stall', undefined);
    await spec.h.time.run(9_000);
    spec.pc.seekTo(100);
    await spec.h.time.run(2_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    engine.emit('stall', undefined);
    await spec.h.time.run(SEEK_STALL_MS);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
  });
});
