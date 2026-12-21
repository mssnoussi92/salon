// "Still watching?" (DESIGN.md §9; PRD US-47 AC2; UX §4.11.2): 4 h of live playback with no input
// opens it, and 60 s with no answer stops playback. The fake engines send no `timeupdate` through
// those hours, so these specs turn the GA-4 watchdog off (§9.1); watchdog.test.ts shows the two
// together, with the `timeupdate`s a playing stream sends. Shared end-of-spec checks:
// ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayContext } from '../../ports/index.ts';
import { channelList, episode, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { LIVE_IDLE_MS, STILL_WATCHING_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3);
const ch = (index: number): PlayContext => liveContext(entries, index);
const HOUR = 60 * 60 * 1000;

async function watching(ctx: PlayContext = ch(0), options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open({
    load: 'frame',
    ...options,
    timings: { watchdogMs: 0, ...options.timings },
  });
  await spec.pc.play(ctx);
  return spec;
}

describe('"Still watching?" (DESIGN.md §9; US-47 AC2)', () => {
  it('opens 4 h after the last input during live playback, with deadline = now + 60 s', async () => {
    const spec = await watching();
    spec.h.time.advance(LIVE_IDLE_MS - 1);
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.h.time.advance(1);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: LIVE_IDLE_MS + STILL_WATCHING_MS });
    expect(spec.pc.state.get().s).toBe('playing');
  });

  it('any input event restarts the count, unconsumed; so do the user-driven calls', async () => {
    const spec = await watching();
    spec.h.time.advance(3 * HOUR);
    expect(spec.h.input.press('down')).toBe(false);
    spec.h.time.advance(3 * HOUR);
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.h.time.advance(HOUR);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: 7 * HOUR + STILL_WATCHING_MS });
    spec.pc.confirmStillWatching();

    const calls: ((s: Spec) => void)[] = [
      (s) => s.pc.togglePause(),
      (s) => s.pc.unmute(),
      (s) => s.pc.seekBy(10),
      (s) => s.pc.seekTo(10),
      (s) => s.pc.selectAudio('a1'),
      (s) => s.pc.selectText(null),
      (s) => s.pc.zap(1),
      (s) => s.pc.previousChannel(),
    ];
    for (const call of calls) {
      const each = await watching();
      each.h.time.advance(3 * HOUR);
      call(each);
      // 5 h after the start, 2 h after the call: it would be open had the call not counted.
      await each.h.time.run(2 * HOUR);
      expect(each.pc.stillWatching.get()).toBeNull();
    }
  });

  it('at the deadline with no answer, stops with idle-timeout and the stream is released', async () => {
    const spec = await watching();
    await spec.h.time.run(LIVE_IDLE_MS);
    await spec.h.time.run(STILL_WATCHING_MS - 1);
    expect(spec.pc.state.get().s).toBe('playing');
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.stillWatching.get()).toBeNull();
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['idle-timeout']);
    // The player stays open on "Playback stopped": CH+ steps from that channel (BUG-PLY-13).
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
  });

  it('confirmStillWatching() closes it and the count starts again from then', async () => {
    const spec = await watching();
    spec.h.time.advance(LIVE_IDLE_MS + 30_000);
    spec.pc.confirmStillWatching();
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.h.time.advance(LIVE_IDLE_MS - 1);
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.h.time.advance(1);
    expect(spec.pc.stillWatching.get()).not.toBeNull();
  });

  it('input while it is open does not close it', async () => {
    const spec = await watching();
    spec.h.time.advance(LIVE_IDLE_MS);
    spec.h.input.press('up');
    spec.pc.togglePause();
    expect(spec.pc.stillWatching.get()).not.toBeNull();
    await spec.h.time.run(STILL_WATCHING_MS);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });

  it('never opens for a film or an episode', async () => {
    for (const ctx of [vodContext(film()), vodContext(episode())]) {
      const spec = await watching(ctx);
      spec.h.time.advance(10 * HOUR);
      expect(spec.pc.stillWatching.get()).toBeNull();
      expect(spec.pc.state.get().s).toBe('playing');
      expect(spec.h.time.pending()).toBe(0);
    }
  });

  it('stop(), page hidden and a switch to a film close it and cancel its timers', async () => {
    const stopped = await watching();
    stopped.h.time.advance(LIVE_IDLE_MS);
    await stopped.pc.stop('back');
    expect(stopped.pc.stillWatching.get()).toBeNull();
    expect(stopped.h.time.pending()).toBe(0);

    const hidden = await watching();
    hidden.h.time.advance(LIVE_IDLE_MS);
    hidden.h.lifecycle.fire('hidden');
    expect(hidden.pc.stillWatching.get()).toBeNull();
    await hidden.h.time.run(0);
    expect(hidden.h.time.pending()).toBe(0);

    const switched = await watching();
    switched.h.time.advance(LIVE_IDLE_MS);
    await switched.pc.play(vodContext(film()));
    expect(switched.pc.stillWatching.get()).toBeNull();
    expect(switched.h.time.pending()).toBe(0);
    await switched.h.time.run(STILL_WATCHING_MS);
    expect(switched.pc.state.get().s).toBe('playing');
  });

  it('key presses arm no new timer: one timer per count, re-armed only when it fires early', async () => {
    const spec = await watching();
    expect(spec.h.time.pending()).toBe(1);
    for (let i = 0; i < 50; i += 1) {
      spec.h.time.advance(60_000);
      spec.h.input.press('down');
      expect(spec.h.time.pending()).toBe(1);
    }
  });

  it('the delays are timings.liveIdleMs and timings.stillWatchingMs', async () => {
    const spec = await watching(ch(0), { timings: { liveIdleMs: 1_000, stillWatchingMs: 100 } });
    spec.h.time.advance(1_000);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: 1_100 });
    await spec.h.time.run(100);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });
});
