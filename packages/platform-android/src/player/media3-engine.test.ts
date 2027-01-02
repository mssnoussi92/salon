// The `media3` engine against the fake app (AND-04): what the web's engines are held to
// (platform-web/src/engines/*.test.ts), as far as an engine with no `<video>` has it.
import { EngineFailure, type EngineEvents, type PlaybackSource } from '@salon/core/ports';
import {
  createFakeSalonNative,
  type FakeSalonNativeOptions,
} from '@salon/test-fixtures/salon-native';
import { describe, expect, it } from 'vitest';
import { SECRETS, flush, greeted } from '../page.test-support.ts';
import { RELEASE_WAIT_MS, createMedia3EngineFactory } from './index.ts';

const FILM: PlaybackSource = {
  url: 'http://provider.example:8080/movie/USER/PASS/93001.mkv',
  mode: 'vod',
  container: 'mkv',
};
const CHANNEL: PlaybackSource = {
  url: 'http://provider.example:8080/live/USER/PASS/101.m3u8',
  mode: 'live',
  container: 'm3u8',
};
/** The engine doesn't look at it: there is no `<video>` under the page. */
const HOST = {} as Parameters<ReturnType<typeof createMedia3EngineFactory>['create']>[0];

const EVENTS = ['pause', 'playing', 'stall', 'error', 'ended', 'tracks', 'timeupdate'] as const;

async function setup(options: FakeSalonNativeOptions = {}) {
  const joined = await greeted(createFakeSalonNative(options));
  const factory = createMedia3EngineFactory({ bridge: joined.bridge, clock: joined.clock });
  const engine = await factory.create(HOST);
  const events: [keyof EngineEvents, unknown][] = [];
  for (const event of EVENTS) engine.on(event, (payload) => events.push([event, payload]));
  return { ...joined, factory, engine, events, player: joined.app.player };
}
const never = (): AbortSignal => new AbortController().signal;
const said = (app: { readonly heard: readonly { readonly type: string }[] }): string[] =>
  app.heard.map(({ type }) => type).filter((type) => type.startsWith('player.'));

/** What `load()` rejected with. */
async function failure(load: Promise<void>): Promise<unknown> {
  const caught: unknown = await load.then(
    () => 'it resolved',
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(EngineFailure);
  return (caught as EngineFailure).error;
}

describe('the factory', () => {
  it('is media3, under the page, always there, and says nothing to the app before a load', async () => {
    const { factory, engine, app } = await setup();
    expect(factory).toMatchObject({ id: 'media3', presentation: 'underlay' });
    expect(engine.paused()).toBe(true);
    expect(engine.position()).toBe(0);
    expect(engine.duration()).toBeUndefined();
    expect(engine.tracks()).toEqual({ audio: [], text: [] });
    await engine.release();
    expect(said(app)).toEqual([]);
  });
});

describe('load()', () => {
  it('resolves at the first picture, not before, from the place and the sound asked for', async () => {
    const { engine, player, app } = await setup({ plays: false });
    let started = false;
    const load = engine.load(FILM, { startAtSec: 61.5, muted: true, signal: never() });
    void load.then(() => {
      started = true;
    });
    await flush();
    expect(started).toBe(false);
    expect(player.open).toMatchObject({ ...FILM, seq: 1, startAtSec: 61.5, muted: true });
    expect(engine.position()).toBe(61.5);
    player.start();
    await load;
    expect(engine.paused()).toBe(false);
    expect(said(app)).toEqual(['player.load']);
  });

  it('with the signal already aborted rejects at once and asks nothing', async () => {
    const { engine, app } = await setup();
    const error = await failure(engine.load(FILM, { signal: AbortSignal.abort() }));
    expect(error).toEqual({ kind: 'aborted' });
    expect(said(app)).toEqual([]);
  });

  it('aborted on its way rejects with aborted and lets the stream go', async () => {
    const { engine, player } = await setup({ plays: false });
    const stop = new AbortController();
    const load = failure(engine.load(FILM, { signal: stop.signal }));
    await flush();
    stop.abort();
    expect(await load).toEqual({ kind: 'aborted' });
    expect(player.history).toEqual(['open 1', 'close 1']);
  });

  it('once it plays, its signal does nothing more', async () => {
    const { engine, player } = await setup();
    const stop = new AbortController();
    await engine.load(FILM, { signal: stop.signal });
    stop.abort();
    await flush();
    expect(player.history).toEqual(['open 1']);
  });

  it('a second load ends the first with aborted, and the two never overlap', async () => {
    const { engine, player } = await setup({ plays: false });
    const first = failure(engine.load(FILM, { signal: never() }));
    const second = engine.load(CHANNEL, { signal: never() });
    expect(await first).toEqual({ kind: 'aborted' });
    await flush();
    player.start();
    await second;
    expect(player.history).toEqual(['open 1', 'close 1', 'open 2']);
    expect(player.mostOpen).toBe(1);
  });

  it('numbers its loads for the page, not for the engine', async () => {
    const { engine, factory, player } = await setup();
    await engine.load(FILM, { signal: never() });
    const other = await factory.create(HOST);
    await other.load(FILM, { signal: never() });
    expect(player.open?.seq).toBe(2);
    expect(player.mostOpen).toBe(1);
  });

  it('the app that can’t be told is a failure, not a wait', async () => {
    const { engine, port } = await setup();
    port.postMessage = () => {
      throw new Error('gone');
    };
    expect(await failure(engine.load(FILM, { signal: never() }))).toEqual({ kind: 'network' });
    await engine.release();
  });
});

describe('release()', () => {
  it('resolves only when the app says that the connection is closed', async () => {
    const { engine, player, events, clock } = await setup({ closes: false });
    await engine.load(FILM, { signal: never() });
    events.length = 0;
    let released = false;
    void engine.release().then(() => {
      released = true;
    });
    await flush();
    expect(released).toBe(false);
    expect(engine.paused()).toBe(true);
    player.closed();
    await flush();
    expect(released).toBe(true);
    expect(events).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it('waits for an older load’s connection too', async () => {
    const { engine, player } = await setup({ plays: false, closes: false });
    void engine.load(FILM, { signal: never() }).catch(() => undefined);
    await flush();
    void engine.load(CHANNEL, { signal: never() }).catch(() => undefined);
    let released = false;
    void engine.release().then(() => {
      released = true;
    });
    await flush();
    // The second never opened: it is released at once. The first one's connection is still closing.
    expect(released).toBe(false);
    player.closed();
    await flush();
    expect(released).toBe(true);
    expect(player.history).toEqual(['open 1', 'close 1']);
  });

  it('never rejects and is idempotent', async () => {
    const { engine, app } = await setup();
    await engine.load(FILM, { signal: never() });
    await Promise.all([engine.release(), engine.release()]);
    await engine.release();
    expect(said(app)).toEqual(['player.load', 'player.release']);
  });

  it('ends by itself when the app never answers', async () => {
    const { engine, clock } = await setup({ closes: false });
    await engine.load(FILM, { signal: never() });
    let released = 0;
    const count = (): void => {
      released += 1;
    };
    void engine.release().then(count);
    await clock.advance(RELEASE_WAIT_MS - 1);
    expect(released).toBe(0);
    await clock.advance(1);
    expect(released).toBe(1);
    void engine.release().then(count);
    await flush();
    expect(released).toBe(2);
  });

  it('ten zaps in a hurry: one connection at a time, and the last channel plays', async () => {
    const { engine, player } = await setup();
    const loads = Array.from({ length: 10 }, () => engine.load(CHANNEL, { signal: never() }));
    const ends = await Promise.allSettled(loads);
    expect(ends.map(({ status }) => status).join()).toBe(`${'rejected,'.repeat(9)}fulfilled`);
    expect(player.open?.seq).toBe(10);
    expect(player.mostOpen).toBe(1);
  });
});

describe('errors', () => {
  it.each([
    [
      { kind: 'http', httpStatus: 403, code: 2004 },
      { kind: 'http', httpStatus: 403, mediaErrorCode: 2004 },
    ],
    [{ kind: 'network' }, { kind: 'network' }],
    [{ kind: 'timeout' }, { kind: 'timeout' }],
    [
      { kind: 'format', code: 3003 },
      { kind: 'format', mediaErrorCode: 3003 },
    ],
    [
      { kind: 'decode', code: 4005, soundAlone: true },
      { kind: 'decode', mediaErrorCode: 4005, soundAlone: true },
    ],
  ] as const)('%o before the first picture rejects the load', async (told, error) => {
    const { engine, player, events } = await setup({ plays: false });
    const load = failure(engine.load(FILM, { signal: never() }));
    await flush();
    player.fail(told);
    expect(await load).toEqual(error);
    await flush();
    expect(events).toEqual([]);
    await engine.release();
  });

  it('after it, one event, and the place stays until the release', async () => {
    const { engine, player, events } = await setup();
    await engine.load(FILM, { signal: never() });
    player.time(125, 5400);
    await flush();
    events.length = 0;
    player.fail({ kind: 'network', code: 2001 });
    await flush();
    expect(events).toEqual([['error', { kind: 'network', mediaErrorCode: 2001 }]]);
    expect(engine.position()).toBe(125);
    expect(engine.duration()).toBe(5400);
    await engine.release();
    expect(engine.position()).toBe(0);
  });

  it('the app that stops the film by itself is an error, once: aborted', async () => {
    const { app, engine, events, player } = await setup();
    await engine.load(FILM, { signal: never() });
    await flush();
    events.length = 0;
    app.say({ type: 'player.released', seq: player.open?.seq ?? 0 });
    await flush();
    expect(events).toEqual([['error', { kind: 'aborted' }]]);
    await expect(engine.play()).rejects.toMatchObject({ error: { kind: 'aborted' } });
    await engine.release();
  });

  it('no log line and no error has the address', async () => {
    const { engine, player, log } = await setup({ plays: false });
    const load = engine.load(FILM, { signal: never() }).catch(String);
    await flush();
    player.fail({ kind: 'http', httpStatus: 404 });
    expect(await load).not.toMatch(SECRETS);
    expect(log.text()).not.toMatch(SECRETS);
  });
});

describe('play, pause, seek, sound', () => {
  it('pause() counts at once, and the app’s words follow', async () => {
    const { engine, events, player } = await setup();
    await engine.load(FILM, { signal: never() });
    await flush();
    events.length = 0;
    engine.pause();
    expect(engine.paused()).toBe(true);
    await flush();
    expect(player.paused).toBe(true);
    expect(events).toEqual([['pause', undefined]]);
    await engine.play();
    await flush();
    expect(engine.paused()).toBe(false);
    expect(events.map(([type]) => type)).toEqual(['pause', 'playing']);
  });

  it('a load that opens paused is paused all along, and its Play plays (AM-85)', async () => {
    const { app, engine, events } = await setup();
    await engine.load(FILM, { startAtSec: 600, paused: true, signal: never() });
    expect(app.heard.find(({ type }) => type === 'player.load')).toMatchObject({ paused: true });
    expect(engine.paused()).toBe(true);
    await flush();
    // The controller pauses whatever engine it has: here it changes nothing.
    engine.pause();
    await flush();
    expect(engine.paused()).toBe(true);
    expect(events.map(([type]) => type)).not.toContain('playing');
    events.length = 0;
    await engine.play();
    await flush();
    expect(engine.paused()).toBe(false);
    expect(events).toEqual([['playing', undefined]]);
  });

  it('an app that doesn’t know it plays, and the page’s pause has the last word', async () => {
    const { app, engine, events } = await setup({ plays: false });
    const load = engine.load(FILM, { paused: true, signal: never() });
    app.say({ type: 'player.firstFrame', seq: 1 });
    await load;
    app.say({ type: 'player.playing', seq: 1 });
    engine.pause();
    await flush();
    expect(engine.paused()).toBe(true);
    expect(events.map(([type]) => type)).toEqual(['pause']);
  });

  it('a pause at the first picture isn’t undone by the `playing` that was on its way', async () => {
    const { app, engine, events } = await setup({ plays: false });
    const load = engine.load(FILM, { signal: never() });
    app.say({ type: 'player.firstFrame', seq: 1 });
    await load;
    app.say({ type: 'player.playing', seq: 1 });
    engine.pause();
    await flush();
    expect(engine.paused()).toBe(true);
    expect(events.map(([type]) => type)).toEqual(['pause']);
  });

  it('what pauses and resumes it from outside is heard: a call, a headset', async () => {
    const { app, engine, events } = await setup();
    await engine.load(FILM, { signal: never() });
    await flush();
    events.length = 0;
    app.say({ type: 'player.paused', seq: 1 });
    await flush();
    expect(engine.paused()).toBe(true);
    app.say({ type: 'player.playing', seq: 1 });
    await flush();
    expect(engine.paused()).toBe(false);
    expect(events.map(([type]) => type)).toEqual(['pause', 'playing']);
  });

  it('play() with nothing loaded is aborted', async () => {
    const { engine } = await setup();
    await expect(engine.play()).rejects.toMatchObject({ error: { kind: 'aborted' } });
  });

  it('seek() moves the place at once, near or far, in the same load', async () => {
    const { engine, player, events } = await setup();
    await engine.load(FILM, { signal: never() });
    engine.seek(3000);
    expect(engine.position()).toBe(3000);
    await flush();
    expect(player.sec).toBe(3000);
    expect(events).toContainEqual(['timeupdate', 3000]);
    engine.seek(Number.NaN);
    engine.seek(-4);
    await flush();
    expect(player.sec).toBe(0);
    expect(player.history).toEqual(['open 1']);
    // The controller opens the stream again for a far seek only where an engine has this question.
    expect('canSeekInPlace' in engine).toBe(false);
  });

  it('a channel has no length; a stall and the end are said', async () => {
    const { engine, player, events } = await setup();
    await engine.load(CHANNEL, { signal: never() });
    await flush();
    events.length = 0;
    player.time(12);
    player.stall();
    player.end();
    await flush();
    expect(engine.duration()).toBeUndefined();
    expect(events).toEqual([
      ['timeupdate', 12],
      ['stall', undefined],
      ['ended', undefined],
    ]);
  });

  it('setMuted() reaches the app; on() gives a way to stop listening', async () => {
    const { engine, player, app } = await setup();
    await engine.load(FILM, { signal: never() });
    engine.setMuted(true);
    await flush();
    expect(player.muted).toBe(true);
    let heard = 0;
    const off = engine.on('stall', () => {
      heard += 1;
    });
    player.stall();
    await flush();
    off();
    player.stall();
    await flush();
    expect(heard).toBe(1);
    expect(app.refused).toEqual([]);
  });
});

describe('tracks', () => {
  const TRACKS = {
    audio: [
      { id: 'audio:0', lang: 'fre', label: 'DTS 5.1', playable: false },
      { id: 'audio:1', lang: 'ara', isDefault: true },
    ],
    text: [
      { id: 'text:0', lang: 'ara' },
      { id: 'text:1', lang: 'fre', playable: false },
    ],
  } as const;

  it('those that this device plays, each with its kind', async () => {
    const { engine, events } = await setup({ tracks: TRACKS });
    await engine.load(FILM, { signal: never() });
    const expected = {
      audio: [{ id: 'audio:1', kind: 'audio', lang: 'ara', isDefault: true }],
      text: [{ id: 'text:0', kind: 'text', lang: 'ara' }],
    };
    expect(engine.tracks()).toEqual(expected);
    expect(events).toContainEqual(['tracks', expected]);
  });

  it('a picture whose sounds can’t play: the lists say so, and the log once, without a name', async () => {
    const { engine, events, app, log } = await setup({
      tracks: { audio: [{ id: 'audio:0', lang: 'fre', label: 'AC-3', playable: false }], text: [] },
    });
    await engine.load(CHANNEL, { signal: never() });
    const silent = { audio: [], text: [], soundLost: true };
    expect(engine.tracks()).toEqual(silent);
    expect(events).toContainEqual(['tracks', silent]);
    app.say({
      type: 'player.tracks',
      seq: 1,
      audio: [{ id: 'audio:0', playable: false }],
      text: [],
    });
    await flush();
    expect(
      log
        .text()
        .split('\n')
        .filter((line) => line.includes('no sound')),
    ).toEqual(['warn native: no sound of this stream plays here {"seq":1,"sounds":1}']);
  });

  it('a stream with no sound at all has lost none', async () => {
    const { engine, log } = await setup({ tracks: { audio: [], text: [] } });
    await engine.load(FILM, { signal: never() });
    expect(engine.tracks()).toEqual({ audio: [], text: [] });
    expect(log.text()).not.toContain('no sound');
  });

  it('a choice goes to the app by its name; null is no subtitles', async () => {
    const { engine, player } = await setup({ tracks: TRACKS });
    await engine.load(FILM, { signal: never() });
    engine.selectAudio('audio:1');
    engine.selectText('text:0');
    await flush();
    expect([player.audio, player.text]).toEqual(['audio:1', 'text:0']);
    engine.selectText(null);
    await flush();
    expect(player.text).toBeNull();
  });
});
