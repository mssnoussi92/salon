// The RouteSelector (US-43; PRD US-43 AC1–AC3, US-28 AC1–AC4; 03 §3.7; DESIGN.md §17): the v1
// capability table refined by the engines' prerequisites, `canPlayType` and the learned failures
// in salon-library; the playability answer the screens read; and the controller playing through
// it. Placeholders only: provider.example, USER, PASS (ADR-0001).
import { afterEach, describe, expect, it } from 'vitest';
import {
  CAPABILITY_TABLE,
  capabilityProfileFor,
  selectRule,
  type DeviceKey,
} from '../../capabilities/index.ts';
import type { Codecs, ItemSummary, MovieDetail } from '../../domain/index.ts';
import type {
  CapabilityMemo,
  CapabilityProfile,
  Db,
  DeviceFamily,
  DeviceInfo,
  EngineId,
  PlaybackRoute,
  PlaybackSource,
  PlayerEngineFactory,
  ServerCapabilities,
} from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import { createRouteSelector, type RouteSelectorDeps } from './route-selector.ts';
import { createFakeClock, flush } from './testing/fake-clock.ts';
import { createFakeLogger, type FakeLogger } from './testing/fake-platform.ts';
import { channel, film, vodContext } from './testing/fixtures.ts';
import { createSpecs } from './testing/spec.ts';

const STORE = LIBRARY_STORES.capabilityMemo;
const ORIGIN = 'http://provider.example:8080';
/** Text no log line, record or answer may hold: the stream URL's host and the account. */
const LEAKS = ['provider.example', 'USER', 'PASS', '/movie/', '/live/'];

type Answer = '' | 'maybe' | 'probably';
/** What Chromium 159 answered (measured for this PR); Chromium plays HLS natively now. */
const CHROMIUM: Readonly<Record<string, Answer>> = {
  'video/mp4': 'maybe',
  'video/x-matroska': 'maybe',
  'video/webm': 'maybe',
  'video/mp2t': '',
  'application/vnd.apple.mpegurl': 'maybe',
  'video/x-msvideo': '',
  'video/quicktime': '',
};
/** A browser with no native HLS and no Matroska (as Firefox is assumed to be: UNVERIFIED). */
const NO_HLS_NO_MKV: Readonly<Record<string, Answer>> = {
  ...CHROMIUM,
  'application/vnd.apple.mpegurl': '',
  'video/x-matroska': '',
};

function deviceOf(
  family: DeviceFamily,
  major: number,
  says: Readonly<Record<string, Answer>>,
  asked: string[] = [],
): DeviceInfo {
  return {
    family,
    engine: { name: family.startsWith('ios') ? 'webkit' : 'chromium', major },
    uiModeHint: 'desktop',
    screen: { w: 1920, h: 1080, dpr: 1 },
    secureContext: false,
    userAgent: 'test',
    canPlayType: (mime) => {
      asked.push(mime);
      return says[mime] ?? '';
    },
  };
}

function factory(id: EngineId, available = true): PlayerEngineFactory {
  return {
    id,
    presentation: 'embedded',
    isAvailable: () => available,
    create: () => Promise.reject(new Error('not in the selector tests')),
  };
}

const BOTH_ENGINES = [factory('html5'), factory('hlsjs')];

interface Made {
  readonly selector: ReturnType<typeof createRouteSelector>;
  readonly profile: CapabilityProfile;
  readonly logger: FakeLogger;
  readonly time: ReturnType<typeof createFakeClock>;
}

function make(
  family: DeviceFamily,
  options: {
    readonly major?: number;
    readonly says?: Readonly<Record<string, Answer>>;
    readonly engines?: readonly PlayerEngineFactory[];
    readonly db?: Db;
    readonly profile?: CapabilityProfile;
    readonly asked?: string[];
    readonly dataVersion?: number;
    readonly server?: ServerCapabilities | null;
  } = {},
): Made {
  const device = deviceOf(family, options.major ?? 120, options.says ?? CHROMIUM, options.asked);
  const profile = options.profile ?? capabilityProfileFor(device);
  const logger = createFakeLogger();
  const time = createFakeClock();
  const deps: RouteSelectorDeps = {
    device,
    profile,
    dataVersion: options.dataVersion ?? CAPABILITY_TABLE.dataVersion,
    engines: options.engines ?? BOTH_ENGINES,
    clock: time.clock,
    log: logger.log,
    ...(options.db === undefined ? {} : { db: options.db }),
    ...(options.server === undefined
      ? {}
      : { server: { get: () => options.server ?? null, subscribe: () => () => undefined } }),
  };
  return { selector: createRouteSelector(deps), profile, logger, time };
}

const live = (): PlaybackSource => ({
  url: `${ORIGIN}/live/USER/PASS/101.m3u8`,
  mode: 'live',
  container: 'm3u8',
});
function vod(container: string, codecs?: Codecs): PlaybackSource {
  const source: PlaybackSource = {
    url: `${ORIGIN}/movie/USER/PASS/201.${container}`,
    mode: 'vod',
    container,
  };
  return codecs === undefined ? source : { ...source, codecs };
}
const detailWith = (codecs: Codecs, summary?: ItemSummary): MovieDetail => ({
  id: '201',
  tags: [],
  codecs,
  ...(summary === undefined ? {} : { summary }),
});

const html5 = (confidence: PlaybackRoute['confidence']): PlaybackRoute => ({
  via: 'direct',
  engine: 'html5',
  confidence,
});
const hlsjs = (confidence: PlaybackRoute['confidence']): PlaybackRoute => ({
  via: 'direct',
  engine: 'hlsjs',
  confidence,
});
const external = (
  kind: 'copy-link' | 'vlc-ios' | 'android-intent',
  confidence: PlaybackRoute['confidence'],
): PlaybackRoute => ({ via: 'external', external: kind, confidence });

/** The table's own routes for a source on a device, before any refinement. */
function tableRoutes(device: DeviceKey, source: PlaybackSource): readonly PlaybackRoute[] {
  return selectRule(capabilityProfileFor(device), source, device.engine.major)?.routes ?? [];
}

describe('the owner’s paths keep the table’s routes (no regression: Fold 4, desktop Chrome, Firefox)', () => {
  it.each([
    // The Fold 4 is `android-browser` since OD-13; a TV's Android browser keeps the same rules.
    ['android-browser', CHROMIUM],
    ['android-tv-browser', CHROMIUM],
    ['desktop-chromium', CHROMIUM],
    ['desktop-firefox', NO_HLS_NO_MKV],
  ] as const)(
    '%s: live through hls.js even where the element says it plays HLS, MP4 through html5',
    (family, says) => {
      const { selector, profile } = make(family, { says });
      const key: DeviceKey = { family, engine: { name: 'chromium', major: 120 } };
      const liveRoutes = selector.routes(live(), profile, null);
      expect(liveRoutes[0]).toEqual(hlsjs('unknown'));
      expect(liveRoutes).toEqual(tableRoutes(key, live()));
      const mp4 = selector.routes(vod('mp4'), profile, null);
      expect(mp4[0]).toEqual(html5('expected'));
      expect(mp4).toEqual(tableRoutes(key, vod('mp4')));
    },
  );

  it('the Fold 4 (an Android browser): hls.js, then another app; MP4 html5, then another app', () => {
    const { selector, profile } = make('android-browser');
    expect(selector.routes(live(), profile, null)).toEqual([
      hlsjs('unknown'),
      external('android-intent', 'unknown'),
    ]);
    expect(selector.routes(vod('mp4'), profile, null)).toEqual([
      html5('expected'),
      external('android-intent', 'unknown'),
    ]);
  });

  it('desktop Chrome: MKV stays html5 first, as Chromium says it may play Matroska', () => {
    const { selector, profile } = make('desktop-chromium');
    expect(selector.routes(vod('MKV'), profile, null)).toEqual([
      html5('unknown'),
      external('copy-link', 'verified'),
    ]);
  });

  it('gives a new list each time: the table’s data is never handed out to be changed', () => {
    const { selector, profile } = make('desktop-chromium');
    const first = selector.routes(vod('mp4'), profile, null);
    first.length = 0;
    expect(selector.routes(vod('mp4'), profile, null)).toHaveLength(2);
  });
});

describe('prerequisites (03 §3.7: no hls.js without MSE, no relay without the server)', () => {
  it('hls.js without Media Source Extensions is dropped; the element’s own HLS takes its place', () => {
    const { selector, profile } = make('android-tv-browser', {
      engines: [factory('html5'), factory('hlsjs', false)],
    });
    expect(selector.routes(live(), profile, null)).toEqual([
      html5('unknown'),
      external('android-intent', 'unknown'),
    ]);
    expect(selector.playability(channel(1))).toMatchObject({
      verdict: 'plays',
      engine: 'html5',
      badge: null,
    });
  });

  it('with neither, nothing in the app can play it: another app, or nothing (no-engine)', () => {
    const { selector, profile } = make('android-tv-browser', {
      says: NO_HLS_NO_MKV,
      engines: [factory('html5'), factory('hlsjs', false)],
    });
    expect(selector.routes(live(), profile, null)).toEqual([external('android-intent', 'unknown')]);
    expect(selector.playability(channel(1))).toEqual({
      verdict: 'wont-play',
      reason: 'no-engine',
      badge: 'plays-in-external',
      container: 'm3u8',
      routes: [external('android-intent', 'unknown')],
      external: ['android-intent'],
      externalFirst: true,
    });
    const lg: CapabilityProfile = {
      ...profile,
      rules: [{ when: { mode: 'live' }, routes: [hlsjs('expected')] }],
    };
    const bare = make('android-tv-browser', {
      says: NO_HLS_NO_MKV,
      engines: [factory('html5')],
      profile: lg,
    });
    expect(bare.selector.playability(channel(1))).toMatchObject({
      verdict: 'wont-play',
      reason: 'no-engine',
      badge: 'format-unsupported',
      external: [],
    });
  });

  it('an engine the app doesn’t have is dropped, and asked about once', () => {
    let asked = 0;
    const counted: PlayerEngineFactory = {
      ...factory('hlsjs'),
      isAvailable: () => {
        asked += 1;
        return true;
      },
    };
    const ruled: CapabilityProfile = {
      ...capabilityProfileFor({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 120 },
      }),
      rules: [
        {
          when: {},
          routes: [{ via: 'direct', engine: 'mpegts', confidence: 'unknown' }, hlsjs('unknown')],
        },
      ],
    };
    const { selector } = make('desktop-chromium', {
      engines: [factory('html5'), counted],
      profile: ruled,
    });
    expect(selector.routes(live(), ruled, null)).toEqual([hlsjs('unknown')]);
    expect(selector.routes(live(), ruled, null)).toEqual([hlsjs('unknown')]);
    expect(asked).toBe(1);
  });

  it('a relay route only where the server offers it (Later), in the table’s order', () => {
    const relay: PlaybackRoute = { via: 'relay', confidence: 'expected' };
    const ruled: CapabilityProfile = {
      ...capabilityProfileFor({ family: 'ios-standalone', engine: { name: 'webkit', major: 17 } }),
      rules: [{ when: {}, routes: [relay, external('vlc-ios', 'expected'), html5('unknown')] }],
    };
    const server = (on: boolean): ServerCapabilities => ({
      apiVersion: 1,
      buildId: 'test',
      serverTime: 0,
      features: {
        handoff: false,
        searchIndex: false,
        titles: false,
        salonTitles: false,
        titleOrigins: false,
        people: false,
        relay: on,
        sync: false,
        catalogueCache: false,
        qaSink: false,
      },
      appOrigins: {},
    });
    const { selector } = make('ios-standalone', { profile: ruled });
    expect(selector.routes(vod('mkv'), ruled, null)).toEqual([
      external('vlc-ios', 'expected'),
      html5('unknown'),
    ]);
    expect(selector.routes(vod('mkv'), ruled, server(false))).toHaveLength(2);
    expect(selector.routes(vod('mkv'), ruled, server(true))).toEqual([
      relay,
      external('vlc-ios', 'expected'),
      html5('unknown'),
    ]);
    const offered = make('ios-standalone', { profile: ruled, server: server(true) });
    // The relay plays it in the app, so VLC is no longer the main action.
    const answer = offered.selector.playability(film('201', 'mkv'));
    expect(answer).toMatchObject({ verdict: 'plays', externalFirst: false, external: ['vlc-ios'] });
    expect(answer.engine).toBeUndefined();
  });
});

describe('canPlayType refines, never promotes (US-43 AC1)', () => {
  it('html5 the element says it can’t play goes behind the rest: desktop QuickTime', () => {
    const { selector, profile } = make('desktop-chromium');
    expect(selector.routes(vod('mov'), profile, null)).toEqual([
      external('copy-link', 'verified'),
      html5('unknown'),
    ]);
    expect(selector.playability(film('201', 'mov'))).toEqual({
      verdict: 'wont-play',
      reason: 'device',
      badge: 'plays-in-external',
      container: 'mov',
      routes: [external('copy-link', 'verified'), html5('unknown')],
      engine: 'html5',
      external: ['copy-link'],
      externalFirst: true,
    });
  });

  it('a browser without Matroska: MKV goes to the copied link first, "Try here anyway" stays', () => {
    const { selector } = make('desktop-firefox', { says: NO_HLS_NO_MKV });
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({
      verdict: 'wont-play',
      reason: 'device',
      engine: 'html5',
      externalFirst: true,
    });
  });

  it('with no other route, the element’s doubt is a warning: MKV on an LG that says no', () => {
    const { selector, profile } = make('lg-webos-browser', {
      major: 87,
      says: { 'video/mp4': 'probably', 'video/x-matroska': '' },
    });
    expect(selector.routes(vod('mkv'), profile, null)).toEqual([html5('unknown')]);
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({
      verdict: 'may-not-play',
      reason: 'device',
      badge: 'may-not-play',
      engine: 'html5',
    });
  });

  it('a verified route keeps its place; a container with no MIME row is not asked about', () => {
    const asked: string[] = [];
    const ruled: CapabilityProfile = {
      ...capabilityProfileFor({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 120 },
      }),
      rules: [{ when: {}, routes: [html5('verified'), external('copy-link', 'verified')] }],
    };
    const { selector } = make('desktop-chromium', { profile: ruled, asked });
    expect(selector.routes(vod('mov'), ruled, null)[0]).toEqual(html5('verified'));
    expect(selector.routes(vod('flv'), ruled, null)[0]).toEqual(html5('verified'));
    expect(selector.playability(film('201', 'flv'))).toMatchObject({ verdict: 'plays' });
    expect(asked).toEqual(['video/quicktime']);
  });

  it('asks the element once per type', () => {
    const asked: string[] = [];
    const { selector, profile } = make('desktop-chromium', { asked });
    for (let i = 0; i < 3; i += 1) {
      selector.routes(vod('mkv'), profile, null);
      selector.playability(film('201', 'MKV'));
    }
    expect(asked).toEqual(['video/x-matroska']);
  });
});

describe('playability: the answer US-28 and US-45a read (MOV-04)', () => {
  it('iPhone MKV: another app first, "Try here anyway" with html5 (US-28 AC1)', () => {
    const { selector } = make('ios-standalone', {
      major: 17,
      says: { 'video/mp4': 'maybe', 'application/vnd.apple.mpegurl': 'maybe' },
    });
    expect(selector.playability(film('201', 'mkv'))).toEqual({
      verdict: 'wont-play',
      reason: 'container',
      badge: 'plays-in-external',
      container: 'mkv',
      routes: [external('vlc-ios', 'expected'), html5('unknown')],
      engine: 'html5',
      external: ['vlc-ios'],
      externalFirst: true,
    });
    expect(selector.playability(film('202', 'mp4'))).toMatchObject({
      verdict: 'plays',
      badge: null,
    });
    expect(selector.playability(channel(1))).toMatchObject({
      verdict: 'plays',
      engine: 'html5',
      container: 'm3u8',
    });
  });

  it('desktop AC-3: plays with a warning that names the codec (US-28 AC2)', () => {
    const { selector } = make('desktop-chromium');
    expect(selector.playability(film(), detailWith({ video: 'h264', audio: 'AC3' }))).toEqual({
      verdict: 'may-not-play',
      reason: 'codec',
      badge: 'no-sound-likely',
      container: 'mp4',
      codec: 'ac3',
      routes: [html5('expected'), external('copy-link', 'verified')],
      engine: 'html5',
      external: ['copy-link'],
      externalFirst: false,
    });
    // Without the detail's codecs the container decides (OD-08, G0-8).
    expect(selector.playability(film())).toMatchObject({ verdict: 'plays', badge: null });
  });

  it('DTS on LG webOS 22 or older won’t play here; a newer webOS reaches the container rule', () => {
    const old = make('lg-webos-browser', { major: 87, says: { 'video/mp4': 'probably' } });
    expect(old.selector.playability(film(), detailWith({ audio: 'dts' }))).toMatchObject({
      verdict: 'wont-play',
      reason: 'codec',
      codec: 'dts',
      badge: 'format-unsupported',
      engine: 'html5',
      external: [],
    });
    const recent = make('lg-webos-browser', { major: 108, says: { 'video/mp4': 'probably' } });
    expect(recent.selector.playability(film(), detailWith({ audio: 'dts' }))).toMatchObject({
      verdict: 'plays',
      badge: null,
    });
  });

  it('a codec rule on video names the video codec', () => {
    const ruled: CapabilityProfile = {
      ...capabilityProfileFor({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 120 },
      }),
      rules: [
        { when: { video: ['hevc'] }, routes: [html5('unknown')], badge: 'may-not-play' },
        { when: {}, routes: [html5('expected')] },
      ],
    };
    const { selector } = make('desktop-chromium', { profile: ruled });
    expect(selector.playability(film(), detailWith({ video: 'HEVC', audio: 'aac' }))).toMatchObject(
      { verdict: 'may-not-play', reason: 'codec', codec: 'hevc', badge: 'may-not-play' },
    );
  });

  it('what isn’t known shows no badge (US-28 AC3): the catch-all, an item with no container', () => {
    const { selector } = make('desktop-chromium');
    const bare: ItemSummary = {
      kind: 'movie',
      id: '201',
      name: 'Film',
      title: 'Film',
      categoryIds: ['2'],
    };
    expect(selector.playability(bare)).toMatchObject({
      verdict: 'plays',
      badge: null,
      container: '',
      engine: 'html5',
    });
    // The detail's own summary names the container when the list didn't.
    expect(
      selector.playability(bare, detailWith({ audio: 'aac' }, film('201', 'avi'))),
    ).toMatchObject({ container: 'avi', verdict: 'wont-play', badge: 'plays-in-external' });
  });

  it('a series isn’t played itself: no badge, no route', () => {
    const { selector } = make('ios-standalone');
    const series: ItemSummary = { ...film(), kind: 'series', container: 'mkv' };
    expect(selector.playability(series)).toEqual({
      verdict: 'plays',
      badge: null,
      container: '',
      routes: [],
      external: [],
      externalFirst: false,
    });
  });

  it('a rule with no route: its badge, or another app, or "format unsupported"', () => {
    const base = capabilityProfileFor({
      family: 'desktop-chromium',
      engine: { name: 'chromium', major: 120 },
    });
    const none: CapabilityProfile = { ...base, rules: [{ when: {}, routes: [] }] };
    expect(make('desktop-chromium', { profile: none }).selector.playability(film())).toMatchObject({
      verdict: 'wont-play',
      reason: 'container',
      badge: 'format-unsupported',
    });
    const badged: CapabilityProfile = {
      ...base,
      rules: [{ when: {}, routes: [external('copy-link', 'verified')], badge: 'may-not-play' }],
    };
    expect(
      make('desktop-chromium', { profile: badged }).selector.playability(film()),
    ).toMatchObject({ verdict: 'wont-play', badge: 'may-not-play', externalFirst: true });
  });

  it('a badge on an in-app first route warns; badge() always answers what playability() says', () => {
    const base = capabilityProfileFor({
      family: 'desktop-chromium',
      engine: { name: 'chromium', major: 120 },
    });
    const odd: CapabilityProfile = {
      ...base,
      rules: [{ when: {}, routes: [html5('unknown')], badge: 'plays-in-external' }],
    };
    const { selector } = make('desktop-chromium', { profile: odd });
    expect(selector.playability(film())).toMatchObject({
      verdict: 'may-not-play',
      reason: 'container',
      badge: 'plays-in-external',
    });
    const desktop = make('desktop-chromium').selector;
    const items: readonly [ItemSummary, MovieDetail | undefined][] = [
      [film(), undefined],
      [film('201', 'mkv'), undefined],
      [film('201', 'avi'), undefined],
      [film(), detailWith({ audio: 'eac3' })],
      [channel(1), undefined],
    ];
    for (const [item, detail] of items) {
      expect(desktop.badge(item, detail)).toBe(desktop.playability(item, detail).badge);
    }
  });
});

describe('learned failures (US-28 AC3): remembered per device, routed around next time', () => {
  it('stores the container, the codecs and the engine (never the URL), then sends the next MKV elsewhere first', async () => {
    const library = await openTestLibrary();
    const { selector, profile, logger, time } = make('desktop-chromium', { db: library.db });
    const seen: number[] = [];
    selector.changes.subscribe((n) => seen.push(n));
    time.advance(5_000);
    await selector.rememberFailure(vod('MKV'), 'html5');
    const rows = await library.db.query<CapabilityMemo>(STORE);
    expect(rows).toEqual([
      {
        profileId: 'desktop-chromium',
        dataVersion: CAPABILITY_TABLE.dataVersion,
        container: 'mkv',
        video: '',
        audio: '',
        engine: 'html5',
        failedAt: Date.UTC(2026, 0, 1) + 5_000,
      },
    ]);
    expect(seen).toEqual([1]);
    expect(selector.routes(vod('mkv'), profile, null)).toEqual([
      external('copy-link', 'verified'),
      html5('unknown'),
    ]);
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({
      verdict: 'wont-play',
      reason: 'failed-before',
      badge: 'plays-in-external',
      engine: 'html5',
    });
    // A memo learned without codecs covers the container whatever the detail says.
    expect(selector.playability(film('201', 'mkv'), detailWith({ video: 'h264' }))).toMatchObject({
      reason: 'failed-before',
    });
    // Other containers and live are untouched.
    expect(selector.routes(vod('mp4'), profile, null)[0]).toEqual(html5('expected'));
    expect(selector.routes(live(), profile, null)[0]).toEqual(hlsjs('unknown'));
    const text = JSON.stringify(rows) + logger.text();
    for (const leak of LEAKS) expect(text).not.toContain(leak);
  });

  it('where nothing else is listed, the same route stays to try: the LG, "format unsupported"', async () => {
    const { selector, profile } = make('lg-webos-browser', {
      says: { 'video/x-matroska': 'maybe' },
    });
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({ verdict: 'plays' });
    await selector.rememberFailure(vod('mkv'), 'html5');
    expect(selector.routes(vod('mkv'), profile, null)).toEqual([html5('unknown')]);
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({
      verdict: 'wont-play',
      reason: 'failed-before',
      badge: 'format-unsupported',
      engine: 'html5',
    });
  });

  it('where the table already puts another app first, the table’s reason stays', async () => {
    const { selector } = make('ios-standalone');
    await selector.rememberFailure(vod('mkv'), 'html5');
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({
      reason: 'container',
      badge: 'plays-in-external',
    });
  });

  it('a memo with codecs covers those codecs only', async () => {
    const { selector } = make('desktop-chromium');
    await selector.rememberFailure(vod('mp4', { video: 'HEVC', audio: 'aac' }), 'html5');
    expect(selector.playability(film(), detailWith({ video: 'hevc', audio: 'aac' }))).toMatchObject(
      { reason: 'failed-before' },
    );
    expect(selector.playability(film(), detailWith({ video: 'h264', audio: 'aac' }))).toMatchObject(
      { verdict: 'plays' },
    );
    expect(selector.playability(film())).toMatchObject({ verdict: 'plays' });
  });

  it('live, and a source with no container, are never remembered', async () => {
    const library = await openTestLibrary();
    const { selector, profile } = make('android-tv-browser', { db: library.db });
    await selector.rememberFailure(live(), 'hlsjs');
    await selector.rememberFailure(vod(''), 'html5');
    expect(await library.db.query(STORE)).toEqual([]);
    expect(selector.routes(live(), profile, null)[0]).toEqual(hlsjs('unknown'));
    expect(selector.changes.get()).toBe(0);
  });

  it('a later start reads them; another profile’s, another dataVersion’s and broken rows are ignored', async () => {
    const library = await openTestLibrary();
    const memo = (over: Partial<CapabilityMemo>): CapabilityMemo => ({
      profileId: 'desktop-chromium',
      dataVersion: CAPABILITY_TABLE.dataVersion,
      container: 'mkv',
      video: '',
      audio: '',
      engine: 'html5',
      failedAt: 1,
      ...over,
    });
    await library.db.put(STORE, memo({}));
    await library.db.put(STORE, memo({ container: 'mp4', dataVersion: 0 }));
    await library.db.put(STORE, memo({ container: 'webm', profileId: 'desktop-firefox' }));
    await library.db.put(STORE, { ...memo({ container: 'm4v' }), engine: 'vlc' });
    await library.db.put(STORE, { ...memo({ container: 'mov' }), failedAt: 'yesterday' });
    const { selector, logger } = make('desktop-chromium', { db: library.db });
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({ verdict: 'plays' });
    await selector.load();
    await selector.load();
    expect(selector.changes.get()).toBe(1);
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({ reason: 'failed-before' });
    expect(selector.playability(film('201', 'mp4'))).toMatchObject({ verdict: 'plays' });
    expect(selector.playability(film('201', 'webm'))).toMatchObject({ verdict: 'plays' });
    expect(selector.playability(film('201', 'm4v'))).toMatchObject({ verdict: 'plays' });
    expect(logger.entries).toContainEqual({
      level: 'info',
      message: 'routes: learned failures read',
      fields: { count: 1 },
    });
    // Nothing to read: no change to redraw.
    const empty = make('desktop-chromium', { db: (await openTestLibrary()).db });
    await empty.selector.load();
    expect(empty.selector.changes.get()).toBe(0);
  });

  it('forgets one once the same container and engine played, in memory and in the library', async () => {
    const library = await openTestLibrary();
    const { selector, profile } = make('desktop-chromium', { db: library.db });
    await selector.rememberFailure(vod('mkv'), 'html5');
    await selector.rememberFailure(vod('avi'), 'html5');
    await selector.forgetFailure(vod('mkv'), 'hlsjs');
    await selector.forgetFailure(live(), 'html5');
    expect(selector.changes.get()).toBe(2);
    await selector.forgetFailure(vod('MKV'), 'html5');
    expect(selector.changes.get()).toBe(3);
    expect(selector.routes(vod('mkv'), profile, null)[0]).toEqual(html5('unknown'));
    expect((await library.db.query<CapabilityMemo>(STORE)).map((m) => m.container)).toEqual([
      'avi',
    ]);
    // A new page reads what is left.
    const next = make('desktop-chromium', { db: library.db });
    await next.selector.load();
    expect(next.selector.playability(film('201', 'mkv'))).toMatchObject({ verdict: 'plays' });
  });

  it('what is learned or forgotten while the library is read wins over what it read', async () => {
    const library = await openTestLibrary();
    await make('desktop-chromium', { db: library.db }).selector.rememberFailure(
      vod('mkv'),
      'html5',
    );
    const { selector } = make('desktop-chromium', { db: library.db });
    const reading = selector.load();
    const learning = selector.rememberFailure(vod('mkv'), 'html5');
    const forgetting = selector.forgetFailure(vod('mkv'), 'html5');
    await Promise.all([reading, learning, forgetting]);
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({ verdict: 'plays' });
    expect(await library.db.query(STORE)).toEqual([]);
  });

  it('a library that refuses logs a code and goes on; without one they last for the page', async () => {
    const refusing: Db = {
      get: () => Promise.reject(new Error('closed')),
      put: () => Promise.reject(new Error('closed')),
      delete: () => Promise.reject(new Error('closed')),
      query: () => Promise.reject(new Error('closed')),
      clear: () => Promise.reject(new Error('closed')),
      tx: () => Promise.reject(new Error('closed')),
      close: () => undefined,
    };
    const { selector, profile, logger } = make('desktop-chromium', { db: refusing });
    await expect(selector.load()).resolves.toBeUndefined();
    await expect(selector.rememberFailure(vod('mkv'), 'html5')).resolves.toBeUndefined();
    expect(selector.routes(vod('mkv'), profile, null)[0]).toEqual(
      external('copy-link', 'verified'),
    );
    await expect(selector.forgetFailure(vod('mkv'), 'html5')).resolves.toBeUndefined();
    expect(logger.entries.filter((e) => e.level === 'warn')).toEqual([
      {
        level: 'warn',
        message: 'routes: could not read the learned failures',
        fields: { code: 'UNKNOWN' },
      },
      {
        level: 'warn',
        message: 'routes: could not store a learned failure',
        fields: { code: 'UNKNOWN' },
      },
      {
        level: 'warn',
        message: 'routes: could not forget a learned failure',
        fields: { code: 'UNKNOWN' },
      },
    ]);
    const page = make('desktop-chromium');
    await expect(page.selector.load()).resolves.toBeUndefined();
    await page.selector.rememberFailure(vod('mkv'), 'html5');
    expect(page.selector.playability(film('201', 'mkv'))).toMatchObject({
      reason: 'failed-before',
    });
  });

  it('a memo from another dataVersion never applies: a data fix isn’t hidden by an old failure', async () => {
    const library = await openTestLibrary();
    const old = make('desktop-chromium', { db: library.db, dataVersion: 0 });
    await old.selector.rememberFailure(vod('mkv'), 'html5');
    const { selector } = make('desktop-chromium', { db: library.db });
    await selector.load();
    expect(selector.playability(film('201', 'mkv'))).toMatchObject({ verdict: 'plays' });
  });
});

describe('the controller with the RouteSelector', () => {
  const specs = createSpecs();
  afterEach(specs.verify);

  it('plays through the table’s routes; a format failure is remembered; the next film still tries html5, and its first frame forgets it', async () => {
    const library = await openTestLibrary();
    const desktop = make('desktop-chromium', { db: library.db });
    const spec = specs.open({
      deps: { routes: desktop.selector, profile: desktop.profile },
      externalKinds: ['copy-link'],
    });
    void spec.pc.play(vodContext(film('201', 'mkv')));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: html5('unknown') });
    spec.h.html5.engine.failLoad({ kind: 'format', mediaErrorCode: 4 });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'FORMAT_UNSUPPORTED' },
      external: ['copy-link'],
    });
    expect(await library.db.query(STORE)).toHaveLength(1);
    expect(desktop.selector.playability(film('202', 'mkv'))).toMatchObject({
      reason: 'failed-before',
    });
    // "Try here anyway": play() still tries the app's own route, behind the other app.
    void spec.pc.play(vodContext(film('202', 'mkv')));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: html5('unknown') });
    spec.h.html5.engine.firstFrame();
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing' });
    expect(await library.db.query(STORE)).toEqual([]);
    expect(desktop.selector.playability(film('203', 'mkv'))).toMatchObject({ verdict: 'plays' });
    for (const leak of LEAKS) expect(desktop.logger.text()).not.toContain(leak);
  });

  it('live on desktop goes to hls.js; with no in-app route left, FORMAT_UNSUPPORTED before any request', async () => {
    const desktop = make('desktop-chromium');
    const spec = specs.open({
      load: 'frame',
      deps: { routes: desktop.selector, profile: desktop.profile },
    });
    await spec.pc.play(vodContext(channel(1)));
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', route: hlsjs('unknown') });
    const bare = make('desktop-chromium', {
      says: NO_HLS_NO_MKV,
      engines: [factory('html5'), factory('hlsjs', false)],
    });
    const none = specs.open({
      load: 'frame',
      deps: { routes: bare.selector, profile: bare.profile },
    });
    await none.pc.play(vodContext(channel(1)));
    expect(none.pc.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'FORMAT_UNSUPPORTED' },
      external: ['copy-link'],
    });
    expect(none.h.meter.requestsSince(0)).toHaveLength(0);
  });
});
