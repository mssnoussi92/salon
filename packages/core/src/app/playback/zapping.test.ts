// Zapping, previous channel and the banner (DESIGN.md §8; PRD US-20 AC1, AC3, AC4, US-22, US-23,
// US-24 AC2). Shared end-of-spec checks: ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { appError, type Programme } from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';
import { bannerOf } from './zap.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(5);
const ch = (index: number): PlayContext => liveContext(entries, index);
const FILM = vodContext(film());

const requested = (spec: Spec): string[] =>
  spec.h.meter.events.filter((e) => e.type === 'request').map((e) => e.target);

const playingId = (spec: Spec): string | null => {
  const st = spec.pc.state.get();
  return st.s === 'playing' || st.s === 'starting' ? st.ctx.item.id : null;
};

/** Every load reaches its first frame on its own. */
async function watching(ctx: PlayContext = ch(0), options = {}): Promise<Spec> {
  const spec = specs.open({ load: 'frame', ...options });
  await spec.pc.play(ctx);
  return spec;
}

describe('zapping (DESIGN.md §8; US-20, US-22, US-23)', () => {
  it('zap(1) and zap(-1) set the banner synchronously from the entry, before any request (AC3)', async () => {
    const spec = await watching(ch(2));
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toEqual({ itemKey: ch(3).itemKey, title: 'Channel 4', num: 4 });
    spec.pc.zap(-1);
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()?.title).toBe('Channel 2');
    expect(requested(spec)).toEqual(['103.m3u8']);
  });

  it('presses under 400 ms apart request only the last channel, 400 ms after the last press (AC3)', async () => {
    const spec = await watching(ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(300);
    spec.pc.zap(1);
    await spec.h.time.run(300);
    spec.pc.zap(1);
    await spec.h.time.run(399);
    expect(requested(spec)).toEqual(['101.m3u8']);
    await spec.h.time.run(1);
    expect(requested(spec)).toEqual(['101.m3u8', '104.m3u8']);
    expect(spec.h.meter.events.slice(-1)[0]?.at).toBe(1_000);
  });

  it('wraps around at both ends of the list (AC1)', async () => {
    const spec = await watching(ch(4));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('101');
    spec.pc.zap(-1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('105');
  });

  it('builds the next context from the entry: the same entries array, the entry’s langHint, the account', async () => {
    const tagged = channelList(3, ['fr']);
    const spec = await watching(liveContext(tagged, 0, 'favourites'));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    const st = spec.pc.state.get();
    if (st.s !== 'playing') throw new Error(`state ${st.s}`);
    expect(st.ctx.zapList?.entries).toBe(tagged);
    expect(st.ctx.zapList).toMatchObject({ listId: 'favourites', index: 1 });
    expect(st.ctx.langHint).toEqual(['fr']);
    expect(st.ctx.accountId).toBe(ch(0).accountId);
  });

  it('keeps the current channel playing until the settle delay ends', async () => {
    const spec = await watching(ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(399);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
    expect(spec.h.hlsjs.engine.calls).not.toContain('release');
  });

  it('a press during starting or recovering aborts that attempt at once, keeping the banner', async () => {
    const spec = specs.open();
    void spec.pc.play(ch(0));
    await flush();
    expect(spec.pc.state.get().s).toBe('starting');
    spec.pc.zap(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    expect(spec.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=false at=-', 'release']);
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.banner.get()?.title).toBe('Channel 2');
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('103');
    // While the new attempt waits for the old one's release, a press aborts it too.
    spec.h.hlsjs.engine.releaseMode = 'hold';
    void spec.pc.play(ch(0));
    await flush();
    spec.pc.zap(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    spec.h.hlsjs.engine.finishRelease();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(requested(spec)).toEqual(['101.m3u8', '103.m3u8']);
  });

  it('a press while a newer attempt still resolves, the older channel playing, stops that attempt before it requests (AC3)', async () => {
    const spec = await watching(ch(0));
    spec.h.provider.hold = true;
    void spec.pc.play(ch(1));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
    spec.pc.zap(1);
    // The older channel goes at once, as the attempt would have let it go within moments.
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    expect(spec.pc.banner.get()?.title).toBe('Channel 3');
    spec.h.provider.hold = false;
    spec.h.provider.releaseHeld();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.observed.releasing.map((r) => [r.info.itemKey, r.reason])).toEqual([
      [ch(0).itemKey, 'zap'],
    ]);
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8', '103.m3u8']);
    expect(playingId(spec)).toBe('103');
  });

  it('a press while a newer attempt still creates its engine (a lazy chunk) stops it before it requests (AC3)', async () => {
    const spec = specs.open({ load: 'frame' });
    spec.h.hlsjs.holdCreate = true;
    await spec.pc.play(FILM);
    void spec.pc.play(ch(1));
    await flush();
    expect(spec.h.hlsjs.created).toBe(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: FILM });
    spec.pc.zap(1);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    spec.h.hlsjs.holdCreate = false;
    spec.h.hlsjs.finishCreate();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['201.mp4', '103.m3u8']);
    expect(playingId(spec)).toBe('103');
  });

  it('previousChannel() takes the same path: after a settled zap still resolving, the channel moved past is never requested (AC3, US-22)', async () => {
    const spec = await watching(ch(0));
    await spec.pc.play(ch(3));
    spec.h.provider.hold = true;
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.h.provider.heldCount).toBe(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(3) });
    spec.pc.previousChannel();
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'zap' });
    expect(spec.pc.banner.get()?.title).toBe('Channel 4');
    spec.h.provider.hold = false;
    spec.h.provider.releaseHeld();
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    await spec.h.time.run(400);
    // Channel 5 never goes out; Channel 4, released by the press, is requested again (§8.2).
    expect(requested(spec)).toEqual(['101.m3u8', '104.m3u8', '104.m3u8']);
    expect(playingId(spec)).toBe('104');
  });

  it('a burst that ends on the channel playing requests nothing and keeps its stream', async () => {
    const spec = await watching(ch(0));
    const before = spec.pc.state.get();
    spec.pc.zap(1);
    spec.pc.zap(1);
    spec.pc.zap(-1);
    spec.pc.zap(-1);
    await spec.h.time.run(400);
    expect(spec.pc.state.get()).toBe(before);
    expect(requested(spec)).toEqual(['101.m3u8']);
    expect(spec.h.meter.openCount).toBe(1);
    expect(spec.pc.banner.get()?.title).toBe('Channel 1');
  });

  it('zap() with no zap list, or with nothing to step from, does nothing', async () => {
    const idle = specs.open();
    idle.pc.zap(1);
    expect(idle.pc.banner.get()).toBeNull();
    expect(idle.h.time.pending()).toBe(0);
    const { accountId, item, itemKey } = ch(0);
    const alone: PlayContext = { accountId, item, itemKey };
    const spec = await watching(alone);
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8']);
    await spec.pc.play(FILM);
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()).toBeNull();
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8', '201.mp4']);
  });

  it('zap() from failed walks the failed channel’s list (Next channel, US-24 AC2)', async () => {
    const spec = specs.open({ load: 'frame' });
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(3));
    expect(spec.pc.state.get().s).toBe('failed');
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('105');
  });

  it('stop() and play() cancel a pending zap and its timer', async () => {
    const spec = await watching(ch(0));
    spec.pc.zap(1);
    await spec.pc.stop('back');
    expect(spec.pc.banner.get()).toBeNull();
    spec.h.time.advance(1_000);
    expect(requested(spec)).toEqual(['101.m3u8']);
    await spec.pc.play(ch(0));
    spec.pc.zap(1);
    await spec.pc.play(FILM);
    await spec.h.time.run(1_000);
    expect(requested(spec)).toEqual(['101.m3u8', '101.m3u8', '201.mp4']);
  });

  it('the settle delay is timings.settleMs', async () => {
    const spec = await watching(ch(0), { timings: { settleMs: 250 } });
    spec.pc.zap(1);
    await spec.h.time.run(249);
    expect(requested(spec)).toEqual(['101.m3u8']);
    await spec.h.time.run(1);
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
  });

  it('previousChannel(): after A then B, plays A; again, plays B (US-22 AC1)', async () => {
    const spec = await watching(ch(0));
    await spec.pc.play(ch(3));
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()?.title).toBe('Channel 1');
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('101');
    spec.pc.previousChannel();
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('104');
  });

  it('previousChannel() works across lists and keeps the context whole, so the next zap walks A’s list (US-22 AC2)', async () => {
    const other = channelList(2).map((e, i) => ({
      ...e,
      item: { ...e.item, id: `90${String(i)}` },
    }));
    const a = liveContext(entries, 1, 'live:1');
    const spec = await watching(a);
    await spec.pc.play(liveContext(other, 0, 'live:2'));
    spec.pc.previousChannel();
    await spec.h.time.run(400);
    const st = spec.pc.state.get();
    expect(st.s === 'playing' && st.ctx).toBe(a);
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('103');
  });

  it('previousChannel() goes through the settle delay: two quick presses request nothing', async () => {
    const spec = await watching(ch(0));
    await spec.pc.play(ch(3));
    spec.pc.previousChannel();
    await spec.h.time.run(200);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()?.title).toBe('Channel 4');
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8', '104.m3u8']);
    expect(playingId(spec)).toBe('104');
  });

  it('previousChannel() while a zap target is pending targets the channel current now, and requests nothing', async () => {
    const spec = await watching(ch(0));
    await spec.pc.play(ch(3));
    spec.pc.zap(1);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()?.title).toBe('Channel 4');
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8', '104.m3u8']);
  });

  it('previousChannel() with no previous channel, or while a film plays, does nothing', async () => {
    const spec = await watching(ch(0));
    const timers = spec.h.time.pending();
    spec.pc.previousChannel();
    expect(spec.h.time.pending()).toBe(timers);
    await spec.pc.play(ch(1));
    await spec.pc.play(FILM);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()).toBeNull();
    await spec.h.time.run(400);
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8', '201.mp4']);
  });

  it('play() of the live channel already playing adopts its zap list without a new request', async () => {
    const spec = await watching(ch(0));
    const favourites = [entries[3], entries[0]].filter((e) => e !== undefined);
    const adopted = liveContext(favourites, 1, 'favourites');
    const seen: string[] = [];
    spec.pc.state.subscribe((st) => seen.push(st.s));
    await spec.pc.play(adopted);
    expect(seen).toEqual(['playing']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: adopted });
    expect(requested(spec)).toEqual(['101.m3u8']);
    spec.pc.zap(-1);
    await spec.h.time.run(400);
    expect(playingId(spec)).toBe('104');
  });

  it('play() of the live channel being started adopts its context: no second request, both play() calls settle at its first frame (T4)', async () => {
    const spec = specs.open();
    let settled = 0;
    void spec.pc.play(ch(0)).then(() => (settled += 1));
    await flush();
    const before = spec.pc.state.get();
    const adopted = liveContext(entries, 0, 'favourites');
    void spec.pc.play(adopted).then(() => (settled += 1));
    await flush();
    const st = spec.pc.state.get();
    expect(st).toEqual(before.s === 'starting' ? { ...before, ctx: adopted } : null);
    expect(settled).toBe(0);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(settled).toBe(2);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: adopted });
    expect(requested(spec)).toEqual(['101.m3u8']);
    // Still resolving: the attempt takes the newer context, with no second resolve.
    const slow = specs.open({ load: 'frame' });
    slow.h.provider.hold = true;
    void slow.pc.play(ch(0));
    await flush();
    void slow.pc.play(adopted);
    expect(slow.h.provider.calls).toHaveLength(1);
    slow.h.provider.releaseHeld();
    await flush();
    expect(slow.pc.state.get()).toMatchObject({ s: 'playing', ctx: adopted });
    expect(requested(slow)).toEqual(['101.m3u8']);
  });

  it('the banner is set by play() of a channel, null on play() of a film and on stop(), kept on failure', async () => {
    const spec = specs.open({ load: 'frame' });
    await spec.pc.play(ch(1));
    expect(spec.pc.banner.get()).toEqual(bannerOf(ch(1)));
    await spec.pc.play(FILM);
    expect(spec.pc.banner.get()).toBeNull();
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(2));
    expect(spec.pc.state.get().s).toBe('failed');
    expect(spec.pc.banner.get()?.title).toBe('Channel 3');
    await spec.pc.stop('back');
    expect(spec.pc.banner.get()).toBeNull();
  });

  it('with nowNext, a copy of the banner gains its channel’s programmes; a newer banner aborts the request; an error adds nothing', async () => {
    const programme: Programme = { channelId: '101', title: 'Programme 1', start: 0, end: 1 };
    const asked: {
      id: string;
      signal: AbortSignal;
      answer: (p: readonly Programme[]) => void;
      fail: () => void;
    }[] = [];
    const spec = specs.open({
      load: 'frame',
      deps: {
        nowNext: (channel, signal) =>
          new Promise((resolve, reject) => {
            asked.push({
              id: channel.id,
              signal,
              answer: resolve,
              fail: () => reject(new Error('epg')),
            });
          }),
      },
    });
    await spec.pc.play(ch(0));
    const first = spec.pc.banner.get();
    asked[0]?.answer([programme]);
    await flush();
    expect(spec.pc.banner.get()).toEqual({ ...first, nowNext: [programme] });
    expect(spec.pc.banner.get()).not.toBe(first);

    spec.pc.zap(1);
    spec.pc.zap(1);
    expect(asked.map((a) => [a.id, a.signal.aborted])).toEqual([
      ['101', true],
      ['102', true],
      ['103', false],
    ]);
    asked[1]?.answer([programme]);
    asked[2]?.answer([]);
    await flush();
    expect(spec.pc.banner.get()).toEqual(bannerOf(ch(2)));
    spec.pc.zap(1);
    asked[3]?.fail();
    await flush();
    expect(spec.pc.banner.get()).toEqual(bannerOf(ch(3)));
    expect(
      spec.h.logger.entries.filter((e) => e.message === 'banner: now/next failed'),
    ).toHaveLength(1);
    await spec.h.time.run(400);
  });
});
