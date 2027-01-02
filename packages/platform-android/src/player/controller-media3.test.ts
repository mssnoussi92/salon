// The PlaybackController over the `media3` engine (AND-04): the real controller, lease, route selector
// and classifier, the app's own capability rows, and the fake app, which counts its connections as the
// provider would. What the engine's own test can't show: one connection through zaps and retries, and
// an error of the app that ends as the words the web has for it.
import {
  createFailureClassifier,
  createPlaybackController,
  createRouteSelector,
  createStreamLease,
} from '@salon/core/app';
import {
  ANDROID_APP_CAPABILITY_TABLE,
  capabilityProfileFor,
  withDeviceFacts,
} from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemSummary,
} from '@salon/core/domain';
import {
  nativeDeviceFamily,
  writable,
  type DeviceInfo,
  type InputMode,
  type PlayContext,
  type VideoHost,
} from '@salon/core/ports';
import {
  FAKE_FACTS,
  createFakeSalonNative,
  type FakeSalonNativeOptions,
} from '@salon/test-fixtures/salon-native';
import { describe, expect, it } from 'vitest';
import { createNativeLifecycle } from '../lifecycle/index.ts';
import { SECRETS, flush, greeted } from '../page.test-support.ts';
import { MEDIA3_TIMINGS, createMedia3EngineFactory } from './index.ts';

const ACCOUNT = accountIdFromBytes(new Array<number>(16).fill(7));
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const DEVICE: DeviceInfo = {
  family: nativeDeviceFamily('tv'),
  engine: { name: 'chromium', major: 83 },
  uiModeHint: 'tv',
  screen: { w: 1920, h: 1080, dpr: 1 },
  secureContext: false,
  userAgent: 'test',
  // A page in the app has a `<video>` too, which says no to most films: nobody may ask it.
  canPlayType: () => '',
};

function context(kind: 'movie' | 'live', id: number, container = 'mkv'): PlayContext {
  const item: ItemSummary = {
    kind,
    id: String(id),
    name: 'Example',
    title: 'Example',
    categoryIds: ['2'],
    ...(kind === 'live' ? {} : { container }),
  };
  return { accountId: ACCOUNT, item, itemKey: itemKeyOf(LIBRARY, kind, item.id) };
}
const film = (id = 93_001): PlayContext => context('movie', id);
const channel = (id = 101): PlayContext => context('live', id);

async function setup(options: FakeSalonNativeOptions = {}) {
  const joined = await greeted(createFakeSalonNative(options));
  const { app, bridge, clock, log } = joined;
  const profile = withDeviceFacts(
    capabilityProfileFor(DEVICE, ANDROID_APP_CAPABILITY_TABLE),
    FAKE_FACTS.tv,
  );
  const engines = [createMedia3EngineFactory({ bridge, clock })];
  const lifecycle = createNativeLifecycle({
    bridge,
    window: new EventTarget(),
    navigator: { onLine: true },
    log,
  });
  const lease = createStreamLease({ log });
  const pc = createPlaybackController({
    clock,
    log,
    resolver: {
      resolvePlayback: (_account, { kind, id, container = 'm3u8' }) =>
        Promise.resolve({
          url: `http://provider.example:8080/${kind}/USER/PASS/${id}.${container}`,
          mode: kind === 'live' ? 'live' : 'vod',
          container,
        }),
    },
    routes: createRouteSelector({
      device: DEVICE,
      profile,
      dataVersion: ANDROID_APP_CAPABILITY_TABLE.dataVersion,
      engines,
      clock,
      log,
    }),
    profile,
    device: DEVICE,
    engines,
    host: {} as VideoHost,
    external: { options: () => [], open: () => Promise.resolve('failed') },
    lifecycle,
    input: { mode: writable<InputMode>('keys'), subscribe: () => () => undefined },
    lease,
    classify: createFailureClassifier({
      online: lifecycle.online,
      check: () => Promise.resolve({ state: 'active' }),
    }),
    timings: MEDIA3_TIMINGS,
    strict: true,
  });
  /** A start as far as it goes by itself: to its first picture, or to a wait. */
  const play = async (ctx: PlayContext): Promise<void> => {
    void pc.play(ctx);
    await flush();
    await flush();
  };
  return { ...joined, player: app.player, pc, lease, play };
}

describe('a start', () => {
  it('reaches playing with its sound on the media3 route, and the lease has it', async () => {
    const { pc, play, lease, player, log } = await setup();
    await play({ ...film(), startAtSec: 600 });
    expect(pc.state.get()).toMatchObject({
      s: 'playing',
      paused: false,
      muted: false,
      route: { engine: 'media3' },
    });
    expect(player.open).toMatchObject({ mode: 'vod', container: 'mkv', startAtSec: 600 });
    expect(lease.holder.get()).toMatchObject({ via: 'direct', engine: 'media3' });
    await pc.stop('back');
    expect(player.history).toEqual(['open 1', 'close 1']);
    expect(lease.holder.get()).toBeNull();
    expect(log.text()).not.toMatch(SECRETS);
  });

  it('its sounds and subtitles are the lists’, and a choice reaches the app (AND-05b)', async () => {
    const { app, pc, play } = await setup({
      tracks: {
        audio: [
          { id: 'audio:0', lang: 'fre', isDefault: true },
          { id: 'audio:1', lang: 'ara' },
          { id: 'audio:2', lang: 'eng', label: 'DTS', playable: false },
        ],
        text: [{ id: 'text:0', lang: 'ara' }],
      },
    });
    await play(film());
    expect(pc.tracks.get()).toMatchObject({ audioId: 'audio:0', textId: null });
    expect(pc.tracks.get().audio.map(({ id }) => id)).toEqual(['audio:0', 'audio:1']);
    expect(pc.tracks.get()).not.toHaveProperty('soundLost');
    pc.selectAudio('audio:1');
    pc.selectText('text:0');
    pc.selectText(null);
    const chosen = app.heard.filter(({ type }) => type.startsWith('player.select'));
    expect(chosen.map(({ type, ...at }) => [type, 'track' in at && at.track])).toEqual([
      ['player.selectAudio', 'audio:1'],
      ['player.selectText', 'text:0'],
      ['player.selectText', null],
    ]);
    expect(app.refused).toEqual([]);
  });

  it('a film that none of its sounds plays here says so for as long as it plays (AND-05b)', async () => {
    const { pc, play } = await setup({
      tracks: { audio: [{ id: 'audio:0', lang: 'eng', playable: false }], text: [] },
    });
    await play(film());
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(pc.tracks.get()).toMatchObject({ audio: [], soundLost: true });
    await pc.stop('back');
    expect(pc.tracks.get()).not.toHaveProperty('soundLost');
  });

  it('the lease waits for the app: nothing is free before the connection is closed', async () => {
    const { pc, play, lease, player } = await setup({ closes: false });
    await play(film());
    void pc.stop('back');
    await flush();
    expect(pc.state.get().s).toBe('releasing');
    expect(lease.holder.get()).not.toBeNull();
    player.closed();
    await flush();
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(lease.holder.get()).toBeNull();
  });

  it('ten channels, each before the last one plays: one connection at a time', async () => {
    const { pc, play, player } = await setup({ plays: false });
    for (let id = 1; id <= 10; id += 1) await play(channel(id));
    player.start();
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing', ctx: { item: { id: '10' } } });
    expect(player.history).toHaveLength(19);
    expect(player.mostOpen).toBe(1);
  });
});

describe('the app’s errors are the web’s', () => {
  it.each([
    ['http 404', { kind: 'http', httpStatus: 404 }, { code: 'TITLE_REMOVED', httpStatus: 404 }],
    ['http 503', { kind: 'http', httpStatus: 503 }, { code: 'PROVIDER_DOWN', httpStatus: 503 }],
    ['a format', { kind: 'format', code: 3003 }, { code: 'FORMAT_UNSUPPORTED' }],
    ['a decoder', { kind: 'decode', code: 4003 }, { code: 'FORMAT_UNSUPPORTED' }],
    [
      'a sound alone',
      { kind: 'decode', soundAlone: true },
      { code: 'FORMAT_UNSUPPORTED', details: 'no picture' },
    ],
  ] as const)('%s: asked once', async (_name, told, error) => {
    const { pc, play, player } = await setup({ plays: false });
    await play(film());
    player.fail(told);
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'failed', error });
    expect(player.history).toEqual(['open 1', 'close 1']);
  });

  it('a refusal on an account that works: one quiet try later, then “in use on another device”', async () => {
    const { pc, play, player, clock } = await setup({ plays: false });
    await play(film());
    player.fail({ kind: 'http', httpStatus: 403 });
    await flush();
    expect(pc.state.get().s).toBe('releasing');
    await clock.advance(3_000);
    expect(player.open?.seq).toBe(2);
    player.fail({ kind: 'http', httpStatus: 403 });
    await flush();
    expect(pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'ACCOUNT_BUSY', httpStatus: 403 },
    });
    expect(player.history).toEqual(['open 1', 'close 1', 'open 2', 'close 2']);
  });

  it('the same, and the place is free by then: it plays', async () => {
    const { pc, play, player, clock } = await setup({ plays: false });
    await play(channel());
    player.fail({ kind: 'http', httpStatus: 403 });
    await flush();
    await clock.advance(3_000);
    player.start();
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(player.mostOpen).toBe(1);
  });

  it('a picture that never comes: the app says so, and the same film is asked once more', async () => {
    const { pc, play, player, clock } = await setup({ plays: false });
    await play(film());
    player.fail({ kind: 'timeout', code: 1003 });
    await flush();
    expect(pc.state.get().s).toBe('releasing');
    await clock.advance(3_000);
    player.start();
    await flush();
    expect(pc.state.get().s).toBe('playing');
    expect(player.history).toEqual(['open 1', 'close 1', 'open 2']);
  });

  it('and were the app to say nothing, the page waits 15 s, and asks once more too', async () => {
    const { pc, play, player, clock } = await setup({ plays: false });
    await play(film());
    await clock.advance(14_999);
    expect(pc.state.get().s).toBe('starting');
    await clock.advance(1);
    await flush();
    expect(player.history).toEqual(['open 1', 'close 1']);
    await clock.advance(3_000);
    player.start();
    await flush();
    expect(pc.state.get().s).toBe('playing');
  });

  it('a line that stays broken: tried again with the web’s patience, at its place', async () => {
    const { pc, play, player, clock } = await setup({ plays: false });
    await play(film());
    player.start();
    player.time(1800, 5400);
    await flush();
    player.fail({ kind: 'network', code: 2001 });
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'recovering', attempt: 1 });
    await clock.advance(1_000);
    expect(player.open).toMatchObject({ seq: 2, startAtSec: 1800 });
    player.start();
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(player.mostOpen).toBe(1);
  });
});

describe('a seek, a pause, and the app hidden', () => {
  it('a far seek stays in the same load', async () => {
    const { pc, play, player } = await setup();
    await play(film());
    player.time(10, 5400);
    await flush();
    pc.seekTo(4000);
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(player.sec).toBe(4000);
    expect(player.history).toEqual(['open 1']);
  });

  it('a provider slow to serve the new place is waited for; one that never does is asked again there', async () => {
    const { pc, play, player, clock } = await setup();
    await play(film());
    player.time(10, 5400);
    await flush();
    pc.seekTo(4000);
    player.stall();
    await flush();
    await clock.advance(9_000);
    expect(player.history).toEqual(['open 1']);
    await clock.advance(1_000);
    await flush();
    expect(player.open).toMatchObject({ seq: 2, startAtSec: 4000 });
    expect(player.mostOpen).toBe(1);
  });

  it('one that the provider refuses opens the film again at the place asked for', async () => {
    const { pc, play, player } = await setup();
    await play(film());
    player.time(10, 5400);
    await flush();
    pc.seekTo(4000);
    await flush();
    player.fail({ kind: 'http', httpStatus: 403 });
    await flush();
    await flush();
    expect(player.open).toMatchObject({ seq: 2, startAtSec: 4000 });
    expect(pc.state.get()).toMatchObject({ s: 'playing' });
    expect(player.mostOpen).toBe(1);
  });

  it('pause and play reach the app, and the state follows its words', async () => {
    const { pc, play, player, app } = await setup();
    await play(film());
    pc.togglePause();
    await flush();
    expect(player.paused).toBe(true);
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    pc.togglePause();
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    app.say({ type: 'player.paused', seq: 1 });
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
  });

  it('a paused film whose line breaks opens paused at its place: the app never says that it plays', async () => {
    const { app, bridge, pc, play, player, clock } = await setup();
    await play(film());
    player.time(1800, 5400);
    pc.togglePause();
    await flush();
    let plays = 0;
    bridge.on('player.playing', () => (plays += 1));
    player.fail({ kind: 'network', code: 2001 });
    await flush();
    await clock.advance(1_000);
    await flush();
    expect(player.open).toMatchObject({ seq: 2, startAtSec: 1800, paused: true });
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(player.paused).toBe(true);
    expect(plays).toBe(0);
    pc.togglePause();
    await flush();
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: false });
    expect(plays).toBe(1);
    expect(player.mostOpen).toBe(1);
    expect(app.refused).toEqual([]);
  });

  it('a channel that a call paused, and whose line breaks: paused, and let go 30 s after it played', async () => {
    const { app, pc, play, player, clock } = await setup();
    await play(channel());
    app.say({ type: 'player.paused', seq: 1 });
    await flush();
    await clock.advance(20_000);
    player.fail({ kind: 'network', code: 2001 });
    await flush();
    await clock.advance(1_000);
    await flush();
    expect(player.open).toMatchObject({ seq: 2, paused: true });
    expect(pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    await clock.advance(9_000);
    await flush();
    expect(pc.state.get()).toEqual({ s: 'idle' });
    expect(player.open).toBeNull();
  });

  it('hidden: the page lets the stream go before the app has to, and nothing opens after', async () => {
    const { pc, play, player, app } = await setup();
    await play(channel());
    app.home();
    await flush();
    expect(player.history).toEqual(['open 1', 'close 1']);
    expect(pc.state.get()).toEqual({ s: 'idle' });
    await play(channel(102));
    expect(player.history).toHaveLength(2);
    app.dispose();
  });
});
