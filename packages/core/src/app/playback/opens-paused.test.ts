// A paused film or channel whose stream opens again stays paused from its first moment (AM-85;
// DESIGN.md §7.3, §9.1): the load says so, an engine that can opens it without playing, and the one
// that can't is paused at its first frame as before (recovery.test.ts, seek.test.ts). And whose pause
// it is stays known: the person's lasts, the platform's (a call, headphones pulled out) has its 30 s,
// however often the line breaks meanwhile, so that nobody's silent stream holds the provider's one.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayContext } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';
import { WATCHDOG_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const CHANNEL = liveContext(channelList(3), 0);
const FILM = vodContext(film());
const AT = 1_234.5;
const HOUR = 60 * 60 * 1000;

/** `ctx` playing on an engine that can open paused, `AT` seconds in. */
async function watching(ctx: PlayContext): Promise<{ spec: Spec; engine: FakePlayerEngine }> {
  const spec = specs.open();
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  engine.opensPaused = true;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  spec.h.time.advance(1_000);
  engine.emit('timeupdate', AT);
  return { spec, engine };
}

/** The line breaks, and the first try, 1 s later, loads: at its first frame when `frame`. */
async function breaks(spec: Spec, engine: FakePlayerEngine, frame = true): Promise<void> {
  engine.emit('error', { kind: 'network' });
  await spec.h.time.run(1_000);
  if (frame) engine.firstFrame();
  await flush();
}

const lastLoad = (engine: FakePlayerEngine) =>
  engine.calls.filter((call) => call.startsWith('load')).slice(-1)[0];

/** Whether the state ever said that it plays, from now on. */
function everPlays(spec: Spec): () => boolean {
  let did = false;
  spec.pc.state.subscribe((st) => {
    did ||= st.s === 'playing' && !st.paused;
  });
  return () => did;
}

describe('a stream that opens again paused (AM-85)', () => {
  it('a film the person paused: its picture at the same place, and it never plays before Play', async () => {
    const { spec, engine } = await watching(FILM);
    spec.pc.togglePause();
    const played = everPlays(spec);
    await breaks(spec, engine);
    expect(lastLoad(engine)).toBe(`load 201.mp4 muted=false at=${String(AT)} paused`);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    // The person's pause: no count, as long as it lasts.
    await spec.h.time.run(HOUR);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(played()).toBe(false);
    expect(engine.calls).not.toContain('play');
  });

  it('one that plays says nothing of a pause', async () => {
    const { spec, engine } = await watching(FILM);
    await breaks(spec, engine);
    expect(lastLoad(engine)).toBe(`load 201.mp4 muted=false at=${String(AT)}`);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('Play while it loads: it plays at its first frame', async () => {
    const { spec, engine } = await watching(FILM);
    engine.held = [[AT, AT + 30]];
    spec.pc.togglePause();
    spec.pc.seekTo(3_000);
    await flush();
    expect(lastLoad(engine)).toBe('load 201.mp4 muted=false at=3000 paused');
    spec.pc.togglePause();
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(engine.calls.slice(-1)).toEqual(['play']);
  });

  it('Play, then Pause again while it loads: it stays paused', async () => {
    const { spec, engine } = await watching(FILM);
    engine.held = [[AT, AT + 30]];
    spec.pc.togglePause();
    spec.pc.seekTo(3_000);
    await flush();
    spec.pc.togglePause();
    spec.pc.togglePause();
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(engine.calls).not.toContain('play');
  });
});

describe.each([
  ['a channel', CHANNEL, 'load 101.m3u8 muted=false at=- paused'],
  ['a film', FILM, `load 201.mp4 muted=false at=${String(AT)} paused`],
])('%s the platform paused, whose line breaks (§9.1)', (_name, ctx, load) => {
  it('opens paused, and Play plays it', async () => {
    const { spec, engine } = await watching(ctx);
    const played = everPlays(spec);
    engine.emit('pause', undefined);
    await breaks(spec, engine);
    expect(lastLoad(engine)).toBe(load);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(played()).toBe(false);
    spec.pc.togglePause();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('goes 30 s after it last played, not after it opened again', async () => {
    const { spec, engine } = await watching(ctx);
    engine.emit('pause', undefined);
    await spec.h.time.run(20_000);
    await breaks(spec, engine);
    // The app says where a stream that has paused is.
    engine.emit('timeupdate', AT);
    await spec.h.time.run(WATCHDOG_MS - 21_000 - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.observed.releasing.map(({ reason }) => reason)).toEqual(['hidden']);
  });

  it('also when it breaks again and again', async () => {
    const { spec, engine } = await watching(ctx);
    engine.emit('pause', undefined);
    for (let i = 0; i < 4; i += 1) {
      await spec.h.time.run(5_000);
      await breaks(spec, engine);
    }
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    await spec.h.time.run(WATCHDOG_MS - 4 * 6_000);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
  });

  it('and while it waits for a try: nothing is asked after', async () => {
    const { spec, engine } = await watching(ctx);
    engine.emit('pause', undefined);
    await spec.h.time.run(WATCHDOG_MS - 500);
    await breaks(spec, engine, false);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.h.provider.calls).toHaveLength(1);
    await spec.h.time.run(HOUR);
    expect(spec.h.provider.calls).toHaveLength(1);
  });

  it('also says so in the log between two tries, where no stream is there to name', async () => {
    const { spec, engine } = await watching(ctx);
    engine.emit('pause', undefined);
    await spec.h.time.run(WATCHDOG_MS - 500);
    await breaks(spec, engine, false);
    expect(
      spec.h.logger.entries.find(({ message }) => message === 'playback: watchdog')?.fields,
    ).toMatchObject({ id: ctx.item.id, quietMs: WATCHDOG_MS });
  });

  it('once it plays, the count is a playing stream’s again', async () => {
    const { spec, engine } = await watching(ctx);
    engine.emit('pause', undefined);
    await spec.h.time.run(20_000);
    await breaks(spec, engine);
    spec.pc.togglePause();
    await flush();
    await breaks(spec, engine);
    expect(lastLoad(engine)).not.toContain('paused');
    await spec.h.time.run(WATCHDOG_MS - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });
});

describe('Play or Pause while the stream reconnects: it ends as asked last (§7.1)', () => {
  /** The moments of a reconnect: the wait before a try, and the try's load, already asked paused. */
  const MOMENTS = [
    ['in the wait', 500, false],
    ['while the try loads', 1_000, true],
  ] as const;

  describe.each(MOMENTS)('%s', (_name, ms, isAsked) => {
    /** `ctx` paused by the person or the platform, its line broken, `ms` later. */
    async function broken(ctx: PlayContext, pause: 'user' | 'platform' | 'nobody') {
      const { spec, engine } = await watching(ctx);
      if (pause === 'user') spec.pc.togglePause();
      if (pause === 'platform') engine.emit('pause', undefined);
      engine.emit('error', { kind: 'network' });
      await spec.h.time.run(ms);
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering' });
      return { spec, engine, frame: () => frame(spec, engine, 1_000 - ms) };
    }
    async function frame(spec: Spec, engine: FakePlayerEngine, left: number): Promise<void> {
      await spec.h.time.run(left);
      engine.firstFrame();
      await flush();
    }

    it.each([
      ['a channel the platform paused', CHANNEL, 'platform'],
      ['a film the platform paused', FILM, 'platform'],
      ['a film the person paused', FILM, 'user'],
    ] as const)('%s: Play is kept, and it opens playing', async (_what, ctx, pause) => {
      const { spec, engine, frame: opens } = await broken(ctx, pause);
      spec.pc.togglePause();
      await opens();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
      // Before the load, it is one like any other: nothing says "paused", and the app asks for the sound.
      expect(lastLoad(engine)?.endsWith(' paused')).toBe(isAsked);
      expect(engine.calls.includes('play')).toBe(isAsked);
    });

    it('Play, then Pause: a film is the person’s to pause, for as long as it takes', async () => {
      const { spec, frame: opens } = await broken(FILM, 'platform');
      spec.pc.togglePause();
      spec.pc.togglePause();
      await opens();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
      await spec.h.time.run(HOUR);
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    });

    it('Play, then Pause: a channel has the platform’s pause back, and its 30 s from that press', async () => {
      const { spec, frame: opens } = await broken(CHANNEL, 'platform');
      spec.pc.togglePause();
      spec.pc.togglePause();
      await opens();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
      await spec.h.time.run(WATCHDOG_MS - (1_000 - ms) - 1);
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
      await spec.h.time.run(1);
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    });

    it('a film that played: Pause is kept, and it opens paused', async () => {
      const { spec, frame: opens } = await broken(FILM, 'nobody');
      spec.pc.togglePause();
      await opens();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    });

    it('a channel that played: a person can’t pause one', async () => {
      const { spec, frame: opens } = await broken(CHANNEL, 'nobody');
      spec.pc.togglePause();
      await opens();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    });
  });

  it('a channel that plays again after Play is as any other: no press pauses it', async () => {
    const { spec, engine } = await watching(CHANNEL);
    engine.emit('pause', undefined);
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(500);
    spec.pc.togglePause();
    await spec.h.time.run(500);
    engine.firstFrame();
    await flush();
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(500);
    spec.pc.togglePause();
    await spec.h.time.run(500);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('kept through each new try, and nobody’s silence is counted after Play', async () => {
    const { spec, engine } = await watching(CHANNEL);
    engine.emit('pause', undefined);
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(500);
    spec.pc.togglePause();
    // Two tries of 15 s without a picture, and their waits: longer than the 30 s.
    await spec.h.time.run(500 + 15_000 + 2_000 + 15_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 3 });
    await spec.h.time.run(4_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });
});
