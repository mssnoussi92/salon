// The page hidden (BUG-PLY-12; DESIGN.md §5.4; US-47 AC1, AC3, AC4; 05 §4.11.6 "Released (page
// hidden): nothing plays"). No stream starts while the Lifecycle says the page is hidden or frozen:
// a play() that comes then (a Next episode whose details came late, an autoplay) is refused at once,
// and a zap does nothing, until `visible` (or `resumed` after `frozen` alone), or until a key or a
// tap shows someone sees the page. A failure on screen stays through the page hidden: its words, its
// banner and its channel to zap from, as they were. On the harness's fakes and the fake clock; every
// spec ends with ./testing/spec.ts's checks.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlaybackState, PlayContext, Unsubscribe } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, episode, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import type { ActivitySource } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

type Failed = Extract<PlaybackState, { readonly s: 'failed' }>;

const entries = channelList(4);
const ch = (index: number): PlayContext => liveContext(entries, index);
const EPISODE = vodContext(episode('301'));
const NEXT_EPISODE = vodContext(episode('302'));
const HOUR = 60 * 60 * 1000;

const engineOf = (spec: Spec, ctx: PlayContext): FakePlayerEngine =>
  ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;

/** Stream requests so far, by file. */
const requested = (spec: Spec): string[] =>
  spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).map((e) => e.target);

/** `ctx` to its first frame on `spec`. */
async function play(spec: Spec, ctx: PlayContext): Promise<void> {
  const done = spec.pc.play(ctx);
  await flush();
  engineOf(spec, ctx).firstFrame();
  await done;
  expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ctx.itemKey } });
}

/** `ctx` started, its load refused: the failure's panel. */
async function failed(spec: Spec, ctx: PlayContext): Promise<Failed> {
  const done = spec.pc.play(ctx);
  await flush();
  engineOf(spec, ctx).failLoad({ kind: 'network' });
  await done;
  const st = spec.pc.state.get();
  if (st.s !== 'failed') throw new Error(`state ${st.s}, not failed`);
  return st;
}

/** A spec whose `tap()` is a tap or a click (`deps.activity`, platform-web's pointer events). */
function withTaps(options: SpecOptions = {}): { spec: Spec; tap: () => void } {
  let listener: (at: number) => void = () => undefined;
  const activity: ActivitySource = {
    subscribe(fn): Unsubscribe {
      listener = fn;
      return () => {
        listener = () => undefined;
      };
    },
  };
  const spec = specs.open({ ...options, deps: { ...options.deps, activity } });
  return {
    spec,
    tap: () => {
      listener(spec.h.time.time());
    },
  };
}

describe('a channel stopped by the page hidden is the one to zap from (BUG-PLY-13; DESIGN.md §8.1)', () => {
  it('playing, then hidden and shown again: CH+ plays the next one, and previous channel the one before', async () => {
    for (const [press, target] of [
      [(spec: Spec) => spec.pc.zap(1), 2],
      [(spec: Spec) => spec.pc.previousChannel(), 0],
    ] as const) {
      const spec = specs.open();
      await play(spec, ch(0));
      await play(spec, ch(1));
      spec.h.lifecycle.fire('hidden');
      await spec.h.time.run(0);
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
      expect(spec.pc.banner.get()).toBeNull();
      spec.h.lifecycle.fire('visible');
      press(spec);
      await spec.h.time.run(400);
      spec.h.hlsjs.engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(target) });
    }
  });

  it('a zap whose channel was still starting when the next press came, then hidden: from the last channel tuned', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', ctx: ch(1) });
    spec.pc.zap(1); // The press frees the slot at once (§8.2); channel 3 waits for the settle.
    spec.h.lifecycle.fire('hidden');
    await spec.h.time.run(0);
    spec.h.lifecycle.fire('visible');
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 1' });
  });

  it('while reconnecting, between two tries: from the channel reconnecting', async () => {
    const spec = specs.open();
    await play(spec, ch(1));
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering' });
    spec.h.lifecycle.fire('hidden');
    await spec.h.time.run(0);
    spec.h.lifecycle.fire('visible');
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 3' });
  });

  it('a play() refused while hidden: from the channel the screen moved to', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    spec.h.lifecycle.fire('hidden');
    await spec.pc.play(ch(2));
    spec.h.lifecycle.fire('visible');
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 4' });
  });
});

describe('no stream starts while the page is hidden (BUG-PLY-12 item 2)', () => {
  it('a Next episode whose details come after the page went: nothing resolved or asked, settled at once, still idle; shown again, Play asks once', async () => {
    const spec = specs.open();
    await play(spec, EPISODE);
    spec.h.lifecycle.fire('hidden');
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    const resolved = spec.h.provider.calls.length;

    let settled = false;
    void spec.pc.play(NEXT_EPISODE).then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(true);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.banner.get()).toBeNull();
    expect(spec.h.time.pending()).toBe(0);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: not started, the page is hidden',
      fields: { kind: 'episode', id: '302' },
    });
    await spec.h.time.run(HOUR);
    expect(spec.h.provider.calls).toHaveLength(resolved);
    expect(requested(spec)).toEqual(['301.mkv']);

    // The person is back: the player shows "Playback stopped", and Play again plays it.
    spec.h.lifecycle.fire('visible');
    await play(spec, NEXT_EPISODE);
    expect(spec.h.provider.calls).toHaveLength(resolved + 1);
    expect(requested(spec)).toEqual(['301.mkv', '302.mkv']);
  });

  it('a channel chosen during the hidden stop’s slow release: refused; idle once let go, nothing asked', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    const engine = spec.h.hlsjs.engine;
    engine.releaseMode = 'hold';
    spec.h.lifecycle.fire('hidden');
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    await spec.pc.play(ch(1));
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    engine.finishRelease();
    await spec.h.time.run(HOUR);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.lease.holder.get()).toBeNull();
    expect(spec.h.provider.calls).toHaveLength(1);
    expect(requested(spec)).toEqual(['101.m3u8']);
  });

  it('frozen, then resumed while still hidden: still nothing; only visible lets Play start', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    spec.h.lifecycle.fire('hidden');
    spec.h.lifecycle.fire('frozen');
    spec.h.lifecycle.fire('resumed');
    await spec.h.time.run(0);
    await spec.pc.play(ch(0));
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.provider.calls).toHaveLength(1);
    spec.h.lifecycle.fire('visible');
    await play(spec, ch(0));
    expect(requested(spec)).toEqual(['101.m3u8', '101.m3u8']);
  });

  it('frozen alone (no hidden before it): nothing until resumed', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    spec.h.lifecycle.fire('frozen');
    await spec.h.time.run(0);
    await spec.pc.play(ch(1));
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.provider.calls).toHaveLength(1);
    spec.h.lifecycle.fire('resumed');
    await play(spec, ch(1));
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
  });

  it('CH+, CH− and previous channel while hidden: no banner, no settle timer, nothing asked; shown again, they zap', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    const st = await failed(spec, ch(1));
    const banner = spec.pc.banner.get();
    spec.h.lifecycle.fire('hidden');
    spec.pc.zap(1);
    spec.pc.zap(-1);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()).toBe(banner);
    expect(spec.h.time.pending()).toBe(0);
    await spec.h.time.run(HOUR);
    expect(spec.pc.state.get()).toBe(st);
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);

    spec.h.lifecycle.fire('visible');
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 1' });
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(0).itemKey } });
  });

  it('a late play() of another item under a kept failure: the failure goes (T20), nothing asked; of the same item, it stays', async () => {
    const spec = specs.open();
    const st = await failed(spec, EPISODE);
    spec.h.lifecycle.fire('hidden');
    expect(spec.pc.state.get()).toBe(st);
    // Try again can't come from a hidden page; if it did, the failure's words would still be right.
    await spec.pc.play(EPISODE);
    expect(spec.pc.state.get()).toBe(st);
    // Next episode from the failure, its details late: the player moved on to it, so "Playback
    // stopped" with Play again, never the last episode's failure under the next one's title.
    await spec.pc.play(NEXT_EPISODE);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.provider.calls).toHaveLength(1);
    expect(requested(spec)).toEqual(['301.mkv']);
    spec.h.lifecycle.fire('visible');
    await play(spec, NEXT_EPISODE);
    expect(requested(spec)).toEqual(['301.mkv', '302.mkv']);
  });

  it('a key while the Lifecycle says hidden: someone sees the page (an adapter that missed visible), logged once', async () => {
    const spec = specs.open();
    await play(spec, ch(0));
    spec.h.lifecycle.fire('hidden');
    await spec.h.time.run(0);
    spec.h.input.press('ok');
    spec.h.input.press('ok');
    const seen = spec.h.logger.entries.filter(
      (e) => e.message === 'playback: input while hidden, the page is taken as shown',
    );
    expect(seen).toHaveLength(1);
    await play(spec, ch(0));
    expect(requested(spec)).toEqual(['101.m3u8', '101.m3u8']);
  });

  it('a tap or a click while the Lifecycle says hidden: the same (deps.activity)', async () => {
    const { spec, tap } = withTaps();
    await play(spec, ch(0));
    spec.h.lifecycle.fire('frozen');
    await spec.h.time.run(0);
    tap();
    await play(spec, ch(1));
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
  });
});

describe('a failure stays through the page hidden (BUG-PLY-12 item 3)', () => {
  it.each(['hidden', 'frozen'] as const)(
    'a failed channel, the page %s: the failure and its banner stay, nothing asked for hours; back, CH+ zaps from it',
    async (exit) => {
      const spec = specs.open();
      const st = await failed(spec, ch(0));
      const banner = spec.pc.banner.get();
      const told = spec.observed.releasing.length;
      spec.h.lifecycle.fire(exit);
      // Nothing was held in `failed` (DESIGN.md §4.1): nothing to let go, nothing new to tell.
      expect(spec.pc.state.get()).toBe(st);
      expect(spec.pc.banner.get()).toBe(banner);
      expect(spec.observed.releasing).toHaveLength(told);
      expect(spec.h.time.pending()).toBe(0);
      expect(spec.h.logger.entries).toContainEqual({
        level: 'info',
        message: 'playback: failure kept',
        fields: { kind: 'live', id: '101', reason: 'hidden' },
      });
      await spec.h.time.run(HOUR);
      expect(requested(spec)).toEqual(['101.m3u8']);
      expect(spec.pc.state.get()).toBe(st);

      spec.h.lifecycle.fire('resumed');
      spec.h.lifecycle.fire('visible');
      expect(spec.pc.state.get()).toBe(st);
      spec.pc.zap(1);
      expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
      await spec.h.time.run(400);
      spec.h.hlsjs.engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(1).itemKey } });
      expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
    },
  );

  it('back, Try again asks once more for a fresh URL', async () => {
    const spec = specs.open();
    const st = await failed(spec, ch(2));
    spec.h.lifecycle.fire('hidden');
    spec.h.lifecycle.fire('visible');
    await play(spec, st.ctx);
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(requested(spec)).toEqual(['103.m3u8', '103.m3u8']);
  });

  it('a zap pressed from the failure and not settled when the page goes: dropped, the failed channel named again', async () => {
    const spec = specs.open();
    const st = await failed(spec, ch(0));
    spec.pc.zap(1);
    spec.h.time.advance(100);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
    spec.h.lifecycle.fire('hidden');
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 1' });
    expect(spec.pc.state.get()).toBe(st);
    expect(spec.h.time.pending()).toBe(0);
    await spec.h.time.run(HOUR);
    expect(requested(spec)).toEqual(['101.m3u8']);
  });

  it('a failed episode, the page hidden: the failure stays, with no banner', async () => {
    const spec = specs.open();
    const st = await failed(spec, EPISODE);
    spec.h.lifecycle.fire('hidden');
    expect(spec.pc.state.get()).toBe(st);
    expect(spec.pc.banner.get()).toBeNull();
  });

  it('Back from a failure still ends it (T20), and a failure still being let go when the page goes ends idle, as before', async () => {
    const back = specs.open();
    await failed(back, ch(0));
    await back.pc.stop('back');
    expect(back.pc.state.get()).toEqual({ s: 'idle' });
    expect(back.pc.banner.get()).toBeNull();

    const going = specs.open();
    const done = going.pc.play(ch(0));
    await flush();
    const engine = going.h.hlsjs.engine;
    engine.releaseMode = 'hold';
    engine.failLoad({ kind: 'network' });
    await flush();
    expect(going.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    going.h.lifecycle.fire('hidden');
    expect(going.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    engine.finishRelease();
    await done;
    await going.h.time.run(0);
    expect(going.pc.state.get()).toEqual({ s: 'idle' });
  });
});
