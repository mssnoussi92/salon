import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  MB,
  START_MAX_CATEGORY_BYTES,
  type CapabilityProfile,
  type CapabilityRule,
  type PlaybackRoute,
} from '../ports/capabilities.ts';
import { DEVICE_FAMILIES, type DeviceFamily } from '../ports/device.ts';
import type { ExternalKind } from '../ports/external.ts';
import type { PlaybackSource } from '../ports/source.ts';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { capabilityProfileFor, ruleMatches, selectRule, type MediaFacts } from './select.ts';

const TV: readonly DeviceFamily[] = [
  'lg-webos-browser',
  'lg-webos-app',
  'android-launcher',
  'android-tv-browser',
];
const IPHONE: readonly DeviceFamily[] = ['ios-safari', 'ios-standalone'];
const DESKTOP: readonly DeviceFamily[] = ['desktop-chromium', 'desktop-firefox', 'desktop-safari'];
/** An Android phone or tablet (OD-13). */
const PHONE: readonly DeviceFamily[] = ['android-browser'];

/** The Android app's, with a table of their own (android-app.test.ts). */
const APP: readonly DeviceFamily[] = ['android-app-tv', 'android-app-touch'];

const profileOf = (family: DeviceFamily): CapabilityProfile =>
  capabilityProfileFor({ family, engine: { name: 'chromium', major: 120 } });

/** A route as a short string, so a table row reads like 03 §3.7. */
const show = (route: PlaybackRoute): string =>
  route.via === 'external'
    ? `${route.external}:${route.confidence}`
    : `${route.engine ?? route.via}:${route.confidence}`;

const allRules = CAPABILITY_TABLE.profiles.flatMap((p) => p.rules.map((rule) => ({ p, rule })));
const names = (when: CapabilityRule['when']): readonly string[] => [
  ...(when.container ?? []),
  ...(when.video ?? []),
  ...(when.audio ?? []),
];
const isCodecRule = (rule: CapabilityRule): boolean =>
  rule.when.video !== undefined || rule.when.audio !== undefined;

describe('the capability table v2 (PLT-03, OD-08 defaults; PLT-03b, OD-13)', () => {
  it('type-checks against the frozen CapabilityTable and is dataVersion 2 (OD-13)', () => {
    expectTypeOf(CAPABILITY_TABLE.profiles).toEqualTypeOf<readonly CapabilityProfile[]>();
    expect(CAPABILITY_TABLE.dataVersion).toBe(2);
  });

  it('has exactly one profile per device family of the web version, named after it', () => {
    const families = CAPABILITY_TABLE.profiles.map((p) => p.match.family);
    expect([...families, ...APP].sort()).toEqual([...DEVICE_FAMILIES].sort());
    for (const p of CAPABILITY_TABLE.profiles) expect(p.id).toBe(p.match.family);
  });

  it.each([
    // OD-13: the TVs from OD-08's 4 MB to 12 MB; a phone or a tablet takes the desktop's 32 MB.
    ...TV.map((family) => [family, 12 * MB] as const),
    ...IPHONE.map((family) => [family, 12 * MB] as const),
    ...PHONE.map((family) => [family, 32 * MB] as const),
    ...DESKTOP.map((family) => [family, 32 * MB] as const),
  ])(
    '%s: maxCategoryBytes %i (GA-9), the worker, no cache budget or muted start',
    (family, max) => {
      const p = profileOf(family);
      expect(p.limits.maxCategoryBytes).toBe(max);
      expect(p.dataRuntime).toBe('worker');
      // Absent = 50 MB and false (OD-08; ports/capabilities.ts).
      expect(p.limits.cacheBudgetBytes).toBeUndefined();
      expect(p.startsMuted).toBeUndefined();
    },
  );

  it('lists every family above by its limit, so a new family needs a limit here', () => {
    const all = [...TV, ...IPHONE, ...PHONE, ...DESKTOP, ...APP];
    expect(all.sort()).toEqual([...DEVICE_FAMILIES].sort());
  });

  it('never goes below the guard’s fallback (OD-08’s starting TV limit) on any profile', () => {
    // The worker's malformed boot and a provider composed without a limit take
    // START_MAX_CATEGORY_BYTES.tv: it must stay the most careful value.
    for (const p of CAPABILITY_TABLE.profiles) {
      expect(p.limits.maxCategoryBytes, p.id).toBeGreaterThanOrEqual(START_MAX_CATEGORY_BYTES.tv);
    }
  });

  it('gives an Android phone or tablet exactly the rules a TV’s Android browser has (OD-13)', () => {
    expect(profileOf('android-browser').rules).toEqual(profileOf('android-tv-browser').rules);
  });

  it('matches the LG rows from the Chromium 79 floor, every other row on its family alone', () => {
    for (const p of CAPABILITY_TABLE.profiles) {
      const lg = p.match.family === 'lg-webos-browser' || p.match.family === 'lg-webos-app';
      expect(p.match).toEqual(lg ? { family: p.id, minEngine: 79 } : { family: p.id });
    }
  });

  it('starts every profile with the live rule and ends it with a catch-all without a badge', () => {
    for (const p of CAPABILITY_TABLE.profiles) {
      expect(p.rules[0]?.when).toEqual({ mode: 'live' });
      const last = p.rules[p.rules.length - 1];
      // US-28 AC3: an unknown capability shows no badge.
      expect(last?.when).toEqual({});
      expect(last?.badge).toBeUndefined();
    }
  });

  it('puts the codec rules before the container rules (the first matching rule wins)', () => {
    for (const p of CAPABILITY_TABLE.profiles) {
      const codec = p.rules.map(isCodecRule);
      const lastCodec = codec.lastIndexOf(true);
      const firstContainer = p.rules.findIndex((r) => r.when.container !== undefined);
      expect(lastCodec, p.id).toBeGreaterThan(0);
      expect(lastCodec, p.id).toBeLessThan(firstContainer);
    }
  });

  it('keeps a route in every rule: badges never block anything (US-28 AC4)', () => {
    for (const { p, rule } of allRules) expect(rule.routes.length, p.id).toBeGreaterThan(0);
  });

  it('writes containers and codecs in lower case, as selectRule compares them', () => {
    for (const { rule } of allRules) {
      for (const name of names(rule.when)) expect(name).toBe(name.toLowerCase());
    }
  });

  it('marks nothing verified on a device: only copy-link, the app’s own field (ADR-0005 §4)', () => {
    for (const { p, rule } of allRules) {
      for (const route of rule.routes) {
        const copyLink = route.via === 'external' && route.external === 'copy-link';
        expect(route.confidence === 'verified', `${p.id} ${show(route)}`).toBe(copyLink);
      }
    }
  });

  it.each<[DeviceFamily, readonly ExternalKind[]]>([
    ['lg-webos-browser', []],
    ['lg-webos-app', []],
    ['android-launcher', ['launcher-bridge']],
    ['android-tv-browser', ['android-intent']],
    ['android-browser', ['android-intent']],
    ['ios-safari', ['vlc-ios']],
    ['ios-standalone', ['vlc-ios']],
    ['desktop-chromium', ['copy-link']],
    ['desktop-firefox', ['copy-link']],
    ['desktop-safari', ['copy-link']],
  ])('%s hands streams only to %j (US-45; "Empty on LG")', (family, kinds) => {
    const used = new Set<string>();
    for (const rule of profileOf(family).rules) {
      for (const route of rule.routes) if (route.via === 'external') used.add(route.external);
    }
    expect([...used]).toEqual(kinds);
  });

  it('never routes through the relay in v1 (Later)', () => {
    for (const { rule } of allRules) expect(rule.routes.some((r) => r.via === 'relay')).toBe(false);
  });

  it('never matches a codec rule for an item whose codecs are not filled (G0-8)', () => {
    for (const { p, rule } of allRules.filter(({ rule }) => isCodecRule(rule))) {
      for (const container of ['mp4', 'mkv', 'avi', 'ts']) {
        expect(ruleMatches(rule, { mode: 'vod', container }, 79), p.id).toBe(false);
      }
    }
  });
});

type Case = readonly [
  family: DeviceFamily,
  media: MediaFacts,
  engine: number,
  routes: readonly string[],
  badge: CapabilityRule['badge'],
];

const live = (container = 'm3u8'): MediaFacts => ({ mode: 'live', container });
/** A film; codecs only where the detail filled them (G0-8). */
const vod = (container: string, video?: string, audio?: string): MediaFacts => {
  if (video === undefined && audio === undefined) return { mode: 'vod', container };
  const codecs = {
    ...(video === undefined ? {} : { video }),
    ...(audio === undefined ? {} : { audio }),
  };
  return { mode: 'vod', container, codecs };
};

describe('selectRule on the v1 data: the first matching rule wins (03 §3.7)', () => {
  it.each<Case>([
    // The LG browser: native <video>, nothing verified, no external player.
    ['lg-webos-browser', live(), 79, ['html5:expected'], undefined],
    ['lg-webos-browser', vod('mp4', 'h264', 'aac'), 79, ['html5:expected'], undefined],
    ['lg-webos-browser', vod('MP4'), 79, ['html5:expected'], undefined],
    ['lg-webos-browser', vod('mkv'), 79, ['html5:unknown'], undefined],
    // US-28 AC2: DTS on webOS 22 (Chromium 87) or older; a codec rule beats the mp4 rule.
    ['lg-webos-browser', vod('mp4', 'h264', 'dts'), 87, ['html5:unknown'], 'format-unsupported'],
    ['lg-webos-browser', vod('mkv', 'hevc', 'DTS'), 79, ['html5:unknown'], 'format-unsupported'],
    ['lg-webos-browser', vod('mkv', 'h264', 'dts'), 94, ['html5:unknown'], undefined],
    // The CHiQ launcher: hls.js for live, the launcher bridge second (OD-08).
    ['android-launcher', live('ts'), 120, ['hlsjs:unknown', 'launcher-bridge:unknown'], undefined],
    ['android-launcher', vod('mp4'), 120, ['html5:expected', 'launcher-bridge:unknown'], undefined],
    ['android-launcher', vod('mkv'), 120, ['html5:unknown', 'launcher-bridge:unknown'], undefined],
    [
      'android-launcher',
      vod('avi'),
      120,
      ['launcher-bridge:unknown', 'html5:unknown'],
      'plays-in-external',
    ],
    [
      'android-launcher',
      vod('mp4', 'h264', 'dts'),
      120,
      ['launcher-bridge:unknown', 'html5:unknown'],
      'plays-in-external',
    ],
    [
      'android-tv-browser',
      vod('ts'),
      120,
      ['android-intent:unknown', 'html5:unknown'],
      'plays-in-external',
    ],
    // An Android phone or tablet (OD-13): the same routes as a TV's Android browser.
    ['android-browser', live(), 131, ['hlsjs:unknown', 'android-intent:unknown'], undefined],
    ['android-browser', vod('mp4'), 131, ['html5:expected', 'android-intent:unknown'], undefined],
    ['android-browser', vod('mkv'), 131, ['html5:unknown', 'android-intent:unknown'], undefined],
    [
      'android-browser',
      vod('avi'),
      131,
      ['android-intent:unknown', 'html5:unknown'],
      'plays-in-external',
    ],
    [
      'android-browser',
      vod('mp4', 'h264', 'dts'),
      131,
      ['android-intent:unknown', 'html5:unknown'],
      'plays-in-external',
    ],
    // The iPhone: native HLS and MP4, VLC first for MKV (US-28 AC1, US-45 AC1).
    ['ios-standalone', live(), 16, ['html5:expected'], undefined],
    ['ios-safari', vod('mp4', 'h264', 'aac'), 17, ['html5:expected'], undefined],
    ['ios-standalone', vod('mkv'), 16, ['vlc-ios:expected', 'html5:unknown'], 'plays-in-external'],
    [
      'ios-safari',
      vod('mp4', 'h264', 'dts'),
      17,
      ['vlc-ios:expected', 'html5:unknown'],
      'plays-in-external',
    ],
    ['ios-safari', vod('flv'), 17, ['html5:unknown', 'vlc-ios:expected'], undefined],
    // Desktop: hls.js then copy-link for live; "Likely no sound: AC-3" (US-28 AC2).
    ['desktop-chromium', live(), 131, ['hlsjs:unknown', 'copy-link:verified'], undefined],
    [
      'desktop-chromium',
      vod('mp4', 'h264', 'eac3'),
      131,
      ['html5:expected', 'copy-link:verified'],
      'no-sound-likely',
    ],
    [
      'desktop-chromium',
      vod('mkv', undefined, 'ac3'),
      131,
      ['html5:expected', 'copy-link:verified'],
      'no-sound-likely',
    ],
    ['desktop-chromium', vod('mkv'), 131, ['html5:unknown', 'copy-link:verified'], undefined],
    [
      'desktop-firefox',
      vod('avi'),
      128,
      ['copy-link:verified', 'html5:unknown'],
      'plays-in-external',
    ],
    [
      'desktop-firefox',
      vod('mkv', 'h264', 'dts'),
      128,
      ['html5:unknown', 'copy-link:verified'],
      'format-unsupported',
    ],
    ['desktop-safari', live(), 17, ['html5:expected', 'copy-link:verified'], undefined],
    // Safari decodes AC-3: the container decides.
    [
      'desktop-safari',
      vod('mp4', 'h264', 'ac3'),
      17,
      ['html5:expected', 'copy-link:verified'],
      undefined,
    ],
    [
      'desktop-safari',
      vod('mkv'),
      17,
      ['copy-link:verified', 'html5:unknown'],
      'plays-in-external',
    ],
  ])('%s, %j, engine %i → %j, badge %s', (family, media, engine, routes, badge) => {
    const rule = selectRule(profileOf(family), media, engine);
    expect(rule?.routes.map(show)).toEqual(routes);
    expect(rule?.badge).toBe(badge);
  });

  it('takes a PlaybackSource as it is, without reading its URL', () => {
    const source: PlaybackSource = {
      url: 'http://provider.example:8080/movie/USER/PASS/1.mkv',
      mode: 'vod',
      container: 'mkv',
      codecs: { video: 'h264', audio: 'ac3' },
    };
    expect(selectRule(profileOf('desktop-chromium'), source, 131)?.badge).toBe('no-sound-likely');
  });
});
