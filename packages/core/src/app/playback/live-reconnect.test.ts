// US-24 acceptance: live auto-reconnect (PRD US-24 AC1–AC4, LIVE-08; 05 §4.11.6, §4.14.2; 03 §4.5,
// §6.1, §6.3; DESIGN.md §4.2 T9–T13, T18, §6.5, §7.1, §8.2; AGENTS.md rule 4). PLY-01b built the
// recovery (its specs: recovery.test.ts); this file holds the story to its words on the harness's
// fakes and the fake clock: an 8-s stall or an error, three tries after 1, 2 and 4 s, each one
// asking for the original URL again with the old stream let go first; after the third, one message
// (the words' condition and actions, read through the error table as the player reads them);
// cancelled at once by a zap, Last channel or Stop, the next channel taking the lease and no try
// of the old one after it; a refused try (ACCOUNT_BUSY) handled. Every spec ends with
// ./testing/spec.ts's checks: never two streams open, nothing open or asked after stop(), no timer
// left, and no URL or account in a log line, a store value or an observer payload (AC4).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appError, type AppError } from '../../domain/index.ts';
import type { EngineError, PlayContext } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import { describeError, type ErrorContext } from '../errors/table.ts';
import { createFailureClassifier } from './classify.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, liveContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import type { FailureClassifier } from './types.ts';
import { RECOVERY_WAITS_MS, STALL_LIVE_MS } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(4);
const ch = (index: number): PlayContext => liveContext(entries, index);
/** The provider ids of channels 1..4 (`channel(n)`: 100 + n). */
const ID = ['101', '102', '103', '104'] as const;

/** Every state the controller writes, by name (`recovering n`, `releasing(reason)`). */
function trace(spec: Spec): string[] {
  const seen: string[] = [];
  spec.pc.state.subscribe((st) => {
    if (st.s === 'releasing') seen.push(`releasing(${st.reason})`);
    else if (st.s === 'recovering') seen.push(`recovering ${String(st.attempt)}`);
    else if (st.s === 'playing' || st.s === 'starting' || st.s === 'failed') {
      seen.push(`${st.s} ${st.ctx.item.id}`);
    } else seen.push(st.s);
  });
  return seen;
}

/** The ids `resolvePlayback` was asked for, in order: one per start and per try. */
const resolved = (spec: Spec): string[] => spec.h.provider.calls.map((c) => c.target.id);

/** The stream log as the provider would see it: `request 101.m3u8`, `detached 101.m3u8`. */
const streamLog = (spec: Spec): string[] => spec.h.meter.events.map((e) => `${e.type} ${e.target}`);

const errorOf = (spec: Spec): AppError | null => {
  const st = spec.pc.state.get();
  return st.s === 'failed' ? st.error : null;
};

/** The root's classifier (apps/web): 03 §6.3 with the session's account check, here Active. */
function rootClassifier(asked: { at: number; open: number; holder: boolean }[] = []) {
  let spec: Spec | null = null;
  const classify = createFailureClassifier({
    online: writable(true),
    check: () => {
      if (spec !== null) {
        asked.push({
          at: spec.h.time.time(),
          open: spec.h.meter.openCount,
          holder: spec.lease.holder.get() !== null,
        });
      }
      return Promise.resolve({ state: 'active' as const });
    },
  });
  return {
    classify,
    bind(opened: Spec): void {
      spec = opened;
    },
  };
}

/** Channel `index` playing on hls.js, with `options`; the engine. */
async function watching(
  index = 0,
  options: SpecOptions = {},
): Promise<{ spec: Spec; engine: FakePlayerEngine }> {
  const spec = specs.open(options);
  const engine = spec.h.hlsjs.engine;
  const done = spec.pc.play(ch(index));
  await flush();
  engine.firstFrame();
  await done;
  expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: ID[index] } } });
  return { spec, engine };
}

/** Channel 1 playing with the root's classifier; what its account check saw. */
async function watchingWithRoot(index = 0) {
  const asked: { at: number; open: number; holder: boolean }[] = [];
  const root = rootClassifier(asked);
  const { spec, engine } = await watching(index, { deps: { classify: root.classify } });
  root.bind(spec);
  return { spec, engine, asked };
}

/** The panel the player shows for the failed state (US-51a's table, as `features/player` asks). */
function panelOf(spec: Spec, context: ErrorContext = {}) {
  const error = errorOf(spec);
  if (error === null) throw new Error(`no failure: ${spec.pc.state.get().s}`);
  return describeError(error, { live: true, afterPlay: true, ...context });
}

/** Each try's load fails with `error` as soon as it is asked; resolves after the third. */
async function everyTryFails(spec: Spec, engine: FakePlayerEngine, error: EngineError) {
  for (const wait of RECOVERY_WAITS_MS) {
    await spec.h.time.run(wait);
    engine.failLoad(error);
    await flush();
  }
}

describe('AC1: more than 8 s stalled, or an error: "Reconnecting…", the original URL again, 3 tries after 1, 2 and 4 s', () => {
  it('a stall reconnects at 8 s, not before; each try resolves the channel again after its wait, with the old stream let go first', async () => {
    const { spec, engine } = await watching();
    const seen = trace(spec);
    const t0 = spec.h.time.time();
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_LIVE_MS - 1);
    expect(spec.pc.state.get().s).toBe('playing');
    expect(spec.h.meter.openCount).toBe(1);
    await spec.h.time.run(1);
    // "Reconnecting… (1 of 3)" at once (05 §4.11.6): the state names the try.
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1, ctx: ch(0) });
    expect(spec.lease.holder.get()).toBeNull();
    // Each try: the wait with nothing held, then the original target resolved again (a fresh
    // token: AC1, AC4), its stream asked, and here refused by the line.
    const tries: { resolvedAt: number; attempt: unknown }[] = [];
    for (const wait of [1_000, 2_000, 4_000]) {
      const before = spec.h.provider.calls.length;
      await spec.h.time.run(wait - 1);
      expect(spec.h.provider.calls).toHaveLength(before);
      expect(spec.h.meter.openCount).toBe(0);
      expect(spec.lease.holder.get()).toBeNull();
      await spec.h.time.run(1);
      expect(spec.h.provider.calls).toHaveLength(before + 1);
      tries.push({
        resolvedAt: spec.h.time.time() - t0,
        attempt: (spec.pc.state.get() as { attempt?: number }).attempt,
      });
      expect(spec.lease.holder.get()).toMatchObject({ itemKey: ch(0).itemKey, engine: 'hlsjs' });
      engine.failLoad({ kind: 'network' });
      await flush();
    }
    // 8 s, then +1 s, then +2 s (after try 1 failed at once), then +4 s.
    expect(tries).toEqual([
      { resolvedAt: 9_000, attempt: 1 },
      { resolvedAt: 11_000, attempt: 2 },
      { resolvedAt: 15_000, attempt: 3 },
    ]);
    expect(spec.h.provider.calls.map((c) => c.target)).toEqual(
      Array.from({ length: 4 }, () => ({ kind: 'live', id: '101' })),
    );
    // Rule 4: every request after the previous stream was detached, one stream at a time.
    expect(streamLog(spec)).toEqual([
      'request 101.m3u8',
      'detached 101.m3u8',
      'request 101.m3u8',
      'detached 101.m3u8',
      'request 101.m3u8',
      'detached 101.m3u8',
      'request 101.m3u8',
      'detached 101.m3u8',
    ]);
    expect(seen).toEqual([
      'recovering 1',
      'recovering 2',
      'recovering 3',
      'releasing(error)',
      'failed 101',
    ]);
  });

  it('an error the engine reports reconnects at once, with no 8-s count; a try that plays ends it', async () => {
    const { spec, engine } = await watching();
    const seen = trace(spec);
    engine.emit('error', { kind: 'http', httpStatus: 502 });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    await spec.h.time.run(1_000);
    engine.failLoad({ kind: 'timeout' });
    await spec.h.time.run(2_000);
    engine.firstFrame();
    await flush();
    expect(seen).toEqual(['recovering 1', 'recovering 2', 'playing 101']);
    expect(resolved(spec)).toEqual(['101', '101', '101']);
    expect(spec.observed.started).toHaveLength(1);
    // Live keeps no resume point, whatever happens (US-40 AC5).
    expect(spec.observed.positions).toEqual([]);
  });

  it('a try with no first frame in 15 s counts as failed, and is let go before the next wait', async () => {
    const { spec, engine } = await watching();
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    expect(spec.h.meter.openCount).toBe(1);
    await spec.h.time.run(14_999);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 2 });
    expect(spec.h.meter.openCount).toBe(0);
    expect(engine.calls.slice(-1)).toEqual(['release']);
  });
});

describe('AC2: all three fail: one message with Try again, Next channel and Back; no more tries by itself', () => {
  it('a channel down at the provider, the account Active: "This channel isn’t playing" with Try again · Next channel · Back', async () => {
    const { spec, engine, asked } = await watchingWithRoot();
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_LIVE_MS);
    // Tries that never show a frame (the line hangs), or whose stream fails without a refusal.
    await spec.h.time.run(1_000);
    await spec.h.time.run(15_000);
    await spec.h.time.run(2_000);
    engine.failLoad({ kind: 'network' });
    await spec.h.time.run(4_000);
    engine.failLoad({ kind: 'cors' });
    await flush();
    expect(errorOf(spec)).toEqual(appError('STREAM_FAILED', 'play'));
    const panel = panelOf(spec);
    expect(panel.condition).toBe('channel-stopped');
    expect(panel.actions).toEqual(['retry', 'next-channel', 'back']);
    // The account check ran once, after the last try's stream was let go (03 §6.3).
    expect(asked).toEqual([{ at: expect.any(Number) as number, open: 0, holder: false }]);
    // AC2: it stops by itself: nothing asked for a long while.
    const requests = spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).length;
    await spec.h.time.run(120_000);
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(requests);
    expect(resolved(spec)).toEqual(['101', '101', '101', '101']);
  });

  it('the panel’s other causes keep their own words: offline, expired, the provider down, the channel removed', async () => {
    const cases: [EngineError, boolean, 'active' | 'expired', AppError['code']][] = [
      [{ kind: 'network' }, false, 'active', 'DEVICE_OFFLINE'],
      [{ kind: 'network' }, true, 'expired', 'ACCOUNT_EXPIRED'],
      [{ kind: 'http', httpStatus: 503 }, true, 'active', 'PROVIDER_DOWN'],
      [{ kind: 'http', httpStatus: 404 }, true, 'active', 'TITLE_REMOVED'],
    ];
    for (const [error, online, state, code] of cases) {
      const classify = createFailureClassifier({
        online: writable(online),
        check: () => Promise.resolve({ state }),
      });
      const { spec, engine } = await watching(0, { deps: { classify } });
      engine.emit('error', error);
      await everyTryFails(spec, engine, error);
      expect(errorOf(spec)?.code).toBe(code);
    }
  });

  it('Next channel from the panel: its banner at once, its stream 400 ms later, the failed channel never again (T18)', async () => {
    const { spec, engine } = await watchingWithRoot();
    engine.emit('error', { kind: 'network' });
    await everyTryFails(spec, engine, { kind: 'network' });
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', ctx: ch(0) });
    const seen = trace(spec);
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ itemKey: ch(1).itemKey, title: 'Channel 2' });
    await spec.h.time.run(399);
    expect(resolved(spec)).toHaveLength(4);
    await spec.h.time.run(1);
    engine.firstFrame();
    await flush();
    expect(seen).toEqual(['starting 102', 'playing 102']);
    expect(resolved(spec)).toEqual(['101', '101', '101', '101', '102']);
    await spec.h.time.run(30_000);
    expect(resolved(spec)).toHaveLength(5);
  });

  it('Try again starts the channel afresh from the resolve, with three new tries if it breaks again', async () => {
    const { spec, engine } = await watchingWithRoot();
    engine.emit('error', { kind: 'network' });
    await everyTryFails(spec, engine, { kind: 'network' });
    const seen = trace(spec);
    const again = spec.pc.play(ch(0));
    await flush();
    engine.firstFrame();
    await again;
    expect(seen).toEqual(['starting 101', 'playing 101']);
    engine.emit('stall', undefined);
    await spec.h.time.run(STALL_LIVE_MS);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
  });
});

describe('AC3: a zap or Stop while reconnecting cancels it at once; the next channel takes the lease', () => {
  for (const n of [1, 2, 3] as const) {
    it(`Up during wait ${String(n)}: released as a zap at once, the next channel 400 ms after, no try of the old one after it`, async () => {
      const { spec, engine } = await watching();
      engine.emit('error', { kind: 'network' });
      await flush();
      for (const wait of RECOVERY_WAITS_MS.slice(0, n - 1)) {
        await spec.h.time.run(wait);
        engine.failLoad({ kind: 'network' });
        await flush();
      }
      expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: n });
      expect(spec.lease.holder.get()).toBeNull();
      const asked = resolved(spec).length;
      const seen = trace(spec);
      spec.pc.zap(1);
      // At once: no wait for anything (nothing is held during a wait).
      expect(seen).toEqual(['releasing(zap)', 'idle']);
      expect(spec.pc.banner.get()).toMatchObject({ itemKey: ch(1).itemKey });
      await spec.h.time.run(400);
      expect(resolved(spec).slice(asked)).toEqual(['102']);
      expect(spec.lease.holder.get()).toMatchObject({ itemKey: ch(1).itemKey });
      engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(1) });
      // The old channel's next try would have come by now: it never does.
      await spec.h.time.run(10_000);
      expect(resolved(spec).slice(asked)).toEqual(['102']);
      expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['zap']);
    });
  }

  for (const n of [1, 2, 3] as const) {
    it(`Up during try ${String(n)}’s load: the try’s stream let go at once, before the next channel’s request`, async () => {
      const { spec, engine } = await watching();
      engine.emit('error', { kind: 'network' });
      for (const wait of RECOVERY_WAITS_MS.slice(0, n - 1)) {
        await spec.h.time.run(wait);
        engine.failLoad({ kind: 'network' });
        await flush();
      }
      await spec.h.time.run(RECOVERY_WAITS_MS[n - 1] ?? 0);
      expect(spec.h.meter.openCount).toBe(1);
      const seen = trace(spec);
      spec.pc.zap(1);
      await flush();
      expect(seen).toEqual(['releasing(zap)', 'idle']);
      expect(spec.h.meter.openCount).toBe(0);
      expect(spec.lease.holder.get()).toBeNull();
      // A first frame the old try's engine would still report changes nothing.
      engine.firstFrame();
      await spec.h.time.run(400);
      engine.firstFrame();
      await flush();
      expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(1) });
      expect(streamLog(spec).slice(-3)).toEqual([
        'request 101.m3u8',
        'detached 101.m3u8',
        'request 102.m3u8',
      ]);
      await spec.h.time.run(10_000);
      expect(resolved(spec).filter((id) => id === '101')).toHaveLength(1 + n);
    });
  }

  it('Up while the old stream is still being let go (a slow engine): no try runs, the next channel waits for the release', async () => {
    const { spec, engine } = await watching();
    engine.releaseMode = 'hold';
    engine.emit('error', { kind: 'network' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    expect(engine.releasing).toBe(true);
    spec.pc.zap(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    await spec.h.time.run(5_000);
    // The settle ended long ago; the next channel waits for the lease (L2), the old one has no try.
    expect(resolved(spec)).toEqual(['101', '102']);
    expect(spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY)).toHaveLength(1);
    engine.releaseMode = 'now';
    engine.finishRelease();
    await flush();
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(1) });
    expect(streamLog(spec)).toEqual(['request 101.m3u8', 'detached 101.m3u8', 'request 102.m3u8']);
  });

  it('Last channel while reconnecting goes back the same way', async () => {
    const { spec, engine } = await watching();
    spec.pc.zap(1);
    await spec.h.time.run(400);
    engine.firstFrame();
    await flush();
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1, ctx: ch(1) });
    spec.pc.previousChannel();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    await spec.h.time.run(400);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
    await spec.h.time.run(10_000);
    expect(resolved(spec)).toEqual(['101', '102', '102', '101']);
  });

  it('a burst that comes back to the reconnecting channel starts it afresh after the settle: no old try resumes', async () => {
    const { spec, engine } = await watching();
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(500);
    spec.pc.zap(1);
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()).toMatchObject({ itemKey: ch(0).itemKey });
    const seen = trace(spec);
    await spec.h.time.run(400);
    engine.firstFrame();
    await flush();
    expect(seen).toEqual(['starting 101', 'playing 101']);
    expect(resolved(spec)).toEqual(['101', '101']);
    await spec.h.time.run(10_000);
    expect(resolved(spec)).toEqual(['101', '101']);
  });

  it('Up while the third try’s failure is being told apart (the account check under way): no message, the next channel', async () => {
    let answer = (): void => undefined;
    const classify = createFailureClassifier({
      online: writable(true),
      check: () =>
        new Promise((resolve) => {
          answer = () => {
            resolve({ state: 'active' });
          };
        }),
    });
    const { spec, engine } = await watching(0, { deps: { classify } });
    engine.emit('error', { kind: 'network' });
    await everyTryFails(spec, engine, { kind: 'network' });
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    const seen = trace(spec);
    spec.pc.zap(1);
    expect(seen).toEqual(['idle']);
    answer();
    await spec.h.time.run(400);
    engine.firstFrame();
    await flush();
    expect(seen).toEqual(['idle', 'starting 102', 'playing 102']);
    expect(resolved(spec)).toEqual(['101', '101', '101', '101', '102']);
  });

  it('Stop (Back) during a wait and during a try: idle at once, nothing asked after', async () => {
    const waiting = await watching();
    waiting.engine.emit('error', { kind: 'network' });
    await flush();
    await waiting.spec.pc.stop('back');
    expect(waiting.spec.pc.state.get()).toEqual({ s: 'idle' });
    await waiting.spec.h.time.run(10_000);
    expect(resolved(waiting.spec)).toEqual(['101']);

    const trying = await watching();
    trying.engine.emit('error', { kind: 'network' });
    await trying.spec.h.time.run(1_000);
    await trying.spec.pc.stop('back');
    expect(trying.spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(trying.spec.h.meter.openCount).toBe(0);
    await trying.spec.h.time.run(10_000);
    expect(resolved(trying.spec)).toEqual(['101', '101']);
  });
});

describe('ACCOUNT_BUSY while reconnecting (03 §6.1; AGENTS.md rule 4)', () => {
  it('a try the provider refuses (its slot not free yet, U5): the next try after its wait; nothing classified until the third', async () => {
    const classify = vi.fn<FailureClassifier>(() =>
      Promise.resolve(appError('ACCOUNT_BUSY', 'play')),
    );
    const { spec, engine } = await watching(0, { deps: { classify } });
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    engine.failLoad({ kind: 'http', httpStatus: 403 });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'recovering', attempt: 2 });
    expect(spec.h.meter.openCount).toBe(0);
    await spec.h.time.run(2_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
    expect(classify).not.toHaveBeenCalled();
    expect(spec.h.meter.maxOpen).toBe(1);
  });

  it('refused on every try, the account Active: "Account in use" with Try again (and Switch account), no automatic retry after the tries', async () => {
    const { spec, engine, asked } = await watchingWithRoot();
    engine.emit('error', { kind: 'http', httpStatus: 403 });
    await everyTryFails(spec, engine, { kind: 'http', httpStatus: 403 });
    expect(errorOf(spec)).toEqual(appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 }));
    expect(panelOf(spec).condition).toBe('account-busy');
    expect(panelOf(spec).actions).toEqual(['retry', 'back']);
    expect(panelOf(spec, { canSwitch: true }).actions).toEqual(['retry', 'switch-account', 'back']);
    expect(asked).toHaveLength(1);
    // The busy retry is a start's (03 §6.1): three tries already waited.
    await spec.h.time.run(30_000);
    expect(resolved(spec)).toHaveLength(4);
    expect(spec.h.meter.maxOpen).toBe(1);
  });
});
