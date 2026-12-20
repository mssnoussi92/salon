// US-47 acceptance: release the connection (PRD US-47 AC1–AC4, PLY-27; OD-14: the phone first;
// 03 §4.5 "Releasing the connection"; DESIGN.md §4, §5.2 G1–G6, §9, §9.1). PLY-01a built the
// release paths, PLY-01e the Lifecycle adapter and the watchdog, PLY-01b and BUG-SEEK-1 the moments
// a stream opens again; this file holds the story to its words on the harness's fakes and the fake
// clock. At every moment a stream can be in (playing, paused, starting, reconnecting, opening again
// after a far seek or a long pause, a zap on its way, a refused start waiting its retry, "Still
// watching?" open, failed), the page hidden or frozen and Back each let the stream go within the
// call (well inside AC1's 2 s), a film's or an episode's position kept first; nothing is asked
// afterwards, for hours, the page shown again included, and no timer is left that could ask; only
// a new play() asks again, for a fresh URL (AC3). A failure holds no stream: the page hidden keeps
// its words on screen (BUG-PLY-12). 4 h of live TV with no input opens "Still
// watching?", and 60 s with no answer lets the stream go (AC2); a tap or a mouse move is input
// (`deps.activity`, US-47). The watchdog lets a stream go when the page says nothing (GA-4). Every
// spec ends with ./testing/spec.ts's checks: never two streams open, nothing open or asked after
// stop(), no timer left after dispose(), no URL or account in a log line or a value.
import { afterEach, describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import type { LifecycleEvent, PlayContext, ReleaseReason, Unsubscribe } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, episode, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import {
  LIVE_IDLE_MS,
  LONG_PAUSE_MS,
  RELEASE_WARN_MS,
  STILL_WATCHING_MS,
  WATCHDOG_MS,
  type ActivitySource,
} from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(4);
const CHANNEL = liveContext(entries, 0);
const FILM = vodContext(film());
const EPISODE = vodContext(episode());
/** Where a film was when the page went: its last `timeupdate`. */
const AT = 1_234.5;
const HOUR = 60 * 60 * 1000;
/** Long after the release: nothing may be asked meanwhile (AC4). */
const LATER = 6 * HOUR;

const engineOf = (spec: Spec, ctx: PlayContext): FakePlayerEngine =>
  ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;

/** Stream requests so far, on every engine. */
const requests = (spec: Spec): number =>
  spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;

const reasons = (spec: Spec): ReleaseReason[] => spec.observed.releasing.map((r) => r.reason);

/** `ctx` played to its first frame; a film or an episode `AT` seconds in. */
async function playing(ctx: PlayContext, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open(options);
  const engine = engineOf(spec, ctx);
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  if (ctx.item.kind !== 'live') {
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', AT);
  }
  expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
  return spec;
}

/** One moment a stream can be in when the page goes or Back is pressed. */
interface Moment {
  readonly name: string;
  /** The item whose stream is concerned: Play again asks for it (AC3). */
  readonly ctx: PlayContext;
  /** Puts a new spec in that moment. */
  readonly open: () => Promise<Spec>;
  /** The observer hears the release (a stream held, or a recovery between its tries). */
  readonly told: boolean;
  /** The film's place the release keeps (AC1: "a film or episode position is saved first"). */
  readonly keeps?: number;
  /**
   * A failure on screen: nothing is held, and the page hidden or frozen keeps its words, its
   * banner and its channel to zap from (BUG-PLY-12; DESIGN.md §5.4). Back still ends it (T20).
   */
  readonly failure?: true;
}

const MOMENTS: readonly Moment[] = [
  { name: 'a channel playing', ctx: CHANNEL, open: () => playing(CHANNEL), told: true },
  { name: 'a film playing', ctx: FILM, open: () => playing(FILM), told: true, keeps: AT },
  {
    name: 'an episode playing',
    ctx: EPISODE,
    open: () => playing(EPISODE),
    told: true,
    keeps: AT,
  },
  {
    name: 'a film the user paused',
    ctx: FILM,
    open: async () => {
      const spec = await playing(FILM);
      spec.pc.togglePause();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
      return spec;
    },
    told: true,
    keeps: AT,
  },
  {
    name: 'a channel whose URL is still being resolved',
    ctx: CHANNEL,
    open: async () => {
      const spec = specs.open();
      spec.h.provider.hold = true;
      void spec.pc.play(CHANNEL);
      await flush();
      return spec;
    },
    told: false,
  },
  {
    name: 'a channel whose engine is still loading',
    ctx: CHANNEL,
    open: async () => {
      const spec = specs.open();
      spec.h.hlsjs.holdCreate = true;
      void spec.pc.play(CHANNEL);
      await flush();
      return spec;
    },
    told: false,
  },
  {
    name: 'a channel waiting for its first frame',
    ctx: CHANNEL,
    open: async () => {
      const spec = specs.open();
      void spec.pc.play(CHANNEL);
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
      return spec;
    },
    told: true,
  },
  {
    name: 'a channel reconnecting, between two tries',
    ctx: CHANNEL,
    open: async () => {
      const spec = await playing(CHANNEL);
      spec.h.hlsjs.engine.emit('error', { kind: 'network' });
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
      expect(spec.h.meter.openCount).toBe(0);
      return spec;
    },
    told: true,
  },
  {
    name: 'a channel reconnecting, its try loading',
    ctx: CHANNEL,
    open: async () => {
      const spec = await playing(CHANNEL);
      spec.h.hlsjs.engine.emit('error', { kind: 'network' });
      await spec.h.time.run(1_000);
      expect(spec.h.hlsjs.engine.loading).toBe(true);
      return spec;
    },
    told: true,
  },
  {
    name: 'a film opening again after a far seek',
    ctx: FILM,
    open: async () => {
      const spec = await playing(FILM);
      spec.h.html5.engine.held = [[AT - 30, AT + 30]];
      spec.pc.seekTo(3_000);
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
      expect(spec.h.html5.engine.loading).toBe(true);
      return spec;
    },
    told: true,
    keeps: 3_000,
  },
  {
    name: 'a film reloading after a pause of more than 5 min',
    ctx: FILM,
    open: async () => {
      const spec = await playing(FILM);
      spec.pc.togglePause();
      await spec.h.time.run(LONG_PAUSE_MS + 1);
      spec.pc.togglePause();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
      return spec;
    },
    told: true,
    keeps: AT,
  },
  {
    name: 'a zap pressed, not settled yet',
    ctx: CHANNEL,
    open: async () => {
      const spec = await playing(CHANNEL);
      spec.pc.zap(1);
      spec.h.time.advance(100);
      expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
      return spec;
    },
    told: true,
  },
  {
    name: 'a zap on its way, the last channel slow to let go',
    ctx: CHANNEL,
    open: async () => {
      const spec = await playing(CHANNEL);
      spec.h.hlsjs.engine.releaseMode = 'hold';
      spec.pc.zap(1);
      await spec.h.time.run(400);
      expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
      return spec;
    },
    // Told once, as the zap began letting it go (DESIGN.md §5.2: once per hold).
    told: false,
  },
  {
    name: 'a refused start waiting for its retry',
    ctx: FILM,
    open: async () => {
      const spec = specs.open({
        deps: { classify: () => Promise.resolve(appError('ACCOUNT_BUSY', 'play')) },
      });
      void spec.pc.play(FILM);
      await flush();
      spec.h.html5.engine.failLoad({ kind: 'network' });
      await flush();
      expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
      return spec;
    },
    told: false,
  },
  {
    name: '"Still watching?" open',
    ctx: CHANNEL,
    open: async () => {
      const spec = await playing(CHANNEL, { timings: { watchdogMs: 0 } });
      spec.h.time.advance(LIVE_IDLE_MS);
      expect(spec.pc.stillWatching.get()).not.toBeNull();
      return spec;
    },
    told: true,
  },
  {
    name: 'a channel that failed',
    ctx: CHANNEL,
    open: async () => {
      const spec = specs.open();
      const done = spec.pc.play(CHANNEL);
      await flush();
      spec.h.hlsjs.engine.failLoad({ kind: 'network' });
      await done;
      expect(spec.pc.state.get()).toMatchObject({ s: 'failed' });
      return spec;
    },
    told: false,
    failure: true,
  },
];

type Exit = Extract<LifecycleEvent, 'hidden' | 'frozen'> | 'back';
const EXITS: readonly Exit[] = ['hidden', 'frozen', 'back'];

/** The page hidden or frozen (the Lifecycle adapter's events), or Back (the player's stop). */
function leave(spec: Spec, exit: Exit): void {
  if (exit === 'back') void spec.pc.stop('back');
  else spec.h.lifecycle.fire(exit);
}

describe.each(EXITS)('AC1, AC3, AC4: %s at every moment', (exit) => {
  const reason: ReleaseReason = exit === 'back' ? 'back' : 'hidden';

  it.each(MOMENTS)(
    '$name: let go within the call, nothing asked after for hours, then Play asks a fresh URL',
    async (moment) => {
      const spec = await moment.open();
      const { h, pc } = spec;
      const engine = engineOf(spec, moment.ctx);
      const resolved = h.provider.calls.length;
      const asked = requests(spec);
      const slow = engine.releasing;
      const toldBefore = reasons(spec).slice(-1);
      const savedBefore = spec.observed.positions.length;
      const kept = moment.failure === true && exit !== 'back';
      const shown = { state: pc.state.get(), banner: pc.banner.get() };
      const after = kept ? shown.state : { s: 'idle' };

      leave(spec, exit);
      // Within the call (G6): the stream the controller held is let go before it returns, and the
      // state says why; nothing waits for a timer or a promise (03 §4.5, AC1's 2 s).
      const letGo = slow ? engine.releasing : h.meter.openCount === 0;
      expect(letGo).toBe(true);
      // BUG-PLY-12: a failure holds nothing; hidden, its words and its channel stay on screen.
      expect(kept ? ['failed'] : ['idle', `releasing(${reason})`]).toContain(
        pc.state.get().s === 'releasing' ? `releasing(${reason})` : pc.state.get().s,
      );
      expect(pc.banner.get()).toBe(kept ? shown.banner : null);
      expect(pc.stillWatching.get()).toBeNull();
      // Told why (a zap on its way was told already, as `zap`), and a film's place saved first.
      expect(reasons(spec).slice(-1)).toEqual(moment.told ? [reason] : toldBefore);
      expect(
        spec.observed.positions.slice(savedBefore).map((p) => [p.moment, p.at.current]),
      ).toEqual(moment.keeps === undefined ? [] : [[reason, moment.keeps]]);

      // Whatever was on its way arrives now: a URL, an engine, a slow release.
      h.provider.hold = false;
      h.provider.releaseHeld();
      h.hlsjs.holdCreate = false;
      h.hlsjs.finishCreate();
      engine.releaseMode = 'now';
      engine.finishRelease();
      await h.time.run(0);
      expect(pc.state.get()).toEqual(after);
      expect(spec.lease.holder.get()).toBeNull();
      expect(h.meter.openCount).toBe(0);
      // No timer is left that could ask again: not the settle, a retry, a try or the watchdog.
      expect(h.time.pending()).toBe(0);

      // AC4: the page shown again, hours later: still nothing asked, nothing resolved.
      h.lifecycle.fire('resumed');
      h.lifecycle.fire('visible');
      await h.time.run(LATER);
      expect(requests(spec)).toBe(asked);
      expect(h.provider.calls).toHaveLength(resolved);
      expect(pc.state.get()).toEqual(after);

      // AC3: only Play again asks, for a fresh URL (the original target resolved again).
      const again = pc.play(moment.ctx);
      await flush();
      engine.firstFrame();
      await again;
      expect(h.provider.calls).toHaveLength(resolved + 1);
      expect(requests(spec)).toBe(asked + 1);
      expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: moment.ctx.itemKey } });
    },
  );
});

describe('AC1: within 2 s, the position kept first', () => {
  it('a film’s position reaches the library before its engine is told to let go', async () => {
    const order: string[] = [];
    let engine: FakePlayerEngine | null = null;
    const spec = await playing(FILM, {
      deps: {
        observer: {
          position(_ctx, at, moment) {
            order.push(`position ${String(at.current)} ${moment}`);
          },
          releasing(_info, reason) {
            order.push(`releasing ${reason}`);
          },
        },
      },
    });
    engine = spec.h.html5.engine;
    const calls = engine.calls.length;
    spec.h.lifecycle.fire('hidden');
    order.push(...engine.calls.slice(calls));
    expect(order).toEqual([`position ${String(AT)} hidden`, 'releasing hidden', 'release']);
  });

  it('an engine slow to let go: told at once, one warning at 2 s, nothing asked while it finishes', async () => {
    const spec = await playing(CHANNEL);
    const engine = spec.h.hlsjs.engine;
    engine.releaseMode = 'hold';
    const asked = requests(spec);
    spec.h.lifecycle.fire('hidden');
    expect(engine.calls.slice(-1)).toEqual(['release']);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
    await spec.h.time.run(RELEASE_WARN_MS - 1);
    expect(spec.h.logger.entries.filter((e) => e.level === 'warn')).toEqual([]);
    await spec.h.time.run(1);
    expect(spec.h.logger.entries.filter((e) => e.level === 'warn')).toEqual([
      {
        level: 'warn',
        message: 'playback: release is slow',
        fields: { engine: 'hlsjs', reason: 'hidden' },
      },
    ]);
    spec.h.lifecycle.fire('visible');
    await spec.h.time.run(HOUR);
    expect(spec.lease.holder.get()).not.toBeNull();
    engine.finishRelease();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.lease.holder.get()).toBeNull();
    expect(requests(spec)).toBe(asked);
  });

  it('hidden twice, or hidden then frozen: one release, one observer call', async () => {
    const spec = await playing(FILM);
    spec.h.lifecycle.fire('hidden');
    spec.h.lifecycle.fire('frozen');
    spec.h.lifecycle.fire('hidden');
    await spec.h.time.run(0);
    expect(spec.h.html5.engine.calls.filter((c) => c === 'release')).toEqual(['release']);
    expect(reasons(spec)).toEqual(['hidden']);
  });
});

describe('AC2: "Still watching?" after 4 h of live TV with no input', () => {
  const quiet = (options: SpecOptions = {}): Promise<Spec> =>
    playing(CHANNEL, { ...options, timings: { watchdogMs: 0, ...options.timings } });

  it('opens at 4 h, not before; 60 s with no answer lets the stream go, and nothing is asked after', async () => {
    const spec = await quiet();
    spec.h.time.advance(LIVE_IDLE_MS - 1);
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.h.time.advance(1);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: LIVE_IDLE_MS + STILL_WATCHING_MS });
    await spec.h.time.run(STILL_WATCHING_MS - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(spec.h.meter.openCount).toBe(1);
    const asked = requests(spec);
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.stillWatching.get()).toBeNull();
    expect(spec.h.meter.openCount).toBe(0);
    expect(spec.lease.holder.get()).toBeNull();
    expect(reasons(spec)).toEqual(['idle-timeout']);
    expect(spec.h.time.pending()).toBe(0);
    spec.h.lifecycle.fire('visible');
    await spec.h.time.run(LATER);
    expect(requests(spec)).toBe(asked);
  });

  it('Continue at the last moment keeps the stream; the next count runs 4 h from the answer', async () => {
    const spec = await quiet();
    await spec.h.time.run(LIVE_IDLE_MS + STILL_WATCHING_MS - 1);
    spec.pc.confirmStillWatching();
    expect(spec.pc.stillWatching.get()).toBeNull();
    await spec.h.time.run(LIVE_IDLE_MS - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(spec.pc.stillWatching.get()).toBeNull();
    await spec.h.time.run(1);
    expect(spec.pc.stillWatching.get()).not.toBeNull();
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(1);
  });

  it('a key, a zap or a channel from the list restarts the count; the stream playing does not', async () => {
    const spec = await quiet();
    const engine = spec.h.hlsjs.engine;
    // Hours of frames: a stream that plays is no sign someone watches.
    for (let i = 0; i < 3; i += 1) {
      spec.h.time.advance(HOUR);
      engine.emit('timeupdate', (i + 1) * 3_600);
    }
    spec.h.input.press('down');
    await spec.h.time.run(3 * HOUR);
    expect(spec.pc.stillWatching.get()).toBeNull();
    spec.pc.zap(1);
    await spec.h.time.run(400);
    engine.firstFrame();
    await spec.h.time.run(3 * HOUR);
    expect(spec.pc.stillWatching.get()).toBeNull();
    const picked = spec.pc.play(liveContext(entries, 3));
    await flush();
    engine.firstFrame();
    await picked;
    await spec.h.time.run(LIVE_IDLE_MS - 1);
    expect(spec.pc.stillWatching.get()).toBeNull();
    await spec.h.time.run(1);
    expect(spec.pc.stillWatching.get()).not.toBeNull();
  });

  it('a tap or a mouse move is input too (deps.activity): the phone’s and the laptop’s', async () => {
    const listeners: ((at: number) => void)[] = [];
    const activity: ActivitySource = {
      subscribe(listener): Unsubscribe {
        listeners.push(listener);
        return () => {
          listeners.splice(listeners.indexOf(listener), 1);
        };
      },
    };
    const spec = await quiet({ deps: { activity } });
    expect(listeners).toHaveLength(1);
    await spec.h.time.run(3 * HOUR);
    for (const listener of listeners) listener(spec.h.time.time());
    await spec.h.time.run(3 * HOUR);
    expect(spec.pc.stillWatching.get()).toBeNull();
    await spec.h.time.run(HOUR);
    expect(spec.pc.stillWatching.get()).toEqual({ deadline: 7 * HOUR + STILL_WATCHING_MS });
    // Open, a tap doesn't answer it: only its buttons do (DESIGN.md §9).
    for (const listener of listeners) listener(spec.h.time.time());
    expect(spec.pc.stillWatching.get()).not.toBeNull();
    await spec.h.time.run(STILL_WATCHING_MS);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    spec.pc.dispose();
    expect(listeners).toEqual([]);
  });

  it('the deadline during a reconnect: no try after it, the stream let go', async () => {
    const spec = await quiet();
    await spec.h.time.run(LIVE_IDLE_MS + STILL_WATCHING_MS - 500);
    spec.h.hlsjs.engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(spec.pc.stillWatching.get()).not.toBeNull();
    const calls = spec.h.provider.calls.length;
    await spec.h.time.run(500);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(reasons(spec)).toEqual(['idle-timeout']);
    await spec.h.time.run(HOUR);
    expect(spec.h.provider.calls).toHaveLength(calls);
  });

  it('never for a film or an episode, whatever the hours', async () => {
    for (const ctx of [FILM, EPISODE]) {
      const spec = await playing(ctx, { timings: { watchdogMs: 0 } });
      await spec.h.time.run(10 * HOUR);
      expect(spec.pc.stillWatching.get()).toBeNull();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    }
  });
});

describe('AC3: Back lets the stream go before the next screen', () => {
  it('stop("back") tells the engine within the call; the next item asks only once it has let go', async () => {
    const spec = await playing(CHANNEL);
    const hlsjs = spec.h.hlsjs.engine;
    hlsjs.releaseMode = 'hold';
    // The shell disposes the player's model (stop('back')) before the next screen's model exists.
    const stopped = spec.pc.stop('back');
    expect(hlsjs.calls.slice(-1)).toEqual(['release']);
    expect(reasons(spec)).toEqual(['back']);
    // A film started from the next screen at once: its URL resolves, its request waits.
    const next = spec.pc.play(FILM);
    await spec.h.time.run(5_000);
    expect(spec.h.meter.events.map((e) => `${e.type} ${e.target}`)).toEqual(['request 101.m3u8']);
    hlsjs.finishRelease();
    await stopped;
    await flush();
    spec.h.html5.engine.firstFrame();
    await next;
    expect(spec.h.meter.events.map((e) => `${e.type} ${e.target}`)).toEqual([
      'request 101.m3u8',
      'detached 101.m3u8',
      'request 201.mp4',
    ]);
  });

  it('coming back to the same channel asks for its URL again: never one kept from before', async () => {
    const spec = await playing(CHANNEL);
    await spec.pc.stop('back');
    const again = spec.pc.play(CHANNEL);
    await flush();
    spec.h.hlsjs.engine.firstFrame();
    await again;
    expect(spec.h.provider.calls).toHaveLength(2);
    expect(spec.h.meter.events.map((e) => `${e.type} ${e.target}`)).toEqual([
      'request 101.m3u8',
      'detached 101.m3u8',
      'request 101.m3u8',
    ]);
  });
});

describe('the watchdog: a page that says nothing (GA-4; DESIGN.md §9.1)', () => {
  it('30 s with no frame and no input lets the stream go as hidden; shown again, nothing is asked', async () => {
    const spec = await playing(CHANNEL);
    spec.h.time.advance(WATCHDOG_MS - 1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    const asked = requests(spec);
    spec.h.time.advance(1);
    expect(spec.h.meter.openCount).toBe(0);
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(reasons(spec)).toEqual(['hidden']);
    expect(spec.h.time.pending()).toBe(0);
    spec.h.lifecycle.fire('visible');
    await spec.h.time.run(LATER);
    expect(requests(spec)).toBe(asked);
  });

  it('a film the platform paused (a TV switching input) goes 30 s after its last frame, its place kept', async () => {
    const spec = await playing(FILM);
    spec.h.html5.engine.pause();
    spec.h.time.advance(WATCHDOG_MS);
    await spec.h.time.run(0);
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.observed.positions.map((p) => [p.moment, p.at.current]).slice(-1)).toEqual([
      ['hidden', AT],
    ]);
  });

  it('a tap keeps a stuck picture as a key does (deps.activity)', async () => {
    let tap: (at: number) => void = () => undefined;
    const activity: ActivitySource = {
      subscribe(listener) {
        tap = listener;
        return () => {
          tap = () => undefined;
        };
      },
    };
    const spec = await playing(CHANNEL, { deps: { activity } });
    spec.h.time.advance(20_000);
    tap(spec.h.time.time());
    spec.h.time.advance(20_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    spec.h.time.advance(10_000);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'hidden' });
  });
});
