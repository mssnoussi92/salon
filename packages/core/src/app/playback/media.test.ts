// Muted start, pause, seek, tracks and position (DESIGN.md §10; PRD US-20b, US-44 AC1–AC3, AC7;
// ADR-0019 §6, ADR-0005 §7; G0-16). Shared end-of-spec checks: ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackLang } from '../../domain/index.ts';
import {
  EngineFailure,
  type EngineTracks,
  type PlayContext,
  type PlaybackTrack,
  type Track,
} from '../../ports/index.ts';
import { flush } from './testing/fake-clock.ts';
import { channelList, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import type { TrackChoice, TrackPolicy } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const entries = channelList(3, ['ar']);
const ch = (index: number): PlayContext => liveContext(entries, index);
const FILM = vodContext(film());

async function watching(ctx: PlayContext = FILM, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open(options);
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  return spec;
}

describe('muted start and unmute (DESIGN.md §10; US-20b, G0-16)', () => {
  it('loads muted on a profile with startsMuted, and playing.muted is true', async () => {
    const spec = await watching(ch(0), { startsMuted: true });
    expect(spec.h.hlsjs.engine.calls[0]).toBe('load 101.m3u8 muted=true at=-');
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: true });
  });

  it('loads with sound when startsMuted is absent (OD-08 default)', async () => {
    const spec = await watching(ch(0));
    expect(spec.h.hlsjs.engine.calls[0]).toBe('load 101.m3u8 muted=false at=-');
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: false });
  });

  it('on blocked, starts the attached source muted with the same grant: no new request', async () => {
    const spec = specs.open();
    const grants: string[] = [];
    spec.lease.holder.subscribe((h) =>
      grants.push(h === null ? 'free' : `${h.via} ${String(h.engine)}`),
    );
    const seen: string[] = [];
    spec.pc.state.subscribe((st) => seen.push(st.s));
    const done = spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'blocked' });
    await done;
    expect(spec.h.html5.engine.calls).toEqual([
      'load 201.mp4 muted=false at=-',
      'setMuted true',
      'play',
    ]);
    expect(grants).toEqual(['direct html5']);
    expect(seen).toEqual(['starting', 'playing']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: true, paused: false });
    expect(spec.h.meter.requestsSince(0)).toHaveLength(1);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: muted start',
      fields: { kind: 'movie', id: '201', engine: 'html5' },
    });
  });

  it('if the muted start is refused too, reloads muted under the lease, once: never two streams', async () => {
    const spec = specs.open();
    const grants: string[] = [];
    spec.lease.holder.subscribe((h) =>
      grants.push(h === null ? 'free' : `${h.via} ${String(h.engine)}`),
    );
    spec.h.html5.engine.playBlocked = true;
    void spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(spec.h.html5.engine.calls).toEqual([
      'load 201.mp4 muted=false at=-',
      'setMuted true',
      'play',
      'release',
      'load 201.mp4 muted=true at=-',
    ]);
    expect(grants).toEqual(['direct html5', 'free', 'direct html5']);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: muted start failed',
      fields: { kind: 'movie', id: '201', engine: 'html5', error: 'blocked' },
    });
    spec.h.html5.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: true });
    expect(spec.h.meter.maxOpen).toBe(1);
  });

  it('a muted start that fails with a foreign error reloads muted too', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    engine.setMuted = () => {
      throw new Error('not an engine failure');
    };
    void spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(engine.calls.slice(-2)).toEqual(['release', 'load 201.mp4 muted=true at=-']);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: muted start failed',
      fields: { kind: 'movie', id: '201', engine: 'html5', error: 'unknown' },
    });
  });

  it('a muted start that finds no source (aborted) reloads muted: the engine let it go', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    engine.play = () => Promise.reject(new EngineFailure({ kind: 'aborted' }));
    void spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(engine.calls.slice(-2)).toEqual(['release', 'load 201.mp4 muted=true at=-']);
  });

  it('a muted start that fails because the stream failed takes the failure path: no new request', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    engine.play = () => {
      engine.calls.push('play');
      return Promise.reject(new EngineFailure({ kind: 'network', mediaErrorCode: 4 }));
    };
    void spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(engine.calls).toEqual([
      'load 201.mp4 muted=false at=-',
      'setMuted true',
      'play',
      'release',
    ]);
    expect(spec.h.meter.requestsSince(0)).toHaveLength(1);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: muted start failed',
      fields: { kind: 'movie', id: '201', engine: 'html5', error: 'network' },
    });
  });

  it('a muted start that fails on the format is a format failure: remembered, no reload', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    engine.play = () => Promise.reject(new EngineFailure({ kind: 'format', mediaErrorCode: 4 }));
    void spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'FORMAT_UNSUPPORTED' },
    });
    expect(spec.h.routes.failures).toEqual([{ container: 'mp4', engine: 'html5' }]);
    expect(engine.calls.filter((c) => c.startsWith('load'))).toHaveLength(1);
  });

  it('a blocked after the muted retry goes to the failure path', async () => {
    const spec = specs.open();
    spec.h.html5.engine.playBlocked = true;
    void spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'blocked' });
    await flush();
    spec.h.html5.engine.failLoad({ kind: 'blocked' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(spec.h.html5.engine.calls.filter((c) => c.startsWith('load'))).toHaveLength(2);
    expect(spec.h.html5.engine.calls.filter((c) => c === 'play')).toHaveLength(1);
  });

  it('the start timeout covers the muted start: it fails and releases', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    engine.play = () => {
      engine.calls.push('play, never settles');
      return new Promise<void>(() => undefined);
    };
    void spec.pc.play(FILM);
    await flush();
    await spec.h.time.run(10_000);
    engine.failLoad({ kind: 'blocked' });
    await flush();
    // The muted start has a whole start timeout of its own (DESIGN.md §6.4).
    await spec.h.time.run(14_999);
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting' });
    await spec.h.time.run(1);
    expect(spec.pc.state.get()).toMatchObject({ s: 'failed', error: { code: 'STREAM_FAILED' } });
    expect(engine.calls).toEqual([
      'load 201.mp4 muted=false at=-',
      'setMuted true',
      'play, never settles',
      'release',
    ]);
  });

  it('a newer play() during the muted start supersedes it: no state from the old one', async () => {
    const spec = specs.open();
    const engine = spec.h.html5.engine;
    let refuse: (error: unknown) => void = () => undefined;
    engine.play = () =>
      new Promise<void>((_resolve, reject) => {
        refuse = reject;
      });
    void spec.pc.play(FILM);
    await flush();
    engine.failLoad({ kind: 'blocked' });
    await flush();
    void spec.pc.play(vodContext(film('202')));
    await flush();
    refuse(new Error('interrupted by the release'));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', ctx: { item: { id: '202' } } });
    expect(engine.calls.slice(-2)).toEqual(['release', 'load 202.mp4 muted=false at=-']);
    expect(spec.h.logger.entries.map((e) => e.message)).not.toContain(
      'playback: muted start failed',
    );
  });

  it('unmute() calls engine.setMuted(false) synchronously, then writes muted: false', async () => {
    const spec = await watching(ch(0), { startsMuted: true });
    const seen: boolean[] = [];
    spec.pc.state.subscribe((st) => {
      if (st.s === 'playing') seen.push(spec.h.hlsjs.engine.muted, st.muted);
    });
    spec.pc.unmute();
    expect(spec.h.hlsjs.engine.calls.slice(-1)).toEqual(['setMuted false']);
    expect(seen).toEqual([false, false]);
  });

  it('unmute() when not muted, or outside playing, does nothing', async () => {
    const spec = await watching(ch(0));
    spec.pc.unmute();
    expect(spec.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=false at=-']);
    const starting = specs.open({ startsMuted: true });
    void starting.pc.play(ch(0));
    await flush();
    starting.pc.unmute();
    expect(starting.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=true at=-']);
  });

  it('every new load on a startsMuted profile starts muted again, after an unmute too', async () => {
    const spec = await watching(ch(0), { startsMuted: true, load: 'frame' });
    spec.pc.unmute();
    spec.pc.zap(1);
    await spec.h.time.run(400);
    expect(spec.h.hlsjs.engine.calls.filter((c) => c.startsWith('load'))).toEqual([
      'load 101.m3u8 muted=true at=-',
      'load 102.m3u8 muted=true at=-',
    ]);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', muted: true });
  });
});

describe('pause and seek (DESIGN.md §10)', () => {
  it('togglePause() pauses and resumes a film; paused follows the engine’s events, not the call', async () => {
    const spec = await watching();
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    expect(engine.calls.slice(-1)).toEqual(['pause']);
    expect(spec.pc.state.get()).toMatchObject({ paused: true });
    spec.pc.togglePause();
    await flush();
    expect(engine.calls.slice(-1)).toEqual(['play']);
    expect(spec.pc.state.get()).toMatchObject({ paused: false });
    // An engine that hasn't paused yet: the state waits for its event.
    engine.pause = () => {
      engine.calls.push('pause, no event yet');
    };
    spec.pc.togglePause();
    expect(spec.pc.state.get()).toMatchObject({ paused: false });
    engine.emit('pause', undefined);
    expect(spec.pc.state.get()).toMatchObject({ paused: true });
  });

  it('togglePause() on live resumes a platform pause and otherwise does nothing (LIVE-20 Later)', async () => {
    const spec = await watching(ch(0));
    const engine = spec.h.hlsjs.engine;
    spec.pc.togglePause();
    expect(engine.calls).toEqual(['load 101.m3u8 muted=false at=-']);
    engine.emit('pause', undefined);
    spec.pc.togglePause();
    await flush();
    expect(engine.calls.slice(-1)).toEqual(['play']);
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: false });
  });

  it('a refused play() on resume leaves paused true and is logged', async () => {
    const spec = await watching();
    const engine = spec.h.html5.engine;
    spec.pc.togglePause();
    engine.playBlocked = true;
    spec.pc.togglePause();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ paused: true });
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: resume refused',
      fields: { kind: 'movie', id: '201', error: 'blocked' },
    });
    engine.play = () => Promise.reject(new Error('not an engine failure'));
    spec.pc.togglePause();
    await flush();
    expect(spec.h.logger.entries.slice(-1)[0]?.fields).toMatchObject({ error: 'unknown' });
  });

  it('seekTo() and seekBy() clamp to 0..duration on VOD and sample the position at once', async () => {
    const spec = await watching(vodContext(film(), 100));
    const engine = spec.h.html5.engine;
    spec.pc.seekTo(6_000);
    expect(spec.pc.position.get()).toEqual({ current: 5_400, duration: 5_400 });
    spec.pc.seekBy(-60);
    expect(spec.pc.position.get()).toEqual({ current: 5_340, duration: 5_400 });
    spec.pc.seekTo(-5);
    spec.pc.seekBy(30);
    expect(engine.calls.filter((c) => c.startsWith('seek'))).toEqual([
      'seek 5400',
      'seek 5340',
      'seek 0',
      'seek 30',
    ]);
    expect(spec.pc.position.get()).toEqual({ current: 30, duration: 5_400 });
    engine.duration = () => undefined;
    spec.pc.seekTo(9_000);
    expect(engine.calls.slice(-1)).toEqual(['seek 9000']);
  });

  it('seeking on live, or outside playing, does nothing', async () => {
    const spec = await watching(ch(0));
    spec.pc.seekTo(10);
    spec.pc.seekBy(10);
    expect(spec.h.hlsjs.engine.calls).toEqual(['load 101.m3u8 muted=false at=-']);
    await spec.pc.stop('back');
    spec.pc.seekTo(10);
    void spec.pc.play(FILM);
    await flush();
    spec.pc.seekBy(10);
    expect(spec.h.html5.engine.calls).toEqual(['load 201.mp4 muted=false at=-']);
  });
});

const AUDIO: readonly Track[] = [
  { id: 'a1', kind: 'audio', lang: 'eng' },
  { id: 'a2', kind: 'audio', lang: 'fre', isDefault: true },
];
const TEXT: readonly Track[] = [
  { id: 't1', kind: 'text', lang: 'ara' },
  { id: 't2', kind: 'text', label: 'Français' },
];
const TRACKS: EngineTracks = { audio: AUDIO, text: TEXT };
const LANGS: Readonly<Record<string, TrackLang>> = {
  eng: 'en',
  fre: 'fr',
  ara: 'ar',
  Français: 'fr',
};

/** A policy that answers with `choose`, and records what it was asked and told. */
function policy(choose: TrackPolicy['choose'] = () => ({})) {
  const asked: { audio: string[]; audioId: string | null; langHint?: readonly string[] }[] = [];
  const remembered: [string, string | null, number][] = [];
  const p: TrackPolicy = {
    langOf: (t) => LANGS[t.lang ?? t.label ?? ''],
    choose: (lists, ctx) => {
      asked.push({
        audio: lists.audio.map((t) => t.id),
        audioId: lists.audioId,
        ...(ctx.langHint ? { langHint: ctx.langHint } : {}),
      });
      return choose(lists, ctx);
    },
    remember: (_ctx, kind, track, index) => {
      remembered.push([kind, track === null ? null : track.id, index]);
    },
  };
  return { p, asked, remembered };
}

async function withTracks(options: SpecOptions = {}, ctx: PlayContext = FILM): Promise<Spec> {
  const spec = specs.open(options);
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  engine.emit('tracks', TRACKS);
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  await flush();
  return spec;
}

describe('tracks (DESIGN.md §10; US-44, ADR-0019 §6)', () => {
  it('empty lists, null ids and "engine" while nothing plays, and again after stop()', async () => {
    const spec = await withTracks();
    expect(spec.pc.tracks.get().audio).toHaveLength(2);
    await spec.pc.stop('back');
    expect(spec.pc.tracks.get()).toEqual({
      audio: [],
      text: [],
      audioId: null,
      textId: null,
      audioBy: 'engine',
      textBy: 'engine',
    });
  });

  it('after the first frame, lists the engine’s tracks with its default selected, as "engine"', async () => {
    const spec = await withTracks();
    expect(spec.pc.tracks.get()).toEqual({
      audio: AUDIO,
      text: TEXT,
      audioId: 'a2',
      textId: null,
      audioBy: 'engine',
      textBy: 'engine',
    });
    const noDefault = specs.open();
    noDefault.h.html5.engine.emit('tracks', {
      audio: [{ id: 'x', kind: 'audio' }],
      text: [{ id: 'y', kind: 'text', isDefault: true }],
    });
    void noDefault.pc.play(FILM);
    await flush();
    noDefault.h.html5.engine.firstFrame();
    await flush();
    expect(noDefault.pc.tracks.get()).toMatchObject({ audioId: 'x', textId: 'y' });
  });

  it('trackLang comes from TrackPolicy.langOf, and is absent without a policy', async () => {
    const { p } = policy();
    const spec = await withTracks({ deps: { tracks: p } });
    const langs = (list: readonly PlaybackTrack[]) => list.map((t) => t.trackLang);
    expect(langs(spec.pc.tracks.get().audio)).toEqual(['en', 'fr']);
    expect(langs(spec.pc.tracks.get().text)).toEqual(['ar', 'fr']);
    const plain = await withTracks();
    expect(plain.pc.tracks.get().audio.every((t) => !('trackLang' in t))).toBe(true);
  });

  it('applies the policy’s choice through selectAudio/selectText, never a reload, as "auto"', async () => {
    const { p, asked } = policy(() => ({ audioId: 'a1', textId: 't1' }));
    const spec = await withTracks({ deps: { tracks: p } }, { ...ch(0), langHint: ['ar'] });
    const engine = spec.h.hlsjs.engine;
    expect(engine.calls).toEqual([
      'load 101.m3u8 muted=false at=-',
      'selectAudio a1',
      'selectText t1',
    ]);
    expect(spec.pc.tracks.get()).toMatchObject({
      audioId: 'a1',
      audioBy: 'auto',
      textId: 't1',
      textBy: 'auto',
    });
    expect(asked).toEqual([{ audio: ['a1', 'a2'], audioId: 'a2', langHint: ['ar'] }]);
    // An async answer is applied too; a choice of an unknown track changes nothing.
    const later = policy(() => Promise.resolve<TrackChoice>({ audioId: 'zz', textId: null }));
    const film2 = await withTracks({ deps: { tracks: later.p } });
    expect(film2.pc.tracks.get()).toMatchObject({
      audioId: 'a2',
      audioBy: 'engine',
      textId: null,
      textBy: 'auto',
    });
    expect(film2.h.html5.engine.calls.slice(-1)).toEqual(['selectText null']);
  });

  it('applies the policy again when the tracks change, keeping a choice whose track remains', async () => {
    let audioId = 'a1';
    const { p } = policy(() => ({ audioId }));
    const spec = await withTracks({ deps: { tracks: p } });
    const engine = spec.h.html5.engine;
    engine.emit('tracks', { audio: [...AUDIO, { id: 'a3', kind: 'audio' }], text: TEXT });
    await flush();
    expect(engine.calls.filter((c) => c.startsWith('selectAudio'))).toEqual(['selectAudio a1']);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a1', audioBy: 'auto' });
    audioId = 'a3';
    engine.emit('tracks', { audio: [...AUDIO, { id: 'a3', kind: 'audio' }], text: TEXT });
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a3', audioBy: 'auto' });
    // A choice whose track went away falls back to the engine's default.
    audioId = 'gone';
    engine.emit('tracks', { audio: AUDIO, text: TEXT });
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a2', audioBy: 'engine' });
  });

  it('credits a choice the policy marks as the user’s (the item’s remembered one) to "user"', async () => {
    const { p, asked } = policy(() => ({
      audioId: 'a1',
      audioBy: 'user',
      textId: null,
      textBy: 'user',
    }));
    const spec = await withTracks({ deps: { tracks: p } });
    const engine = spec.h.html5.engine;
    expect(spec.pc.tracks.get()).toMatchObject({
      audioId: 'a1',
      audioBy: 'user',
      textId: null,
      textBy: 'user',
    });
    // Asked again when the tracks change (no pick during this playback); nothing to switch.
    engine.emit('tracks', TRACKS);
    await flush();
    expect(asked).toHaveLength(2);
    expect(asked[1]?.audioId).toBe('a1');
    expect(engine.calls.filter((c) => c.startsWith('select'))).toEqual([
      'selectAudio a1',
      'selectText null',
    ]);
  });

  it('selectAudio/selectText mark "user", call policy.remember and end the policy for this playback (US-44 AC7)', async () => {
    const { p, asked, remembered } = policy(() => ({ audioId: 'a1' }));
    const spec = await withTracks({ deps: { tracks: p } });
    const before = asked.length;
    spec.pc.selectAudio('a2');
    spec.pc.selectText('t2');
    expect(spec.pc.tracks.get()).toMatchObject({
      audioId: 'a2',
      audioBy: 'user',
      textId: 't2',
      textBy: 'user',
    });
    expect(remembered).toEqual([
      ['audio', 'a2', 1],
      ['text', 't2', 1],
    ]);
    spec.h.html5.engine.emit('tracks', TRACKS);
    await flush();
    expect(asked).toHaveLength(before);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a2', audioBy: 'user', textId: 't2' });
  });

  it('an engine that reports its tracks from inside the switch keeps that report (hls.js; US-44b)', async () => {
    const { p, asked } = policy(() => ({ audioId: 'a2' }));
    const spec = await withTracks({ deps: { tracks: p } });
    const engine = spec.h.html5.engine;
    const before = asked.length;
    // As hls.js does when it can switch at once: the new selection is reported during the call.
    const mark = (list: readonly Track[], id: string | null) =>
      list.map((t) => ({ ...t, isDefault: t.id === id }));
    const selectAudio = engine.selectAudio.bind(engine);
    engine.selectAudio = (id) => {
      selectAudio(id);
      engine.emit('tracks', { audio: mark(AUDIO, id), text: TEXT });
    };
    const selectText = engine.selectText.bind(engine);
    engine.selectText = (id) => {
      selectText(id);
      engine.emit('tracks', { audio: mark(AUDIO, 'a1'), text: mark(TEXT, id) });
    };
    spec.pc.selectAudio('a1');
    const defaults = (list: readonly PlaybackTrack[]) => list.map((t) => t.isDefault === true);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a1', audioBy: 'user' });
    expect(defaults(spec.pc.tracks.get().audio)).toEqual([true, false]);
    spec.pc.selectText('t2');
    expect(spec.pc.tracks.get()).toMatchObject({ textId: 't2', textBy: 'user' });
    expect(defaults(spec.pc.tracks.get().text)).toEqual([false, true]);
    await flush();
    // The pick ended the policy: the report made inside the switch asked it nothing.
    expect(asked).toHaveLength(before);
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a1', textId: 't2' });

    // The policy's own switch keeps such a report too.
    const auto = policy(() => ({ audioId: 'a1', textId: 't1' }));
    const reporting = specs.open({ deps: { tracks: auto.p } });
    const html5 = reporting.h.html5.engine;
    const quiet = html5.selectAudio.bind(html5);
    html5.selectAudio = (id) => {
      quiet(id);
      html5.emit('tracks', { audio: mark(AUDIO, id), text: TEXT });
    };
    html5.emit('tracks', TRACKS);
    const done = reporting.pc.play(FILM);
    await flush();
    html5.firstFrame();
    await done;
    await flush();
    expect(reporting.pc.tracks.get()).toMatchObject({
      audioId: 'a1',
      audioBy: 'auto',
      textId: 't1',
      textBy: 'auto',
    });
    expect(defaults(reporting.pc.tracks.get().audio)).toEqual([true, false]);
  });

  it('selectText(null) turns subtitles off', async () => {
    const { p, remembered } = policy(() => ({ textId: 't1' }));
    const spec = await withTracks({ deps: { tracks: p } });
    spec.pc.selectText(null);
    expect(spec.h.html5.engine.calls.slice(-1)).toEqual(['selectText null']);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: null, textBy: 'user' });
    expect(remembered).toEqual([['text', null, -1]]);
    spec.h.html5.engine.emit('tracks', TRACKS);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: null, textBy: 'user' });
  });

  it('ignores an unknown track id', async () => {
    const { p, remembered } = policy();
    const spec = await withTracks({ deps: { tracks: p } });
    const before = spec.pc.tracks.get();
    spec.pc.selectAudio('nope');
    spec.pc.selectText('nope');
    expect(spec.pc.tracks.get()).toBe(before);
    expect(remembered).toEqual([]);
    await spec.pc.stop('back');
    spec.pc.selectAudio('a1');
    expect(spec.h.html5.engine.calls.filter((c) => c.startsWith('select'))).toEqual([]);
  });

  it('drops a policy answer that arrives after a user pick or for a superseded attempt', async () => {
    const answers: ((c: TrackChoice) => void)[] = [];
    const { p } = policy(
      () =>
        new Promise<TrackChoice>((resolve) => {
          answers.push(resolve);
        }),
    );
    const spec = await withTracks({ deps: { tracks: p } });
    spec.pc.selectAudio('a1');
    answers.forEach((answer) => answer({ audioId: 'a2', textId: 't1' }));
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ audioId: 'a1', audioBy: 'user', textId: null });

    const superseded = await withTracks({ deps: { tracks: p } });
    const pending = answers.length;
    await superseded.pc.stop('back');
    answers.slice(pending - 1).forEach((answer) => answer({ audioId: 'a1' }));
    await flush();
    expect(superseded.h.html5.engine.calls.filter((c) => c.startsWith('select'))).toEqual([]);

    const failing = await withTracks({
      deps: {
        tracks: {
          langOf: () => undefined,
          choose: () => {
            throw new Error('policy bug');
          },
          remember: () => {
            throw new Error('policy bug');
          },
        },
      },
    });
    failing.pc.selectAudio('a1');
    const rejecting = await withTracks({
      deps: { tracks: { langOf: () => undefined, choose: () => Promise.reject(new Error('bug')) } },
    });
    expect(rejecting.pc.tracks.get().audioBy).toBe('engine');
    expect(
      failing.h.logger.entries.filter((e) => e.message === 'playback: track policy failed'),
    ).toHaveLength(2);
  });
});

describe('position (DESIGN.md §10)', () => {
  it('changes at most 4 times a second from timeupdate', async () => {
    const spec = await watching();
    const seen: number[] = [];
    spec.pc.position.subscribe((p) => seen.push(p.current));
    const engine = spec.h.html5.engine;
    for (let i = 1; i <= 20; i += 1) {
      spec.h.time.advance(50);
      engine.emit('timeupdate', i);
    }
    expect(seen).toEqual([5, 10, 15, 20]);
  });

  it('is sampled at once after the first frame, a seek and a pause', async () => {
    const spec = await watching(vodContext(film(), 600));
    expect(spec.pc.position.get()).toEqual({ current: 600, duration: 5_400 });
    spec.h.html5.engine.emit('timeupdate', 601);
    spec.pc.seekTo(30);
    expect(spec.pc.position.get().current).toBe(30);
    spec.h.html5.engine.seek(31);
    spec.pc.togglePause();
    expect(spec.pc.position.get().current).toBe(31);
  });

  it('has a duration for VOD and none for live; back to { current: 0 } after stop()', async () => {
    const live = await watching(ch(0));
    live.h.hlsjs.engine.duration = () => Number.POSITIVE_INFINITY;
    live.h.time.advance(1_000);
    live.h.hlsjs.engine.emit('timeupdate', 12);
    expect(live.pc.position.get()).toEqual({ current: 12 });
    const vod = await watching();
    expect(vod.pc.position.get()).toEqual({ current: 0, duration: 5_400 });
    vod.h.html5.engine.duration = () => Number.NaN;
    vod.h.html5.engine.position = () => Number.NaN;
    vod.h.time.advance(1_000);
    vod.h.html5.engine.emit('timeupdate', 13);
    expect(vod.pc.position.get()).toEqual({ current: 0 });
    await vod.pc.stop('back');
    await live.pc.stop('back');
    expect(live.pc.position.get()).toEqual({ current: 0 });
  });

  it('an equal value notifies no listener', async () => {
    const spec = await watching();
    let calls = 0;
    spec.pc.position.subscribe(() => (calls += 1));
    spec.h.time.advance(1_000);
    spec.h.html5.engine.emit('timeupdate', 0);
    spec.h.time.advance(1_000);
    spec.h.html5.engine.emit('timeupdate', 7);
    spec.h.time.advance(1_000);
    spec.h.html5.engine.emit('timeupdate', 7);
    expect(calls).toBe(1);
  });
});
