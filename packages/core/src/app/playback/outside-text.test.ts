// Subtitles from outside the stream in the controller (PLY-07a; DESIGN.md §10.2): added for the
// film or episode playing, listed last in the text tracks and on as the user's pick, shifted in
// 0.5 s steps, put back on the engine at each first frame of the same item (a far seek's reopen,
// recovery, the long-pause reload, Try again after the page was hidden), dropped when another item
// starts or the user leaves the player. On the harness's fakes; every spec ends with
// ./testing/spec.ts's checks (one stream, nothing after stop, no timer, no URL in a log or store).
import { afterEach, describe, expect, it } from 'vitest';
import type { PlaybackController, PlayContext, Track } from '../../ports/index.ts';
import { outsideSubtitlesOf } from './outside-text.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { createFakeLogger } from './testing/fake-platform.ts';
import { channelList, episode, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec, type SpecOptions } from './testing/spec.ts';
import { toWebVtt } from './subtitles.ts';
import { chooseTrack, createTrackPolicy } from './track-policy.ts';
import {
  LONG_PAUSE_MS,
  OUTSIDE_OFFSET_MAX_SEC,
  OUTSIDE_TEXT_ID,
  type OutsideSubtitles,
} from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

const FILM = vodContext(film());
const OTHER_FILM = vodContext(film('202'));

/** Written for the test: two cues, no real film's words. */
const FILE: OutsideSubtitles = {
  source: 'file',
  label: 'Film.fr.srt',
  vtt: (offset) =>
    toWebVtt(
      [
        { start: 1, end: 2, text: 'Une première ligne' },
        { start: 3, end: 4, text: 'Une seconde ligne' },
      ],
      offset,
    ),
};

const S_FR: Track = { id: 't-fr', kind: 'text', lang: 'fr', isDefault: true };
const S_AR: Track = { id: 't-ar', kind: 'text', lang: 'ar' };
const A_TR: Track = { id: 'a-tr', kind: 'audio', lang: 'tur', isDefault: true };

const html5 = (spec: Spec): FakePlayerEngine => spec.h.html5.engine;
const outsideCalls = (engine: FakePlayerEngine): string[] =>
  engine.calls.filter((c) => c.startsWith('outside') || c.startsWith('load') || c === 'release');

/** `ctx` played to its first frame, 30 s in. */
async function watching(ctx: PlayContext = FILM, options: SpecOptions = {}): Promise<Spec> {
  const spec = specs.open(options);
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : html5(spec);
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  spec.h.time.advance(1_000);
  engine.emit('timeupdate', 30);
  return spec;
}

describe('adding them (PLY-07a)', () => {
  it('for the film playing: on the engine at once, listed last, on as the user’s pick', async () => {
    const spec = await watching();
    html5(spec).emit('tracks', { audio: [], text: [S_AR] });
    expect(spec.pc.addSubtitles(FILE)).toBe(true);
    const engine = html5(spec);
    expect(engine.calls.slice(-1)).toEqual(['outside Film.fr.srt on']);
    expect(engine.outside?.vtt).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nUne première ligne\n\n' +
        '00:00:03.000 --> 00:00:04.000\nUne seconde ligne\n',
    );
    const track = { id: OUTSIDE_TEXT_ID, kind: 'text', label: 'Film.fr.srt' };
    expect(spec.pc.tracks.get()).toMatchObject({
      text: [S_AR, track],
      textId: OUTSIDE_TEXT_ID,
      textBy: 'user',
    });
    expect(spec.pc.outsideText.get()).toEqual({ track, source: 'file', offsetSec: 0 });
  });

  it('turn the engine’s own subtitles off, so only one shows', async () => {
    const spec = await watching(vodContext(episode()));
    const engine = html5(spec);
    engine.emit('tracks', { audio: [], text: [S_FR] });
    expect(spec.pc.tracks.get().textId).toBe('t-fr');
    spec.pc.addSubtitles(FILE);
    expect(engine.calls.slice(-2)).toEqual(['outside Film.fr.srt on', 'selectText null']);
    // A later report with the engine's default on is turned off again.
    engine.emit('tracks', { audio: [], text: [S_FR, S_AR] });
    expect(engine.calls.slice(-1)).toEqual(['selectText null']);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
  });

  it('while the film loads: listed at once, on the engine at its first frame', async () => {
    const spec = specs.open();
    const engine = html5(spec);
    const done = spec.pc.play(FILM);
    await flush();
    expect(spec.pc.addSubtitles(FILE)).toBe(true);
    expect(engine.calls.filter((c) => c.startsWith('outside'))).toEqual([]);
    engine.firstFrame();
    await done;
    expect(outsideCalls(engine)).toEqual([
      'load 201.mp4 muted=false at=-',
      'outside Film.fr.srt on',
    ]);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
  });

  it('not for live, not before anything plays, not on an engine without the extension', async () => {
    const idle = specs.open();
    expect(idle.pc.addSubtitles(FILE)).toBe(false);
    const live = await watching(liveContext(channelList(2), 0));
    expect(live.pc.addSubtitles(FILE)).toBe(false);
    expect(live.pc.outsideText.get()).toBeNull();
    const old = await watching();
    Object.defineProperty(html5(old), 'setOutsideText', { value: undefined });
    expect(old.pc.addSubtitles(FILE)).toBe(false);
    expect(old.pc.tracks.get().text).toEqual([]);
    expect(old.h.logger.entries).toContainEqual({
      level: 'info',
      message: 'playback: outside subtitles not offered',
      fields: { engine: 'html5' },
    });
  });

  it('the player reaches them through outsideSubtitlesOf; a stand-in without them gives null', () => {
    const spec = specs.open();
    expect(outsideSubtitlesOf(spec.pc)).toBe(spec.pc);
    // A stand-in with no extension, or with only part of it.
    const plain: PlaybackController = { ...spec.pc };
    Reflect.deleteProperty(plain, 'addSubtitles');
    expect(outsideSubtitlesOf(plain)).toBeNull();
    Reflect.deleteProperty(plain, 'shiftSubtitles');
    Reflect.deleteProperty(plain, 'outsideText');
    expect(outsideSubtitlesOf(plain)).toBeNull();
    expect(outsideSubtitlesOf({ ...spec.pc, outsideText: undefined } as never)).toBeNull();
  });
});

describe('the menu: off, on again, another track (US-44a with PLY-07a)', () => {
  it('Off turns them off; picking them turns them on and the engine’s own off', async () => {
    const spec = await watching();
    const engine = html5(spec);
    engine.emit('tracks', { audio: [], text: [S_FR] });
    spec.pc.addSubtitles(FILE);
    chooseTrack(spec.pc, null);
    expect(engine.calls.slice(-2)).toEqual(['outside Film.fr.srt off', 'selectText null']);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: null, textBy: 'user' });
    const outside = spec.pc.tracks.get().text[1] ?? null;
    chooseTrack(spec.pc, outside);
    expect(engine.calls.slice(-2)).toEqual(['selectText null', 'outside Film.fr.srt on']);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
    chooseTrack(spec.pc, S_FR);
    expect(engine.calls.slice(-2)).toEqual(['outside Film.fr.srt off', 'selectText t-fr']);
    expect(spec.pc.tracks.get()).toMatchObject({ textId: 't-fr', textBy: 'user' });
    // Still listed: the user can turn them on again.
    expect(spec.pc.tracks.get().text.map((t) => t.id)).toEqual(['t-fr', OUTSIDE_TEXT_ID]);
    // Picking them twice, or with none, changes nothing more.
    chooseTrack(spec.pc, outside);
    const calls = engine.calls.length;
    spec.pc.selectText(OUTSIDE_TEXT_ID);
    expect(engine.calls.slice(calls)).toEqual(['selectText null']);
  });

  it('a new file replaces the old one, on, its offset back at 0', async () => {
    const spec = await watching();
    spec.pc.addSubtitles(FILE);
    spec.pc.shiftSubtitles(1);
    chooseTrack(spec.pc, null);
    spec.pc.addSubtitles({ ...FILE, label: 'Film.ar.srt' });
    expect(html5(spec).calls.slice(-1)).toEqual(['outside Film.ar.srt on']);
    expect(spec.pc.outsideText.get()).toMatchObject({ offsetSec: 0 });
    expect(spec.pc.tracks.get().text.map((t) => t.label)).toEqual(['Film.ar.srt']);
  });

  it('the track policy never turns them off, nor the engine’s own on, while they show', async () => {
    const policy = createTrackPolicy({ log: createFakeLogger().log, clock: { now: () => 0 } });
    const spec = await watching(FILM, { deps: { tracks: policy } });
    const engine = html5(spec);
    spec.pc.addSubtitles(FILE);
    // Turkish sound and Arabic subtitles: the policy alone would turn t-ar on (US-44 AC5).
    engine.emit('tracks', { audio: [A_TR], text: [S_AR] });
    await flush();
    expect(engine.calls).not.toContain('selectText t-ar');
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
  });
});

describe('the timing offset: −/+0.5 s steps (PLY-07a)', () => {
  it('moves the cues, shown in the store, the engine given the shifted file', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.addSubtitles(FILE);
    spec.pc.shiftSubtitles(0.5);
    expect(spec.pc.outsideText.get()).toMatchObject({ offsetSec: 0.5 });
    expect(engine.outside?.vtt).toContain('00:00:01.500 --> 00:00:02.500');
    spec.pc.shiftSubtitles(-0.5);
    spec.pc.shiftSubtitles(-0.5);
    spec.pc.shiftSubtitles(-0.5);
    expect(spec.pc.outsideText.get()).toMatchObject({ offsetSec: -1 });
    expect(engine.outside?.vtt).toContain('00:00:00.000 --> 00:00:01.000\nUne première ligne');
    expect(engine.outside?.showing).toBe(true);
  });

  it('adds up exactly, never shows −0, and stays within the bounds', async () => {
    const spec = await watching();
    spec.pc.addSubtitles(FILE);
    spec.pc.shiftSubtitles(0.1);
    spec.pc.shiftSubtitles(0.2);
    expect(spec.pc.outsideText.get()?.offsetSec).toBe(0.3);
    spec.pc.shiftSubtitles(-0.3);
    expect(Object.is(spec.pc.outsideText.get()?.offsetSec, 0)).toBe(true);
    spec.pc.shiftSubtitles(10_000);
    expect(spec.pc.outsideText.get()?.offsetSec).toBe(OUTSIDE_OFFSET_MAX_SEC);
    const calls = html5(spec).calls.length;
    spec.pc.shiftSubtitles(0.5);
    expect(html5(spec).calls.length).toBe(calls);
    spec.pc.shiftSubtitles(-20_000);
    expect(spec.pc.outsideText.get()?.offsetSec).toBe(-OUTSIDE_OFFSET_MAX_SEC);
  });

  it('a shift while they are off keeps them off; with none, nothing happens', async () => {
    const spec = await watching();
    spec.pc.shiftSubtitles(0.5);
    expect(spec.pc.outsideText.get()).toBeNull();
    spec.pc.addSubtitles(FILE);
    chooseTrack(spec.pc, null);
    spec.pc.shiftSubtitles(0.5);
    expect(html5(spec).calls.slice(-1)).toEqual(['outside Film.fr.srt off']);
    expect(html5(spec).outside?.vtt).toContain('00:00:01.500');
  });
});

describe('kept across every reload of the same item, with their offset (PLY-07a)', () => {
  it('a far seek’s reopen (BUG-SEEK-1): back on the new load at its first frame', async () => {
    const spec = await watching();
    const engine = html5(spec);
    engine.held = [[0, 120]];
    spec.pc.addSubtitles(FILE);
    spec.pc.shiftSubtitles(0.5);
    spec.pc.seekTo(2_700);
    await flush();
    expect(engine.outside).toBeNull();
    // Listed and on while it loads again.
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
    engine.firstFrame();
    await flush();
    expect(outsideCalls(engine)).toEqual([
      'load 201.mp4 muted=false at=-',
      'outside Film.fr.srt on',
      'outside Film.fr.srt on',
      'release',
      'load 201.mp4 muted=false at=2700',
      'outside Film.fr.srt on',
    ]);
    expect(engine.outside?.vtt).toContain('00:00:01.500 --> 00:00:02.500');
    expect(spec.pc.outsideText.get()).toMatchObject({ offsetSec: 0.5 });
  });

  it('recovery after an error, and the long-pause reload', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.addSubtitles(FILE);
    chooseTrack(spec.pc, null);
    engine.emit('error', { kind: 'network', mediaErrorCode: 2 });
    await spec.h.time.run(1_000);
    engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    // Off stays off: the track goes back on the stream, hidden.
    expect(engine.calls.slice(-1)).toEqual(['outside Film.fr.srt off']);
    expect(spec.pc.tracks.get().text.map((t) => t.id)).toEqual([OUTSIDE_TEXT_ID]);
    spec.pc.togglePause();
    await spec.h.time.run(LONG_PAUSE_MS + 1);
    spec.pc.togglePause();
    await flush();
    engine.firstFrame();
    await flush();
    expect(outsideCalls(engine).slice(-3)).toEqual([
      'release',
      'load 201.mp4 muted=false at=30',
      'outside Film.fr.srt off',
    ]);
  });

  it('a stop by the page hidden (the phone’s file picker), then Try again of the same film', async () => {
    const spec = await watching();
    const engine = html5(spec);
    await spec.pc.stop('hidden');
    // The file arrives after the stop: kept for the film, shown when it plays again.
    expect(spec.pc.addSubtitles(FILE)).toBe(true);
    expect(spec.pc.outsideText.get()).not.toBeNull();
    const done = spec.pc.play(FILM);
    await flush();
    expect(spec.pc.tracks.get()).toMatchObject({ textId: OUTSIDE_TEXT_ID, textBy: 'user' });
    engine.firstFrame();
    await done;
    expect(engine.calls.slice(-1)).toEqual(['outside Film.fr.srt on']);
  });
});

describe('dropped when another item starts or the user leaves (PLY-07a)', () => {
  it('another film: off the old stream, gone from the store and the list', async () => {
    const spec = await watching();
    const engine = html5(spec);
    spec.pc.addSubtitles(FILE);
    const done = spec.pc.play(OTHER_FILM);
    expect(engine.calls.slice(-1)).toEqual(['outside none']);
    expect(spec.pc.outsideText.get()).toBeNull();
    await flush();
    engine.firstFrame();
    await done;
    expect(engine.outside).toBeNull();
    expect(engine.calls.filter((c) => c.startsWith('outside'))).toEqual([
      'outside Film.fr.srt on',
      'outside none',
    ]);
    expect(spec.pc.tracks.get().text).toEqual([]);
  });

  it('Back, or an account switch: gone, even for the same film after', async () => {
    const spec = await watching();
    spec.pc.addSubtitles(FILE);
    await spec.pc.stop('back');
    expect(spec.pc.outsideText.get()).toBeNull();
    const again = spec.pc.play(FILM);
    await flush();
    html5(spec).firstFrame();
    await again;
    expect(spec.pc.tracks.get().text).toEqual([]);
    spec.pc.addSubtitles(FILE);
    await spec.pc.stop('account-switch');
    expect(spec.pc.outsideText.get()).toBeNull();
  });

  it('an engine that throws is logged, never fatal; the log names no file and no words', async () => {
    const spec = await watching();
    Object.defineProperty(html5(spec), 'setOutsideText', {
      value: () => {
        throw new Error('track refused');
      },
    });
    expect(spec.pc.addSubtitles(FILE)).toBe(true);
    await spec.pc.stop('back');
    const warnings = spec.h.logger.entries.filter((e) => e.level === 'warn');
    expect(warnings).toEqual([
      { level: 'warn', message: 'playback: outside subtitles not shown', fields: undefined },
      { level: 'warn', message: 'playback: outside subtitles not shown', fields: undefined },
    ]);
    expect(spec.h.logger.text()).not.toContain('Film.fr.srt');
    expect(spec.h.logger.text()).not.toContain('ligne');
  });
});
