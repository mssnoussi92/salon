// The fakes the controller's specs run on (DESIGN.md §12) behave as those specs assume: the
// engine opens a stream on load and closes it only when release() has finished, the meter sees
// overlaps, the clock runs timers in order, and nothing keeps a URL where it shouldn't.
import { describe, expect, it } from 'vitest';
import { AppFailure, toAppError } from '../../../domain/index.ts';
import { EngineFailure, type EngineTracks } from '../../../ports/index.ts';
import { createFakeClock, flush } from './fake-clock.ts';
import { FakeEngineFactory, FakePlayerEngine, StreamMeter, fakeVideoHost } from './fake-engine.ts';
import {
  createFakeExternal,
  createFakeInput,
  createFakeLifecycle,
  createFakeLogger,
  createFakeRoutes,
} from './fake-platform.ts';
import { FAKE_ORIGIN, FakeSourceProvider, fakeSourceFor, resolverFor } from './fake-source.ts';
import {
  ACCOUNT,
  HLSJS,
  HTML5,
  RELAY,
  channelList,
  episode,
  externalRoute,
  film,
  liveContext,
  profile,
  vodContext,
} from './fixtures.ts';
import { createPlaybackHarness } from './harness.ts';

const LIVE = fakeSourceFor({ kind: 'live', id: '101' }, { liveFormat: 'm3u8' });
const signal = (): AbortSignal => new AbortController().signal;

/** The rejection of `p` as an EngineFailure's kind, or 'resolved'. */
async function outcome(p: Promise<void>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (caught) {
    return caught instanceof EngineFailure ? caught.error.kind : 'other';
  }
}

describe('createFakeClock', () => {
  it('runs due timers in time order, each at its own time, and skips cancelled ones', () => {
    const t = createFakeClock(1_000);
    const seen: string[] = [];
    t.clock.after(300, () => seen.push(`b@${String(t.time())}`));
    t.clock.after(100, () => seen.push(`a@${String(t.time())}`));
    const cancel = t.clock.after(200, () => seen.push('cancelled'));
    cancel();
    cancel();
    t.advance(250);
    expect(seen).toEqual(['a@100']);
    expect(t.clock.now()).toBe(1_250);
    t.advance(100);
    expect(seen).toEqual(['a@100', 'b@300']);
    expect(t.pending()).toBe(0);
  });

  it('keeps the order of timers due at the same time, and runs a timer set by a timer', () => {
    const t = createFakeClock();
    const seen: number[] = [];
    t.clock.after(10, () => {
      seen.push(1);
      t.clock.after(5, () => seen.push(3));
    });
    t.clock.after(10, () => seen.push(2));
    t.clock.after(-5, () => seen.push(0));
    t.advance(20);
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(t.clock.monotonic()).toBe(20);
  });

  it('run() lets promises settle between timers', async () => {
    const t = createFakeClock();
    const seen: string[] = [];
    t.clock.after(10, () => {
      void Promise.resolve().then(() => seen.push('continuation'));
    });
    t.clock.after(10, () => seen.push('second timer'));
    await t.run(10);
    expect(seen).toEqual(['continuation', 'second timer']);
    await t.run(5);
    expect(t.time()).toBe(15);
  });

  it('flush() drains chained continuations', async () => {
    let n = 0;
    void Promise.resolve()
      .then(() => (n += 1))
      .then(() => (n += 1))
      .then(() => (n += 1));
    await flush();
    expect(n).toBe(3);
  });
});

describe('StreamMeter and FakePlayerEngine', () => {
  const setup = (release: 'now' | 'hold' = 'now') => {
    const t = createFakeClock();
    const meter = new StreamMeter(t.time);
    const a = new FakePlayerEngine({ id: 'html5', meter, release, duration: 60 });
    const b = new FakePlayerEngine({ id: 'hlsjs', meter });
    return { t, meter, a, b };
  };

  it('opens a stream on load and closes it on release, with the file as its label', async () => {
    const { meter, a } = setup();
    const load = a.load(LIVE, { signal: signal() });
    expect(meter.openCount).toBe(1);
    expect(a.loading).toBe(true);
    a.firstFrame();
    expect(await outcome(load)).toBe('resolved');
    expect(a.paused()).toBe(false);
    await a.release();
    expect(meter.openCount).toBe(0);
    expect(meter.events.map((e) => `${e.type} ${e.target}`)).toEqual([
      'request 101.m3u8',
      'detached 101.m3u8',
    ]);
    expect(JSON.stringify(meter.events)).not.toContain('USER');
  });

  it('counts two engines loading at once as two open streams (the overlap the lease prevents)', () => {
    const { meter, a, b } = setup();
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    void b.load(LIVE, { signal: signal() }).catch(() => undefined);
    expect(meter.maxOpen).toBe(2);
  });

  it('keeps the stream open after an abort until release() (an abort alone is not a release)', async () => {
    const { meter, a } = setup();
    const ac = new AbortController();
    const load = a.load(LIVE, { signal: ac.signal });
    ac.abort();
    expect(await outcome(load)).toBe('aborted');
    expect(meter.openCount).toBe(1);
    await a.release();
    expect(meter.openCount).toBe(0);
  });

  it('refuses a load whose signal is already aborted, without a request', async () => {
    const { meter, a } = setup();
    const ac = new AbortController();
    ac.abort();
    expect(await outcome(a.load(LIVE, { signal: ac.signal }))).toBe('aborted');
    expect(meter.events).toEqual([]);
  });

  it('counts a second load on the same engine, with no release between, as a second stream', async () => {
    const { meter, a } = setup();
    const first = a.load(LIVE, { signal: signal() });
    const second = a.load(fakeSourceFor({ kind: 'live', id: '102' }, { liveFormat: 'ts' }), {
      signal: signal(),
      muted: true,
      startAtSec: 5,
    });
    expect(await outcome(first)).toBe('aborted');
    expect(meter.maxOpen).toBe(2);
    expect(a.openStreams).toBe(2);
    expect(meter.events.map((e) => `${e.type} ${e.target}`)).toEqual([
      'request 101.m3u8',
      'request 102.ts',
    ]);
    expect(a.muted).toBe(true);
    expect(a.position()).toBe(5);
    expect(a.calls).toEqual(['load 101.m3u8 muted=false at=-', 'load 102.ts muted=true at=5']);
    await a.release();
    expect(await outcome(second)).toBe('aborted');
    expect([meter.openCount, a.openStreams]).toEqual([0, 0]);
  });

  it('counts a load during a held release as a second stream, which that release leaves open', async () => {
    const { meter, a } = setup('hold');
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    a.firstFrame();
    const released = a.release();
    void a
      .load(fakeSourceFor({ kind: 'live', id: '102' }, { liveFormat: 'm3u8' }), {
        signal: signal(),
      })
      .catch(() => undefined);
    expect(meter.maxOpen).toBe(2);
    const log = (): string[] => meter.events.map((e) => `${e.type} ${e.target}`);
    expect(log()).toEqual(['request 101.m3u8', 'request 102.m3u8']);
    a.finishRelease();
    await released;
    expect(log()).toEqual(['request 101.m3u8', 'request 102.m3u8', 'detached 101.m3u8']);
    expect(meter.openCount).toBe(1);
    a.releaseMode = 'now';
    await a.release();
    expect(log()).toHaveLength(4);
    expect(meter.openCount).toBe(0);
  });

  it('a release() that joins a held run detaches what was opened before it, too', async () => {
    const { meter, a } = setup('hold');
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    const first = a.release();
    void a
      .load(fakeSourceFor({ kind: 'live', id: '102' }, { liveFormat: 'm3u8' }), {
        signal: signal(),
      })
      .catch(() => undefined);
    const second = a.release();
    a.finishRelease();
    await Promise.all([first, second]);
    expect([meter.maxOpen, meter.openCount, a.openStreams]).toEqual([2, 0, 0]);
  });

  it('fails a pending load with the given error; load mode frame resolves on its own', async () => {
    const { a, b } = setup();
    const load = a.load(LIVE, { signal: signal() });
    a.failLoad({ kind: 'cors' });
    expect(await outcome(load)).toBe('cors');
    a.failLoad({ kind: 'format' }); // nothing pending: no effect
    b.loadMode = 'frame';
    expect(await outcome(b.load(LIVE, { signal: signal() }))).toBe('resolved');
    b.firstFrame(); // nothing pending: no effect
  });

  it('holds release() until finishRelease(), and shares that run with a second call', async () => {
    const { meter, a } = setup('hold');
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    let done = 0;
    void a.release().then(() => (done += 1));
    void a.release().then(() => (done += 1));
    await flush();
    expect(a.releasing).toBe(true);
    expect(meter.openCount).toBe(1);
    a.finishRelease();
    await flush();
    expect(done).toBe(2);
    expect(meter.openCount).toBe(0);
    expect(a.releasing).toBe(false);
    a.finishRelease(); // nothing held: no effect
  });

  it('mirrors pause and play into paused(), and refuses play() while blocked', async () => {
    const { a } = setup();
    const seen: string[] = [];
    a.on('pause', () => seen.push('pause'));
    a.on('playing', () => seen.push('playing'));
    a.pause();
    expect(a.paused()).toBe(true);
    await a.play();
    expect(a.paused()).toBe(false);
    a.playBlocked = true;
    expect(await outcome(a.play())).toBe('blocked');
    a.emit('pause', undefined);
    expect(a.paused()).toBe(true);
    a.emit('playing', undefined);
    expect(a.paused()).toBe(false);
    expect(seen).toEqual(['pause', 'playing', 'pause', 'playing']);
  });

  it('records seeks, mutes and track picks, and reports tracks and position', () => {
    const { a } = setup();
    const tracks: EngineTracks = {
      audio: [{ id: 'a1', kind: 'audio', lang: 'fre' }],
      text: [{ id: 't1', kind: 'text', label: 'Arabic' }],
    };
    expect(a.tracks()).toEqual({ audio: [], text: [] });
    a.emit('tracks', tracks);
    a.emit('timeupdate', 42);
    a.seek(30);
    a.setMuted(false);
    a.selectAudio('a1');
    a.selectText(null);
    expect(a.tracks()).toBe(tracks);
    expect(a.position()).toBe(30);
    expect([a.audioId, a.textId]).toEqual(['a1', null]);
    expect(a.calls).toEqual(['seek 30', 'setMuted false', 'selectAudio a1', 'selectText null']);
  });

  it('reports a duration for a loaded VOD source only: none before a load or for live', () => {
    const { a, b } = setup();
    const film = fakeSourceFor({ kind: 'movie', id: '201' }, { liveFormat: 'm3u8' });
    expect(a.duration()).toBeUndefined();
    void a.load(film, { signal: signal() }).catch(() => undefined);
    expect(a.duration()).toBe(60);
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    expect(a.duration()).toBeUndefined();
    void b.load(film, { signal: signal() }).catch(() => undefined);
    expect(b.duration()).toBeUndefined();
  });

  it('counts listeners, so a spec can check the controller let go of an engine', () => {
    const { a } = setup();
    const offTracks = a.on('tracks', () => undefined);
    const offError = a.on('error', () => undefined);
    expect(a.listenerCount()).toBe(2);
    expect(a.listenerCount('tracks')).toBe(1);
    offTracks();
    offError();
    offError();
    expect(a.listenerCount()).toBe(0);
  });

  it('lists requests since a time, for "no stream request after stop" (US-47 AC4)', async () => {
    const { t, meter, a } = setup();
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    await a.release();
    t.advance(1_000);
    expect(meter.requestsSince(1_000)).toEqual([]);
    void a.load(LIVE, { signal: signal() }).catch(() => undefined);
    expect(meter.requestsSince(1_000)).toHaveLength(1);
  });
});

describe('FakeEngineFactory', () => {
  it('creates its one engine on the given host, counts creations, and can fail', async () => {
    const meter = new StreamMeter(() => 0);
    const factory = new FakeEngineFactory({ id: 'hlsjs', meter });
    const host = fakeVideoHost();
    expect(factory.presentation).toBe('embedded');
    expect(factory.isAvailable()).toBe(true);
    expect(await factory.create(host)).toBe(factory.engine);
    expect(factory.hosts).toEqual([host]);
    factory.createFails = true;
    await expect(factory.create(host)).rejects.toThrow('chunk for hlsjs failed');
    expect(factory.created).toBe(2);
  });

  it('holds create() until finishCreate(), like a lazy chunk still loading', async () => {
    const factory = new FakeEngineFactory({ id: 'hlsjs', meter: new StreamMeter(() => 0) });
    factory.holdCreate = true;
    let made: unknown = null;
    void factory.create(fakeVideoHost()).then((engine) => (made = engine));
    await flush();
    expect(made).toBeNull();
    factory.finishCreate();
    await flush();
    expect(made).toBe(factory.engine);
  });
});

describe('FakeSourceProvider', () => {
  it('builds the original URL with placeholders only, per kind', () => {
    expect(LIVE).toEqual({
      url: `${FAKE_ORIGIN}/live/USER/PASS/101.m3u8`,
      mode: 'live',
      container: 'm3u8',
    });
    const prefs = { liveFormat: 'ts' } as const;
    expect(fakeSourceFor({ kind: 'movie', id: '201' }, prefs).url).toBe(
      `${FAKE_ORIGIN}/movie/USER/PASS/201.mp4`,
    );
    expect(fakeSourceFor({ kind: 'episode', id: '301', container: 'mkv' }, prefs)).toEqual({
      url: `${FAKE_ORIGIN}/series/USER/PASS/301.mkv`,
      mode: 'vod',
      container: 'mkv',
    });
  });

  it('records each call, fails on demand, and holds calls like a slow worker', async () => {
    const provider = new FakeSourceProvider();
    const accounts: (typeof ACCOUNT)[] = [];
    const resolver = resolverFor(provider, accounts);
    const prefs = { liveFormat: 'm3u8' } as const;
    const target = { kind: 'live', id: '101' } as const;
    expect((await resolver.resolvePlayback(ACCOUNT, target, prefs)).container).toBe('m3u8');
    provider.failNext({ code: 'UNKNOWN', op: 'play' });
    const failed = await resolver.resolvePlayback(ACCOUNT, target, prefs).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(AppFailure);
    expect(toAppError(failed, 'start')).toEqual({ code: 'UNKNOWN', op: 'play' });
    provider.hold = true;
    let resolved = false;
    void provider.resolvePlayback(target, prefs).then(() => (resolved = true));
    await flush();
    expect([provider.heldCount, resolved]).toEqual([1, false]);
    provider.releaseHeld();
    await flush();
    expect([provider.heldCount, resolved]).toEqual([0, true]);
    expect(provider.calls).toHaveLength(3);
    expect(accounts).toEqual([ACCOUNT, ACCOUNT]);
    expect(provider.secretsForRedaction()).toEqual(['USER', 'PASS']);
    expect(provider.sourceKey).toBe('xtream:http://provider.example:8080');
    expect(resolverFor(provider)).toHaveProperty('resolvePlayback');
  });
});

describe('platform fakes', () => {
  it('lifecycle: fires an event to its listeners only, and forgets removed ones', () => {
    const fake = createFakeLifecycle();
    const seen: string[] = [];
    const off = fake.lifecycle.on('hidden', () => seen.push('hidden'));
    fake.lifecycle.on('visible', () => seen.push('visible'));
    fake.fire('hidden');
    off();
    fake.fire('hidden');
    fake.fire('visible');
    expect(seen).toEqual(['hidden', 'visible']);
    expect(fake.listenerCount()).toBe(1);
    expect(fake.lifecycle.online.get()).toBe(true);
  });

  it('input: delivers events at clock time until one listener consumes them', () => {
    let now = 7;
    const fake = createFakeInput(() => now);
    const first: string[] = [];
    const second: string[] = [];
    const off = fake.input.subscribe((e) => {
      first.push(`${e.action}@${String(e.at)}/${e.phase}`);
      return e.action === 'back';
    });
    fake.input.subscribe((e) => {
      second.push(e.action);
    });
    expect(fake.press('up')).toBe(false);
    now = 9;
    expect(fake.press('back', 'repeat')).toBe(true);
    off();
    fake.press('ok');
    expect(first).toEqual(['up@7/down', 'back@9/repeat']);
    expect(second).toEqual(['up', 'ok']);
    expect(fake.listenerCount()).toBe(1);
    expect(fake.input.mode.get()).toBe('keys');
  });

  it('external: answers options without a URL and records what was opened', async () => {
    const fake = createFakeExternal(['vlc-ios']);
    expect(fake.port.options({ mode: 'vod', container: 'mkv' })).toEqual(['vlc-ios']);
    fake.result = 'unknown';
    const source = fakeSourceFor(
      { kind: 'movie', id: '201', container: 'mkv' },
      { liveFormat: 'm3u8' },
    );
    expect(await fake.port.open('vlc-ios', source, { title: 'Film' })).toBe('unknown');
    expect(fake.asked).toEqual([{ mode: 'vod', container: 'mkv' }]);
    expect(fake.opened).toEqual([{ kind: 'vlc-ios', title: 'Film', source }]);
    expect(createFakeExternal().port.options({ mode: 'live', container: 'm3u8' })).toEqual([]);
  });

  it('routes: answers per mode and records failures by container and engine', async () => {
    const fake = createFakeRoutes([HLSJS, externalRoute('copy-link')], [HTML5]);
    const device = profile();
    expect(fake.selector.routes(LIVE, device, null)).toEqual([HLSJS, externalRoute('copy-link')]);
    const vod = fakeSourceFor({ kind: 'movie', id: '201' }, { liveFormat: 'm3u8' });
    expect(fake.selector.routes(vod, device, null)).toEqual([HTML5]);
    fake.vod = [RELAY];
    expect(fake.selector.routes(vod, device, null)).toEqual([RELAY]);
    expect(fake.selector.badge(film())).toBeNull();
    await fake.selector.rememberFailure(vod, 'html5');
    expect(fake.failures).toEqual([{ container: 'mp4', engine: 'html5' }]);
    expect(createFakeRoutes([HTML5]).vod).toEqual([HTML5]);
  });

  it('logger: keeps entries and flattens them to text for leak checks', () => {
    const fake = createFakeLogger();
    fake.log.debug('a');
    fake.log.info('b', { kind: 'live', id: '101' });
    fake.log.warn('c', { n: 1, ok: true, none: null });
    fake.log.error('d');
    expect(fake.entries.map((e) => e.level)).toEqual(['debug', 'info', 'warn', 'error']);
    expect(fake.entries[0]).toEqual({ level: 'debug', message: 'a' });
    expect(fake.text()).toBe('a\nb live 101\nc 1 true null\nd');
  });
});

describe('fixtures and harness', () => {
  it('builds placeholder contexts', () => {
    const entries = channelList(2, ['sub']);
    expect(entries.map((e) => e.item.title)).toEqual(['Channel 1', 'Channel 2']);
    expect(entries[1]?.langHint).toEqual(['sub']);
    expect(liveContext(entries, 1).zapList).toEqual({ listId: 'live:1', entries, index: 1 });
    expect(() => liveContext(entries, 5)).toThrow(RangeError);
    expect(vodContext(episode(), 90).startAtSec).toBe(90);
    expect(vodContext(film())).not.toHaveProperty('startAtSec');
    expect(profile(true).startsMuted).toBe(true);
    expect(profile()).not.toHaveProperty('startsMuted');
  });

  it('assembles the deps with the desktop routes and its options', () => {
    const h = createPlaybackHarness({
      live: [HTML5],
      externalKinds: [],
      startsMuted: true,
      load: 'frame',
      timings: { settleMs: 250 },
    });
    expect(h.routes.live).toEqual([HTML5]);
    expect(h.deps.profile.startsMuted).toBe(true);
    expect(h.deps.timings).toEqual({ settleMs: 250 });
    expect(h.html5.engine.loadMode).toBe('frame');
    expect(h.external.kinds).toEqual([]);
    const plain = createPlaybackHarness();
    expect(plain.deps).not.toHaveProperty('timings');
    expect(plain.deps.strict).toBe(true);
    expect(plain.routes.live).toEqual([HLSJS, externalRoute('copy-link')]);
    expect(plain.hlsjs.engine.loadMode).toBe('hold');
    plain.input.press('ok');
    plain.lifecycle.fire('hidden');
    expect(plain.logger.entries).toEqual([]);
    expect(plain.accounts).toEqual([]);
    expect(plain.meter.openCount).toBe(0);
    expect(plain.time.time()).toBe(0);
    expect(plain.provider.calls).toEqual([]);
  });
});
