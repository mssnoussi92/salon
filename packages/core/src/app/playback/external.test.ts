// External players (DESIGN.md §11; PRD US-45, PLY-13) and privacy (DESIGN.md §13; AGENTS.md rule
// 12). Every spec of every playback file also ends with ./testing/spec.ts's leak checks.
import { afterEach, describe, expect, it } from 'vitest';
import { appError, type ItemSummary } from '../../domain/index.ts';
import type { ExternalOutcome, PlaybackState, PlayContext } from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import { FAKE_ORIGIN } from './testing/fake-source.ts';
import {
  HLSJS,
  channelList,
  externalRoute,
  film,
  liveContext,
  vodContext,
} from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3);
const ch = (index: number): PlayContext => liveContext(entries, index);
const FILM = vodContext(film('201', 'mkv'));

async function watching(spec: Spec, ctx: PlayContext): Promise<void> {
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
}

const fileOf = (outcome: ExternalOutcome): string =>
  'source' in outcome ? outcome.source.url.slice(outcome.source.url.lastIndexOf('/') + 1) : '';

describe('external players (DESIGN.md §11; US-45, PLY-13)', () => {
  it('externalOptions() asks the port with the mode and container (live: the live format), no URL', () => {
    const spec = specs.open({ externalKinds: ['vlc-ios', 'copy-link'] });
    expect(spec.pc.externalOptions(FILM)).toEqual(['vlc-ios', 'copy-link']);
    expect(spec.pc.externalOptions(ch(0))).toEqual(['vlc-ios', 'copy-link']);
    const bare = { ...film('202'), container: undefined } as unknown as ItemSummary;
    spec.pc.externalOptions(vodContext(bare));
    expect(spec.h.external.asked).toEqual([
      { mode: 'vod', container: 'mkv' },
      { mode: 'live', container: 'm3u8' },
      { mode: 'vod', container: '' },
    ]);
    expect(spec.h.provider.calls).toEqual([]);
  });

  it('externalOptions() is empty when the port offers nothing (the LG)', () => {
    const spec = specs.open({ externalKinds: [] });
    expect(spec.pc.externalOptions(FILM)).toEqual([]);
  });

  it('openExternally() stops the current playback with "external" before resolving the URL', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'] });
    await watching(spec, ch(0));
    spec.h.hlsjs.engine.releaseMode = 'hold';
    spec.h.provider.hold = false;
    const opened = spec.pc.openExternally('vlc-ios', FILM);
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'external' });
    expect(spec.h.provider.calls).toHaveLength(1);
    spec.h.hlsjs.engine.finishRelease();
    expect(await opened).toEqual({ result: 'opened' });
    expect(spec.h.provider.calls[1]?.target).toEqual({
      kind: 'movie',
      id: '201',
      container: 'mkv',
    });
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['external']);
  });

  it('openExternally() without ctx uses the item playing; with nothing playing, "failed"', async () => {
    const spec = specs.open({ externalKinds: ['copy-link'] });
    expect(await spec.pc.openExternally('copy-link')).toEqual({ result: 'failed' });
    expect(spec.h.provider.calls).toEqual([]);
    await watching(spec, FILM);
    const outcome = await spec.pc.openExternally('copy-link');
    expect(outcome.result).toBe('show-link');
    expect(fileOf(outcome)).toBe('201.mkv');
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    // The failed screen's item counts as the item shown.
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(1));
    expect(fileOf(await spec.pc.openExternally('copy-link'))).toBe('102.m3u8');
  });

  it('an option the device does not offer gives "failed"', async () => {
    const spec = specs.open({ externalKinds: ['copy-link'] });
    expect(await spec.pc.openExternally('vlc-ios', FILM)).toEqual({ result: 'failed' });
    const series: ItemSummary = {
      kind: 'series',
      id: '401',
      name: 'S',
      title: 'S',
      categoryIds: [],
    };
    expect(await spec.pc.openExternally('copy-link', vodContext(series))).toEqual({
      result: 'failed',
    });
    expect(spec.h.provider.calls).toEqual([]);
    expect(spec.h.external.opened).toEqual([]);
  });

  it('copy-link returns show-link with the source and hands nothing to the port (US-45 AC3)', async () => {
    const spec = specs.open({ externalKinds: ['copy-link'] });
    const outcome = await spec.pc.openExternally('copy-link', FILM);
    expect(outcome).toEqual({
      result: 'show-link',
      source: { url: `${FAKE_ORIGIN}/movie/USER/PASS/201.mkv`, mode: 'vod', container: 'mkv' },
    });
    expect(spec.h.external.opened).toEqual([]);
    expect(spec.lease.holder.get()).toBeNull();
  });

  it('vlc-ios, android-intent and launcher-bridge hand the source and title to the port and return opened, unknown or failed', async () => {
    const results = ['opened', 'unknown', 'failed'] as const;
    const kinds = ['vlc-ios', 'android-intent', 'launcher-bridge'] as const;
    for (const [i, kind] of kinds.entries()) {
      const spec = specs.open({ externalKinds: [kind] });
      spec.h.external.result = results[i] ?? 'opened';
      expect(await spec.pc.openExternally(kind, FILM)).toEqual({ result: results[i] });
      expect(
        spec.h.external.opened.map((o) => [
          o.kind,
          o.title,
          fileOf({ result: 'show-link', source: o.source }),
        ]),
      ).toEqual([[kind, 'Film', '201.mkv']]);
    }
    const throwing = specs.open({ externalKinds: ['vlc-ios'] });
    throwing.h.external.port.open = () => Promise.reject(new Error('bridge gone'));
    expect(await throwing.pc.openExternally('vlc-ios', FILM)).toEqual({ result: 'failed' });
  });

  it('android-intent (US-45d): the channel playing is let go, no stream open and the lease the other app’s, before the port opens it', async () => {
    const spec = specs.open({ externalKinds: ['android-intent'] });
    await watching(spec, ch(0));
    expect(spec.h.meter.openCount).toBe(1);
    const atOpen: { open: number; holder: unknown; state: string }[] = [];
    const { port } = spec.h.external;
    const open = port.open.bind(port);
    port.open = (kind, source, meta) => {
      atOpen.push({
        open: spec.h.meter.openCount,
        holder: spec.lease.holder.get(),
        state: spec.pc.state.get().s,
      });
      return open(kind, source, meta);
    };
    spec.h.external.result = 'unknown';
    expect(await spec.pc.openExternally('android-intent', FILM)).toEqual({ result: 'unknown' });
    // Salon's stream was closed before the other app was asked: one stream per screen. The
    // external holder is taken just before the port is called (Diagnostics, L6).
    expect(atOpen).toEqual([
      { open: 0, holder: { itemKey: FILM.itemKey, via: 'external' }, state: 'idle' },
    ]);
    expect(spec.h.meter.maxOpen).toBe(1);
    expect(spec.observed.releasing.map((r) => r.reason)).toEqual(['external']);
    expect(
      spec.h.external.opened.map((o) => [
        o.kind,
        fileOf({ result: 'show-link', source: o.source }),
      ]),
    ).toEqual([['android-intent', '201.mkv']]);
    expect(spec.h.logger.text()).not.toContain('PASS');
  });

  it('records an external lease holder that the next play() lets go at once', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'] });
    await spec.pc.openExternally('vlc-ios', FILM);
    expect(spec.lease.holder.get()).toEqual({ itemKey: FILM.itemKey, via: 'external' });
    void spec.pc.play(ch(0));
    await flush();
    expect(spec.lease.holder.get()).toMatchObject({ via: 'direct', engine: 'hlsjs' });
    expect(spec.h.meter.events.map((e) => e.target)).toEqual(['101.m3u8']);
    // A stop lets an external holder go as well (T3).
    const other = specs.open({ externalKinds: ['vlc-ios'] });
    await other.pc.openExternally('vlc-ios', FILM);
    await other.pc.stop('back');
    expect(other.lease.holder.get()).toBeNull();
  });

  it('a resolve failure gives "failed", logged by its code', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'] });
    spec.h.provider.failNext(appError('ACCOUNT_EXPIRED', 'play'));
    expect(await spec.pc.openExternally('vlc-ios', FILM)).toEqual({ result: 'failed' });
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'external: resolve failed',
      fields: { kind: 'movie', id: '201', code: 'ACCOUNT_EXPIRED', op: 'open-external' },
    });
    expect(spec.h.external.opened).toEqual([]);
  });

  it('a play() while the URL is resolved wins: the other app is not opened', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'], load: 'frame' });
    spec.h.provider.hold = true;
    const opened = spec.pc.openExternally('vlc-ios', FILM);
    await flush();
    spec.h.provider.hold = false;
    await spec.pc.play(ch(0));
    spec.h.provider.releaseHeld();
    expect(await opened).toEqual({ result: 'failed' });
    expect(spec.h.external.opened).toEqual([]);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(0) });
  });

  it('play() never opens another app, even when an external route comes first', async () => {
    const spec = specs.open({
      live: [externalRoute('vlc-ios'), HLSJS],
      externalKinds: ['vlc-ios'],
    });
    void spec.pc.play(ch(0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await flush();
    expect(spec.h.external.opened).toEqual([]);
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', external: ['vlc-ios'] });
  });
});

describe('another app from a failure (BUG-PLY-12; DESIGN.md §5.4, §11)', () => {
  type Failed = Extract<PlaybackState, { readonly s: 'failed' }>;

  /** Channel 1 played, then CH+ to channel 2, which fails to load: the panel's channel. */
  async function failedAfterZap(spec: Spec): Promise<Failed> {
    await watching(spec, ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.failLoad({ kind: 'network' });
    await spec.h.time.run(0);
    const st = spec.pc.state.get();
    if (st.s !== 'failed') throw new Error(`state ${st.s}, not failed`);
    expect(st.ctx.itemKey).toBe(ch(1).itemKey);
    return st;
  }

  const requested = (spec: Spec): string[] =>
    spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).map((e) => e.target);

  it('Open in another app from a failed channel: the failure, its words and its banner stay; CH+ then plays the next channel', async () => {
    const spec = specs.open({ externalKinds: ['android-intent'] });
    const failed = await failedAfterZap(spec);
    const banner = spec.pc.banner.get();
    const told = spec.observed.releasing.length;
    expect(await spec.pc.openExternally('android-intent', failed.ctx)).toEqual({
      result: 'opened',
    });
    // Nothing in-app was held (DESIGN.md §4.1): no release, the same state, the same banner.
    expect(spec.pc.state.get()).toBe(failed);
    expect(spec.pc.banner.get()).toBe(banner);
    expect(spec.observed.releasing).toHaveLength(told);
    expect(spec.lease.holder.get()).toEqual({ itemKey: failed.ctx.itemKey, via: 'external' });
    expect(
      spec.h.external.opened.map((o) => fileOf({ result: 'show-link', source: o.source })),
    ).toEqual(['102.m3u8']);
    // CH+ from the failure (US-20; OD-14 item 3): channel 3, the other app's holder let go first.
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 3' });
    await spec.h.time.run(400);
    expect(spec.lease.holder.get()).toMatchObject({ via: 'direct', engine: 'hlsjs' });
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(2).itemKey } });
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8', '103.m3u8']);
    expect(spec.h.meter.maxOpen).toBe(1);
  });

  it('Copy stream link from a failed channel: the link, the failure kept; CH−, a swipe’s zap, steps from it', async () => {
    const spec = specs.open({ externalKinds: ['copy-link'] });
    const failed = await failedAfterZap(spec);
    const outcome = await spec.pc.openExternally('copy-link', failed.ctx);
    expect(fileOf(outcome)).toBe('102.m3u8');
    expect(spec.pc.state.get()).toBe(failed);
    expect(spec.lease.holder.get()).toBeNull();
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 1' });
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(0).itemKey } });
  });

  it('previous channel after another app: back to the channel watched before the failure (US-22)', async () => {
    const spec = specs.open({ externalKinds: ['android-intent'] });
    const failed = await failedAfterZap(spec);
    await spec.pc.openExternally('android-intent', failed.ctx);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 1' });
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(0).itemKey } });
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8', '101.m3u8']);
  });

  it('without ctx, the failed item is the one shown: kept too; Try again starts it, the holder let go', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'] });
    const failed = await failedAfterZap(spec);
    expect(await spec.pc.openExternally('vlc-ios')).toEqual({ result: 'opened' });
    expect(spec.pc.state.get()).toBe(failed);
    const again = spec.pc.play(failed.ctx);
    await flush();
    expect(spec.lease.holder.get()).toMatchObject({ via: 'direct' });
    spec.h.hlsjs.engine.firstFrame();
    await again;
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: { itemKey: ch(1).itemKey } });
  });

  it('another item handed over from a failure: stopped as before (T20)', async () => {
    const spec = specs.open({ externalKinds: ['vlc-ios'] });
    await failedAfterZap(spec);
    expect(await spec.pc.openExternally('vlc-ios', FILM)).toEqual({ result: 'opened' });
    expect(spec.pc.state.get()).toEqual({ s: 'idle' });
    expect(spec.pc.banner.get()).toBeNull();
  });

  it('a zap pressed from the failure and not settled goes; the failed channel is named again', async () => {
    const spec = specs.open({ externalKinds: ['copy-link'] });
    const failed = await failedAfterZap(spec);
    spec.pc.zap(1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 3' });
    const outcome = await spec.pc.openExternally('copy-link', failed.ctx);
    expect(outcome.result).toBe('show-link');
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
    await spec.h.time.run(10_000);
    expect(spec.pc.state.get()).toBe(failed);
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
  });

  it('the page hidden or a newer start while its URL resolves: no other app, the failure kept or replaced', async () => {
    const hidden = specs.open({ externalKinds: ['vlc-ios'] });
    const failed = await failedAfterZap(hidden);
    hidden.h.provider.hold = true;
    const opened = hidden.pc.openExternally('vlc-ios', failed.ctx);
    await flush();
    hidden.h.lifecycle.fire('hidden');
    hidden.h.provider.releaseHeld();
    expect(await opened).toEqual({ result: 'failed' });
    expect(hidden.h.external.opened).toEqual([]);
    expect(hidden.pc.state.get()).toBe(failed);

    const retried = specs.open({ externalKinds: ['vlc-ios'] });
    const before = await failedAfterZap(retried);
    retried.h.provider.hold = true;
    const handed = retried.pc.openExternally('vlc-ios', before.ctx);
    await flush();
    retried.h.provider.hold = false;
    const again = retried.pc.play(before.ctx);
    retried.h.provider.releaseHeld();
    expect(await handed).toEqual({ result: 'failed' });
    expect(retried.h.external.opened).toEqual([]);
    await flush();
    retried.h.hlsjs.engine.firstFrame();
    await again;
    expect(retried.pc.state.get()).toMatchObject({ s: 'playing' });
  });

  it('a failed film handed over: the failure stays too', async () => {
    const spec = specs.open({ externalKinds: ['android-intent'] });
    void spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'format' });
    await spec.h.time.run(0);
    const failed = spec.pc.state.get();
    expect(failed).toMatchObject({ s: 'failed' });
    expect(await spec.pc.openExternally('android-intent', FILM)).toEqual({ result: 'opened' });
    expect(spec.pc.state.get()).toBe(failed);
    expect(spec.pc.banner.get()).toBeNull();
  });
});

describe('another app from a channel playing (BUG-PLY-13; DESIGN.md §8.1, §11)', () => {
  const requested = (spec: Spec): string[] =>
    spec.h.meter.requestsSince(Number.NEGATIVE_INFINITY).map((e) => e.target);

  /** Channel 1, then channel 2, playing: the channel the person hands over. */
  async function onSecond(options: Parameters<typeof specs.open>[0]): Promise<Spec> {
    const spec = specs.open(options);
    await watching(spec, ch(0));
    await watching(spec, ch(1));
    return spec;
  }

  /** The settle delay ends and the channel zapped to shows its first frame. */
  async function settles(spec: Spec): Promise<string | undefined> {
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.firstFrame();
    await flush();
    const st = spec.pc.state.get();
    return st.s === 'playing' ? st.ctx.item.id : undefined;
  }

  const zaps: [string, (spec: Spec) => void, string][] = [
    ['CH+', (spec) => spec.pc.zap(1), '103'],
    ['CH−', (spec) => spec.pc.zap(-1), '101'],
    ['previous channel', (spec) => spec.pc.previousChannel(), '101'],
  ];

  it.each(zaps)(
    'Open in another app, the page hidden by it, then shown: %s steps from the channel handed over',
    async (_name, press, target) => {
      const spec = await onSecond({ externalKinds: ['android-intent'] });
      expect(await spec.pc.openExternally('android-intent')).toEqual({ result: 'opened' });
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
      expect(spec.pc.banner.get()).toBeNull();
      spec.h.lifecycle.fire('hidden');
      spec.h.lifecycle.fire('visible');
      expect(spec.pc.state.get()).toEqual({ s: 'idle' });
      press(spec);
      expect(spec.pc.banner.get()?.itemKey).toBe(ch(Number(target) - 101).itemKey);
      expect(await settles(spec)).toBe(target);
      // The other app's holder went with the next stream, and never two streams (the spec's meter).
      expect(spec.lease.holder.get()).toMatchObject({ via: 'direct', engine: 'hlsjs' });
      expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8', `${target}.m3u8`]);
    },
  );

  it.each(zaps)('Copy stream link: %s steps from the channel', async (_name, press, target) => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    expect(fileOf(await spec.pc.openExternally('copy-link'))).toBe('102.m3u8');
    press(spec);
    expect(await settles(spec)).toBe(target);
  });

  it('a burst counts from it, and one that comes back to it plays it again', async () => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    await spec.pc.openExternally('copy-link');
    spec.pc.zap(1);
    spec.pc.zap(-1);
    expect(spec.pc.banner.get()).toMatchObject({ title: 'Channel 2' });
    expect(await settles(spec)).toBe('102');
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8', '102.m3u8']);
  });

  it('handed over twice, the link’s Try again: still the channel to step from', async () => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    spec.h.provider.failNext(appError('PROVIDER_UNREACHABLE', 'play'));
    expect(await spec.pc.openExternally('copy-link')).toEqual({ result: 'failed' });
    expect((await spec.pc.openExternally('copy-link', ch(1))).result).toBe('show-link');
    spec.pc.zap(1);
    expect(await settles(spec)).toBe('103');
  });

  it('a CH+ not settled at the press goes; it steps from the channel on the picture, not the one aimed at', async () => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    spec.pc.zap(1);
    await spec.pc.openExternally('copy-link');
    expect(spec.pc.banner.get()).toBeNull();
    await spec.h.time.run(10_000);
    expect(requested(spec)).toEqual(['101.m3u8', '102.m3u8']);
    spec.pc.zap(-1);
    expect(await settles(spec)).toBe('101');
  });

  it('a zap settled and still resolving at the press: from the channel on the picture too', async () => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    spec.h.provider.hold = true;
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', ctx: ch(1) });
    const stopped = spec.pc.stop('external');
    spec.h.provider.hold = false;
    spec.h.provider.releaseHeld();
    await stopped;
    spec.pc.zap(-1);
    expect(await settles(spec)).toBe('101');
  });

  it('Back leaves nothing to step from', async () => {
    const spec = await onSecond({ externalKinds: ['copy-link'] });
    await spec.pc.openExternally('copy-link');
    await spec.pc.stop('back');
    spec.pc.zap(1);
    spec.pc.previousChannel();
    expect(spec.pc.banner.get()).toBeNull();
    expect(spec.h.time.pending()).toBe(0);
  });

  const meanwhile: [string, (spec: Spec) => void, string | null][] = [
    ['CH+, not settled yet,', (spec) => spec.pc.zap(1), '103'],
    ['a play()', (spec) => void spec.pc.play(ch(2)), '103'],
    ['the page hidden', (spec) => spec.h.lifecycle.fire('hidden'), null],
    ['Back', (spec) => void spec.pc.stop('back'), null],
  ];

  it.each(meanwhile)(
    '%s while the stream is still being let go: no other app, no lease taken from what follows',
    async (_name, act, plays) => {
      const spec = await onSecond({ externalKinds: ['android-intent'] });
      spec.h.hlsjs.engine.releaseMode = 'hold';
      const opened = spec.pc.openExternally('android-intent');
      await flush();
      act(spec);
      spec.h.hlsjs.engine.releaseMode = 'now';
      spec.h.hlsjs.engine.finishRelease();
      expect(await opened).toEqual({ result: 'failed' });
      expect(spec.h.external.opened).toEqual([]);
      const playing = await settles(spec);
      expect(playing).toBe(plays ?? undefined);
      expect(spec.lease.holder.get()?.via ?? null).toBe(plays === null ? null : 'direct');
    },
  );

  it.each(meanwhile)('%s while its URL resolves: the same', async (_name, act, plays) => {
    const spec = await onSecond({ externalKinds: ['android-intent'] });
    spec.h.provider.hold = true;
    const opened = spec.pc.openExternally('android-intent');
    await flush();
    spec.h.provider.hold = false;
    act(spec);
    spec.h.provider.releaseHeld();
    expect(await opened).toEqual({ result: 'failed' });
    expect(spec.h.external.opened).toEqual([]);
    expect(await settles(spec)).toBe(plays ?? undefined);
  });
});

describe('privacy (DESIGN.md §13; AGENTS.md rule 12)', () => {
  /** Drives most paths once: play, zap, fallback, failure, external, stop. */
  async function everything(spec: Spec): Promise<void> {
    await watching(spec, ch(0));
    spec.pc.zap(1);
    await spec.h.time.run(400);
    spec.h.hlsjs.engine.failLoad({ kind: 'format' });
    await flush();
    await watching(spec, FILM);
    spec.h.html5.engine.emit('error', { kind: 'http', httpStatus: 404 });
    await flush();
    spec.h.provider.failNext(appError('UNKNOWN', 'play'));
    await spec.pc.play(ch(2));
    await spec.pc.openExternally('copy-link', FILM);
    await spec.pc.openExternally('vlc-ios', FILM);
    void spec.pc.play(ch(1));
    await spec.h.time.run(20_000);
    await spec.pc.stop('back');
  }

  it('no log entry holds provider.example, USER or PASS, in any scenario of this file', async () => {
    const spec = specs.open({ externalKinds: ['copy-link', 'vlc-ios'] });
    await everything(spec);
    expect(spec.h.logger.entries.length).toBeGreaterThan(10);
    const text = spec.h.logger.text();
    for (const leak of ['provider.example', 'USER', 'PASS', 'http:'])
      expect(text).not.toContain(leak);
  });

  it('no state, store value, observer payload or failed error holds a PlaybackSource or its URL', async () => {
    const spec = specs.open({ externalKinds: ['copy-link', 'vlc-ios'] });
    const values: unknown[] = [];
    for (const store of [
      spec.pc.state,
      spec.pc.position,
      spec.pc.banner,
      spec.pc.tracks,
      spec.pc.stillWatching,
    ]) {
      store.subscribe((value: unknown) => values.push(value));
    }
    await everything(spec);
    const text = JSON.stringify([values, spec.observed]);
    expect(values.length).toBeGreaterThan(10);
    for (const leak of ['USER', 'PASS', '"url"', '201.mkv', '101.m3u8'])
      expect(text).not.toContain(leak);
  });

  it('logs the kind and the provider id, never the ItemKey or a title', async () => {
    const spec = specs.open({ externalKinds: ['copy-link', 'vlc-ios'] });
    await everything(spec);
    const allowed = new Set([
      'kind',
      'id',
      'engine',
      'via',
      'reason',
      'code',
      'op',
      'error',
      'httpStatus',
      'muted',
      'try',
      'option',
      'result',
      'hook',
      'from',
      'to',
      'cause',
      'why',
      'afterMs',
    ]);
    for (const entry of spec.h.logger.entries) {
      for (const key of Object.keys(entry.fields ?? {})) expect(allowed).toContain(key);
    }
    const text = spec.h.logger.text();
    for (const leak of ['Channel', 'Film', '|live|', '|movie|']) expect(text).not.toContain(leak);
    expect(text).toContain('live 101');
  });
});
