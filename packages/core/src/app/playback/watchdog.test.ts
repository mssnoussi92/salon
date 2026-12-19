// The GA-4 watchdog (DESIGN.md §9.1; 03 §1.4 GA-4; PRD US-47 AC1, AC4; PLY-01e): a `playing`
// stream the user didn't pause, with no `timeupdate` and no input for 30 s, is released as if the
// page were hidden. On the controller's fake clock; the fake engines send a `timeupdate` only when
// a spec emits one. Shared end-of-spec checks (no stream open or requested after the stop, no
// timer left): ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayContext } from '../../ports/index.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { LIVE_IDLE_MS, STILL_WATCHING_MS, WATCHDOG_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3);
const CHANNEL = liveContext(entries, 0);
const FILM = vodContext(film(), 600);
const HOUR = 60 * 60 * 1000;

async function watching(ctx: PlayContext = CHANNEL, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open({ load: 'frame', ...options });
  await spec.pc.play(ctx);
  return spec;
}

const engineOf = (spec: Spec, ctx: PlayContext): FakePlayerEngine =>
  ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;

/** A playing stream: a `timeupdate` every `stepMs` for `ms`, its position moving with it. */
function play(spec: Spec, engine: FakePlayerEngine, ms: number, stepMs = 1_000): void {
  for (let t = 0; t < ms; t += stepMs) {
    spec.h.time.advance(stepMs);
    engine.emit('timeupdate', engine.position() + stepMs / 1_000);
  }
}

describe('the watchdog (DESIGN.md §9.1; GA-4)', () => {
  it('30 s with no timeupdate and no input releases a playing channel as hidden, and logs it', async () => {
    const spec = await watching();
    spec.h.time.advance(WATCHDOG_MS - 1);
    expect(spec.pc.state.get().s).toBe('playing');
    spec.h.time.advance(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    expect(spec.h.hlsjs.engine.calls.slice(-1)).toEqual(['release']);
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.lease.holder.get()).toBeNull();
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['hidden']);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: watchdog',
      fields: { kind: 'live', id: '101', engine: 'hlsjs', quietMs: WATCHDOG_MS },
    });
    // US-47 AC4: nothing is asked again, and nothing restarts it.
    const asked = spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;
    await spec.h.time.run(HOUR);
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(asked);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });

  it('a film keeps its position: the observer gets the last timeupdate before the detach', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    play(spec, engine, 5_000);
    spec.h.time.advance(WATCHDOG_MS);
    expect(spec.observed.releasing).toEqual([
      expect.objectContaining({ reason: 'hidden', at: { current: 605, duration: 5_400 } }),
    ]);
  });

  it('timeupdates keep a playing stream: hours of a film, one timer at a time', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    for (let i = 0; i < 3 * 60; i += 1) {
      play(spec, engine, 60_000);
      expect(spec.h.time.pending()).toBe(1);
    }
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(spec.observed.releasing).toEqual([]);
  });

  it('input keeps it too: a stuck picture with someone pressing keys stays, then goes 30 s after the last press', async () => {
    // A picture that stops with no `waiting` (a stall would start recovery after 8 s, §7.1).
    const spec = await watching();
    for (let i = 0; i < 6; i += 1) {
      spec.h.time.advance(20_000);
      expect(spec.h.input.press('down')).toBe(false);
    }
    expect(spec.pc.state.get().s).toBe('playing');
    spec.h.time.advance(WATCHDOG_MS - 1);
    expect(spec.pc.state.get().s).toBe('playing');
    spec.h.time.advance(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
  });

  it('the user-driven calls count as input (unmute, seek, tracks)', async () => {
    const spec = await watching(FILM);
    spec.h.time.advance(20_000);
    spec.pc.seekBy(10);
    spec.h.time.advance(20_000);
    spec.pc.selectAudio('none');
    spec.h.time.advance(20_000);
    expect(spec.pc.state.get().s).toBe('playing');
    spec.h.time.advance(10_000);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
  });

  it('a pause the platform made counts: released 30 s after the last sign of life', async () => {
    for (const ctx of [CHANNEL, FILM]) {
      const spec = await watching(ctx);
      const engine = engineOf(spec, ctx);
      play(spec, engine, 10_000);
      engine.pause();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
      spec.h.time.advance(WATCHDOG_MS - 1);
      expect(spec.pc.state.get().s).toBe('playing');
      spec.h.time.advance(1);
      expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    }
  });

  it('a pause the user made does not: a film paused for an hour stays, with no timer', async () => {
    const spec = await watching(FILM);
    spec.pc.togglePause();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(spec.h.time.pending()).toBe(0);
    spec.h.time.advance(HOUR);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(spec.observed.releasing).toEqual([]);
  });

  it('playing again after the user’s pause starts a fresh count', async () => {
    const spec = await watching(FILM);
    spec.pc.togglePause();
    spec.h.time.advance(HOUR);
    spec.pc.togglePause();
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    spec.h.time.advance(WATCHDOG_MS - 1);
    expect(spec.pc.state.get().s).toBe('playing');
    spec.h.time.advance(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
  });

  it('a refused resume keeps the user’s pause: nothing is released', async () => {
    const spec = await watching(FILM);
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    engine.playBlocked = true;
    spec.pc.togglePause();
    await spec.h.time.run(HOUR);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
  });

  it('the user’s pause ends with the stream: the next one is watched again', async () => {
    const spec = await watching(FILM);
    spec.pc.togglePause();
    await spec.pc.play(vodContext(film('202')));
    spec.h.html5.engine.pause();
    spec.h.time.advance(WATCHDOG_MS);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
  });

  it('not while starting (the 15 s start timeout covers it), nor once released', async () => {
    const spec = specs.open();
    void spec.pc.play(CHANNEL);
    await spec.h.time.run(14_000);
    expect(spec.pc.state.get().s).toBe('starting');
    await spec.h.time.run(2_000);
    expect(spec.pc.state.get().s).toBe('failed');
    const stopped = await watching(FILM);
    await stopped.pc.stop('back');
    expect(stopped.h.time.pending()).toBe(0);
    for (const each of [spec, stopped]) {
      expect(each.h.logger.entries.map((e) => e.message)).not.toContain('playback: watchdog');
    }
  });

  it('with "Still watching?": 4 h of live with its timeupdates opens the dialog, and the watchdog stays quiet', async () => {
    const spec = await watching();
    const engine = spec.h.hlsjs.engine;
    play(spec, engine, LIVE_IDLE_MS, 10_000);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: LIVE_IDLE_MS + STILL_WATCHING_MS });
    expect(spec.pc.state.get().s).toBe('playing');
    play(spec, engine, STILL_WATCHING_MS, 10_000);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'idle-timeout' });
    expect(spec.h.logger.entries.map((e) => e.message)).not.toContain('playback: watchdog');
  });

  it('timings.watchdogMs moves it, and 0 turns it off', async () => {
    const short = await watching(CHANNEL, { timings: { watchdogMs: 5_000 } });
    short.h.time.advance(5_000);
    expect(short.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    const off = await watching(FILM, { timings: { watchdogMs: 0 } });
    expect(off.h.time.pending()).toBe(0);
    off.h.time.advance(HOUR);
    expect(off.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });
});
