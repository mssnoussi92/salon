// US-46 acceptance: film recovery (PRD US-46 AC1–AC3, PLY-14; 03 §4.5; DESIGN.md §4.2 T9–T12,
// T10, T21, §7.1, §7.3; AGENTS.md rule 4). PLY-01b built the recovery and the long-pause reload,
// BUG-SEEK-1 the reopen's recovery (their specs: recovery.test.ts, seek.test.ts); this file holds
// the story to its words for a film and an episode, on the harness's fakes and the fake clock: a
// stall of 10 s (not 9.999) or a network or media error, then three tries after 1, 2 and 4 s, each
// asking for the original URL again (a fresh token) with the old stream let go first, each loading
// where the film stopped (±2 s; here exactly); "This video stopped" after the third, nothing more by
// itself; Play after more than 5 minutes paused reloads at the paused place, and a reload that gives
// no first frame goes on as recovery there; leaving the player at any moment ends it, nothing asked
// after. Every spec ends with ./testing/spec.ts's checks: never two streams open, nothing open or
// asked after stop(), no timer left, and no URL or account in a log line, a store value or an
// observer payload (AC3: the tokenised URL is never kept).
import { afterEach, describe, expect, it } from 'vitest';
import { appError, type AppError } from '../../domain/index.ts';
import type { EngineError, PlayContext, PlayTarget, ReleaseReason } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import { describeError } from '../errors/table.ts';
import { createFailureClassifier } from './classify.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { episode, film, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { LONG_PAUSE_MS, RECOVERY_WAITS_MS, START_TIMEOUT_MS, STALL_VOD_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const FILM = vodContext(film());
const EPISODE = vodContext(episode());
/** Where the film was when it stopped: its last `timeupdate`. */
const AT = 1_234.5;
/** The fake html5 engine's film: 90 minutes. */
const DURATION = 5_400;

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

/** What `resolvePlayback` gets for `ctx`: the item, never a URL kept from before (AC3). */
function targetOf(ctx: PlayContext): PlayTarget {
  const { kind, id, container } = ctx.item;
  if (kind === 'series' || kind === 'live') throw new Error('a film or an episode');
  return container === undefined ? { kind, id } : { kind, id, container };
}

/** The stream log as the provider would see it: `request 201.mp4`, `detached 201.mp4`. */
const streamLog = (spec: Spec): string[] => spec.h.meter.events.map((e) => `${e.type} ${e.target}`);

/** Stream requests so far, on every engine. */
const requests = (spec: Spec): number =>
  spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;

const loads = (engine: FakePlayerEngine): string[] =>
  engine.calls.filter((c) => c.startsWith('load') || c === 'release');

const errorOf = (spec: Spec): AppError | null => {
  const st = spec.pc.state.get();
  return st.s === 'failed' ? st.error : null;
};

/** Within ±2 s of `at` (AC1, AC2): the fakes load exactly there, so this is the story's bound. */
function near(sec: number, at: number): void {
  expect(Math.abs(sec - at)).toBeLessThanOrEqual(2);
}

/** The root's classifier (apps/web): 03 §6.3 with the session's account check, here Active. */
const rootClassifier = () =>
  createFailureClassifier({
    online: writable(true),
    check: () => Promise.resolve({ state: 'active' as const }),
  });

/** `ctx` played to its first frame on html5, then `AT` seconds in; the engine. */
async function watching(
  ctx: PlayContext = FILM,
  options: SpecOptions = {},
): Promise<{ spec: Spec; engine: FakePlayerEngine }> {
  const spec = specs.open(options);
  const engine = spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  spec.h.time.advance(1_000);
  engine.emit('timeupdate', AT);
  expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  return { spec, engine };
}

/** Paused at `AT` for `ms`; the engine. */
async function pausedFor(ms: number, options: SpecOptions = {}) {
  const { spec, engine } = await watching(FILM, options);
  spec.pc.togglePause();
  expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
  await spec.h.time.run(ms);
  return { spec, engine };
}

describe('AC1: stalled more than 10 s, or a network or media error: the original URL again, at the last position (±2 s)', () => {
  it.each([
    ['a film', FILM, '201.mp4'],
    ['an episode', EPISODE, '301.mkv'],
  ])(
    '%s stalled: "Reconnecting… (1 of 3)" at 10 s, not before; the old stream let go at once; 1 s later its original URL again, loaded where it stopped; playing on there',
    async (_name, ctx, file) => {
      const { spec, engine } = await watching(ctx);
      const seen = trace(spec);
      engine.emit('stall', undefined);
      await spec.h.time.run(STALL_VOD_MS - 1);
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
      expect(spec.h.meter.openCount).toBe(1);
      await spec.h.time.run(1);
      // The player's "Reconnecting… (1 of 3)": the state names the try; the seek bar keeps the place.
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1, ctx });
      expect(spec.pc.position.get()).toEqual({ current: AT, duration: DURATION });
      // Released at once, so the provider has the wait to free the slot (03 §4.5); saved first.
      expect(spec.lease.holder.get()).toBeNull();
      expect(spec.h.meter.openCount).toBe(0);
      expect(spec.observed.positions.slice(-1)).toEqual([
        expect.objectContaining({ moment: 'recovering', at: { current: AT, duration: DURATION } }),
      ]);
      await spec.h.time.run(999);
      expect(spec.h.provider.calls).toHaveLength(1);
      await spec.h.time.run(1);
      // The original target resolved again (a fresh token), its stream asked at the place.
      expect(spec.h.provider.calls.map((c) => c.target)).toEqual([targetOf(ctx), targetOf(ctx)]);
      expect(loads(engine).slice(-1)).toEqual([`load ${file} muted=false at=${String(AT)}`]);
      expect(streamLog(spec)).toEqual([`request ${file}`, `detached ${file}`, `request ${file}`]);
      engine.firstFrame();
      await flush();
      expect(seen).toEqual(['recovering 1', 'playing']);
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false, muted: false });
      near(spec.pc.position.get().current, AT);
      // It loaded there: no seek after the first frame. One playback for the observer.
      expect(engine.calls.filter((c) => c.startsWith('seek'))).toEqual([]);
      expect(spec.observed.started).toHaveLength(1);
      expect(spec.observed.releasing).toEqual([]);
    },
  );

  it.each([
    ['a network error', { kind: 'network', mediaErrorCode: 2 }],
    ['a media error', { kind: 'decode', mediaErrorCode: 3 }],
    ['a refused byte range', { kind: 'http', httpStatus: 403 }],
  ] satisfies [string, EngineError][])(
    '%s: "Reconnecting…" at once, with no 10-s count; the try 1 s later at the last position',
    async (_name, error) => {
      const { spec, engine } = await watching();
      engine.emit('error', error);
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
      expect(spec.h.meter.openCount).toBe(0);
      await spec.h.time.run(1_000);
      expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=${String(AT)}`]);
      engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
      near(spec.pc.position.get().current, AT);
    },
  );

  it('three tries after 1, 2 and 4 s, each at the place it stopped, nothing held between them; then "This video stopped" with Try again and Back, nothing more by itself', async () => {
    const { spec, engine } = await watching(FILM, { deps: { classify: rootClassifier() } });
    const seen = trace(spec);
    const t0 = spec.h.time.time();
    engine.emit('error', { kind: 'network', mediaErrorCode: 2 });
    await flush();
    const tries: number[] = [];
    // Try 1's stream fails, try 2 shows no first frame in 15 s, try 3's stream fails.
    for (const [i, wait] of RECOVERY_WAITS_MS.entries()) {
      const before = spec.h.provider.calls.length;
      await spec.h.time.run(wait - 1);
      expect(spec.h.provider.calls).toHaveLength(before);
      expect(spec.h.meter.openCount).toBe(0);
      expect(spec.lease.holder.get()).toBeNull();
      expect(spec.pc.position.get()).toEqual({ current: AT, duration: DURATION });
      await spec.h.time.run(1);
      expect(spec.h.provider.calls).toHaveLength(before + 1);
      tries.push(spec.h.time.time() - t0);
      expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=${String(AT)}`]);
      expect(spec.pc.position.get()).toEqual({ current: AT, duration: DURATION });
      if (i === 1) await spec.h.time.run(START_TIMEOUT_MS);
      else engine.failLoad({ kind: 'network', mediaErrorCode: 2 });
      await flush();
    }
    expect(tries).toEqual([1_000, 3_000, 22_000]);
    expect(spec.h.provider.calls.map((c) => c.target)).toEqual(
      Array.from({ length: 4 }, () => targetOf(FILM)),
    );
    expect(streamLog(spec)).toEqual(
      Array.from({ length: 4 }, () => ['request 201.mp4', 'detached 201.mp4']).flat(),
    );
    expect(seen).toEqual([
      'recovering 1',
      'recovering 2',
      'recovering 3',
      'releasing(error)',
      'failed',
    ]);
    // After the first frame, with the account Active and no refusal by status: the stream stopped
    // (US-24's reading, §6.5), worded for a film: "This video stopped", Try again, Back.
    const error = errorOf(spec);
    expect(error).toEqual(appError('STREAM_FAILED', 'play'));
    const panel = describeError(error ?? appError('UNKNOWN', 'play'), { afterPlay: true });
    expect(panel.condition).toBe('stream-stopped');
    expect(panel.actions).toEqual(['retry', 'back']);
    // Its place is kept for Try again and Continue watching (US-40): the last position, never 0.
    expect(spec.observed.releasing).toEqual([
      expect.objectContaining({ reason: 'error', at: { current: AT, duration: DURATION } }),
    ]);
    expect(spec.observed.positions.slice(-1)).toEqual([
      expect.objectContaining({ moment: 'error', at: { current: AT, duration: DURATION } }),
    ]);
    await spec.h.time.run(120_000);
    expect(spec.h.provider.calls).toHaveLength(4);
    // Try again from the panel: the player asks for the film at its last position.
    const again = spec.pc.play({ ...FILM, startAtSec: AT });
    await flush();
    expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=${String(AT)}`]);
    engine.firstFrame();
    await again;
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
  });

  it('a later stall starts again at try 1, from where the film stopped that time', async () => {
    const { spec, engine } = await watching();
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_VOD_MS + 1_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    spec.h.time.advance(20_000);
    engine.emit('timeupdate', AT + 20);
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_VOD_MS);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(spec.pc.position.get()).toEqual({ current: AT + 20, duration: DURATION });
    await spec.h.time.run(1_000);
    expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=${String(AT + 20)}`]);
  });
});

describe('AC2: paused more than 5 min, Play reloads from the original URL at the paused position', () => {
  it('5 min and 1 ms: at once the film opens again at the paused place, the old stream let go before its original URL is asked again; exactly 5 min plays the same stream', async () => {
    const { spec, engine } = await pausedFor(LONG_PAUSE_MS);
    spec.pc.togglePause();
    await flush();
    expect(spec.h.provider.calls).toHaveLength(1);
    expect(engine.calls.slice(-1)).toEqual(['play']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });

    spec.pc.togglePause();
    await spec.h.time.run(LONG_PAUSE_MS + 1);
    const seen = trace(spec);
    const calls = engine.calls.length;
    spec.pc.togglePause();
    // At once: the reload under way, the head at the paused place (the seek bar's Loading marker).
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', ctx: FILM });
    expect(spec.pc.position.get()).toEqual({ current: AT, duration: DURATION });
    await flush();
    expect(spec.h.provider.calls.map((c) => c.target)).toEqual([targetOf(FILM), targetOf(FILM)]);
    // Never a play() of the old stream (its token may be gone), and released before the request.
    expect(engine.calls.slice(calls).filter((c) => c === 'play')).toEqual([]);
    expect(loads(engine).slice(-2)).toEqual([
      'release',
      `load 201.mp4 muted=false at=${String(AT)}`,
    ]);
    expect(streamLog(spec)).toEqual(['request 201.mp4', 'detached 201.mp4', 'request 201.mp4']);
    engine.firstFrame();
    await flush();
    expect(seen.filter((s) => s !== 'starting')).toEqual(['playing']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    near(spec.pc.position.get().current, AT);
    expect(spec.observed.started).toHaveLength(1);
    expect(spec.observed.releasing).toEqual([]);
  });

  it('Pause, Play or a seek pressed while the old stream is still let go: no second reload; it ends as asked last, at the place asked last', async () => {
    const { spec, engine } = await pausedFor(LONG_PAUSE_MS + 1);
    // The engine takes its time to let the old stream go (the html5 engine waits for `emptied`).
    engine.releaseMode = 'hold';
    spec.pc.togglePause();
    await flush();
    expect(engine.releasing).toBe(true);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    // Pause again, then Play, then Pause, and +60 s: the reload's own pause and place.
    spec.pc.togglePause();
    spec.pc.togglePause();
    spec.pc.togglePause();
    spec.pc.seekBy(60);
    await flush();
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(engine.calls.filter((c) => c.startsWith('seek'))).toEqual([]);
    expect(spec.pc.position.get()).toEqual({ current: AT + 60, duration: DURATION });
    engine.finishRelease();
    await flush();
    expect(loads(engine).slice(-1)).toEqual([
      `load 201.mp4 muted=false at=${String(AT + 60)} paused`,
    ]);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    near(spec.pc.position.get().current, AT + 60);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(spec.h.meter.maxOpen).toBe(1);
  });

  it.each([
    ['its stream fails (the old slot not yet free)', 'fail'],
    ['it shows no first frame in 15 s', 'timeout'],
  ] as const)(
    'a reload where %s goes on as recovery at the paused place, never the start’s failure',
    async (_name, how) => {
      const { spec, engine } = await pausedFor(LONG_PAUSE_MS + 1, {
        deps: { classify: rootClassifier() },
      });
      const seen = trace(spec);
      spec.pc.togglePause();
      await flush();
      if (how === 'fail') engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
      else await spec.h.time.run(START_TIMEOUT_MS);
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
      expect(spec.pc.position.get()).toEqual({ current: AT, duration: DURATION });
      expect(spec.h.meter.openCount).toBe(0);
      await spec.h.time.run(1_000);
      expect(loads(engine).slice(-1)).toEqual([`load 201.mp4 muted=false at=${String(AT)}`]);
      engine.firstFrame();
      await flush();
      expect(seen.filter((s) => s !== 'starting')).toEqual(['recovering 1', 'playing']);
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
      // No "Account in use" for the film this account was playing, and no busy retry.
      expect(spec.h.logger.entries.map((e) => e.message)).not.toContain(
        'playback: account busy, one retry',
      );
      expect(spec.h.provider.calls).toHaveLength(3);
    },
  );
});

describe('one stream at a time, and leaving the player ends it (AGENTS.md rule 4; US-47 AC3, AC4)', () => {
  it('a try asks for the stream only once the old one is detached, however long the engine takes', async () => {
    const { spec, engine } = await watching();
    engine.releaseMode = 'hold';
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_VOD_MS);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(engine.releasing).toBe(true);
    await spec.h.time.run(10_000);
    expect(spec.h.provider.calls).toHaveLength(1);
    engine.releaseMode = 'now';
    engine.finishRelease();
    await flush();
    // The wait starts once nothing is held.
    await spec.h.time.run(999);
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(1);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(streamLog(spec)).toEqual(['request 201.mp4', 'detached 201.mp4', 'request 201.mp4']);
    expect(spec.h.meter.maxOpen).toBe(1);
  });

  /** Brings a film that stalled to one moment of its recovery. */
  const moments: [string, (spec: Spec, engine: FakePlayerEngine) => Promise<void>][] = [
    [
      'the 10-s count',
      async (spec, engine) => {
        engine.emit('stall', undefined);
        await spec.h.time.run(5_000);
      },
    ],
    [
      'the wait before a try',
      async (spec, engine) => {
        engine.emit('stall', undefined);
        await spec.h.time.run(STALL_VOD_MS + 500);
      },
    ],
    [
      'a try’s resolve',
      async (spec, engine) => {
        spec.h.provider.hold = true;
        engine.emit('stall', undefined);
        await spec.h.time.run(STALL_VOD_MS + 1_000);
        expect(spec.h.provider.heldCount).toBe(1);
      },
    ],
    [
      'a try’s load',
      async (spec, engine) => {
        engine.emit('stall', undefined);
        await spec.h.time.run(STALL_VOD_MS + 1_000);
        expect(engine.loading).toBe(true);
      },
    ],
    [
      'the long pause’s reload',
      async (spec) => {
        spec.pc.togglePause();
        await spec.h.time.run(LONG_PAUSE_MS + 1);
        spec.pc.togglePause();
        await flush();
      },
    ],
  ];

  it.each(
    moments.flatMap(([moment, reach]) =>
      (['back', 'hidden'] as const).map((reason) => [moment, reason, reach] as const),
    ),
  )(
    'during %s, %s: idle at once, nothing held, nothing asked after, the place kept',
    async (_moment, reason: ReleaseReason, reach) => {
      const { spec, engine } = await watching();
      await reach(spec, engine);
      const seen = trace(spec);
      const asked = requests(spec);
      if (reason === 'hidden') spec.h.lifecycle.fire('hidden');
      else void spec.pc.stop(reason);
      await flush();
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
      expect(seen.slice(-2)).toEqual([`releasing(${reason})`, 'idle']);
      expect(spec.lease.holder.get()).toBeNull();
      expect(spec.h.meter.openCount).toBe(0);
      // A held resolve that answers later loads nothing; no timer asks again.
      spec.h.provider.hold = false;
      spec.h.provider.releaseHeld();
      await spec.h.time.run(120_000);
      expect(requests(spec)).toBe(asked);
      // The place where it stopped, for Continue watching (US-40 AC1), never 0.
      expect(spec.observed.releasing).toEqual([
        expect.objectContaining({ reason, at: { current: AT, duration: DURATION } }),
      ]);
      expect(spec.observed.positions.slice(-1)).toEqual([
        expect.objectContaining({ moment: reason, at: { current: AT, duration: DURATION } }),
      ]);
      expect(spec.pc.position.get()).toEqual({ current: 0 });
    },
  );

  it.each([
    [
      'after Play on a long pause',
      async (spec: Spec, engine: FakePlayerEngine) => {
        spec.pc.togglePause();
        await spec.h.time.run(LONG_PAUSE_MS + 1);
        engine.releaseMode = 'hold';
        spec.pc.togglePause();
        await flush();
        expect(engine.releasing).toBe(true);
        return ['request 201.mp4', 'detached 201.mp4'];
      },
    ],
    [
      'during a try’s load',
      async (spec: Spec, engine: FakePlayerEngine) => {
        engine.emit('stall', undefined);
        await spec.h.time.run(STALL_VOD_MS + 1_000);
        expect(engine.loading).toBe(true);
        engine.releaseMode = 'hold';
        return ['request 201.mp4', 'detached 201.mp4', 'request 201.mp4', 'detached 201.mp4'];
      },
    ],
  ])(
    'Back %s, the engine slow to let go: releasing until the stream is gone, then idle; nothing asked after',
    async (_moment, reach) => {
      const { spec, engine } = await watching();
      const log = await reach(spec, engine);
      const stopped = spec.pc.stop('back');
      await flush();
      expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'back' });
      engine.finishRelease();
      await stopped;
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
      await spec.h.time.run(120_000);
      expect(streamLog(spec)).toEqual(log);
      expect(spec.observed.releasing).toEqual([
        expect.objectContaining({ reason: 'back', at: { current: AT, duration: DURATION } }),
      ]);
    },
  );
});
