// The capability table, v2 (PLT-03, PLT-03b; 03 §3.7; ADR-0005 §4, ADR-0004 §7, ADR-0008 §5). DATA,
// typed by the frozen `CapabilityTable` (ports/capabilities.ts): a device result changes this file
// only, with a `dataVersion` bump and the evidence in the PR (07 §8.2).
//
// v1 held OD-08's starting values (decisions-log OD-08; docs/09-gate0-results.md §4): no G0a device
// session ran, so every value below is "OD-08 default; revisit after the owner's device test", and
// every route on a device is `expected` or `unknown`. Only `copy-link` is `verified`: it is the app's
// own field with the link, not something a device has to play (03 §3.7).
// v2 is OD-13, the owner's first device report (decisions-log OD-13): an Android phone or tablet has
// its own profile (`android-browser`: the desktop's limit, the Android browser's rules), and the TV
// profiles' category limit goes from 4 MB to 12 MB. Nothing else changed.
//
// Each profile is read top to bottom and the first matching rule wins (selectRule):
//   1. live, first, so a live stream never reaches a codec or container rule;
//   2. codec rules, before the container rules: they match only codecs `get_vod_info` filled
//      (OD-08, G0-8), so an item without codecs falls through to its container;
//   3. container rules: the container is the baseline (G0-8);
//   4. the catch-all, with no badge: "Given the capability isn't known, then no badge is shown"
//      (US-28 AC3). It also takes MKV where the engine may play it (Chromium, the LG pipeline).
// Every badged rule keeps a route the user can try (US-28 AC4: badges never block anything).
// Codec and container names are lower case, as the provider's `get_vod_info` reports them (docs/09
// §2.6: h264, hevc, aac, ac3, eac3, dts); `selectRule` lower-cases what it is given.
// The relay is Later: its routes join this table when a server offers it, with a dataVersion bump.
import {
  MB,
  START_DATA_RUNTIME,
  START_MAX_CATEGORY_BYTES,
  type CapabilityProfile,
  type CapabilityRule,
  type CapabilityTable,
  type PlaybackRoute,
  type RouteConfidence,
} from '../ports/capabilities.ts';
import type { DeviceFamily } from '../ports/device.ts';
import type { ExternalKind } from '../ports/external.ts';

const html5 = (confidence: RouteConfidence): PlaybackRoute => ({
  via: 'direct',
  engine: 'html5',
  confidence,
});
const hlsjs = (confidence: RouteConfidence): PlaybackRoute => ({
  via: 'direct',
  engine: 'hlsjs',
  confidence,
});
const external = (kind: ExternalKind, confidence: RouteConfidence): PlaybackRoute => ({
  via: 'external',
  external: kind,
  confidence,
});
/** The desktop's external route (US-45 AC3): the link in a field to select, never the Clipboard API. */
const COPY_LINK = external('copy-link', 'verified');

/**
 * The limit is OD-13's (v2): TV profiles open a category up to 12 MB, not OD-08's 4 MB, so the
 * owner can try the large category on the LG and the CHiQ; if a TV freezes or reloads the page,
 * it comes down again (GA-9: the TV heap is UNVERIFIED). Revised here, as data: the port's
 * `START_MAX_CATEGORY_BYTES.tv` keeps OD-08's 4 MB, the guard's fallback where no profile is known
 * (the worker's malformed boot, a provider composed without a limit). The rest are OD-08
 * defaults; revisit after the owner's device test (GA-1, GA-5, GA-12).
 */
const TV = {
  limits: { maxCategoryBytes: 12 * MB },
  dataRuntime: START_DATA_RUNTIME,
};
/** OD-08 default; revisit after the owner's device test (GA-9, GA-1, GA-5, GA-12). */
const IPHONE = {
  limits: { maxCategoryBytes: START_MAX_CATEGORY_BYTES.iphone },
  dataRuntime: START_DATA_RUNTIME,
};
/** OD-08 default; revisit after the owner's device test (GA-9, GA-1). */
const DESKTOP = {
  limits: { maxCategoryBytes: START_MAX_CATEGORY_BYTES.desktop },
  dataRuntime: START_DATA_RUNTIME,
};
/**
 * An Android phone or tablet (OD-13): the desktop's limit, 32 MB (UNVERIFIED on the owner's phone
 * until the owner tries it); the worker, as every profile (OD-08, GA-1).
 */
const ANDROID_PHONE = {
  limits: { maxCategoryBytes: START_MAX_CATEGORY_BYTES.desktop },
  dataRuntime: START_DATA_RUNTIME,
};
// `cacheBudgetBytes` and `startsMuted` are absent on every profile: 50 MB and false (OD-08).

/**
 * The LG webOS browser. OD-08 default; revisit after the owner's device test (G0-1 did not run:
 * every route is `expected` or `unknown`, never `verified`, ADR-0005 §4). Native `<video>` for live
 * HLS and files (OD-08); no external player on the LG (ExternalPlayerPort: "Empty on LG").
 */
const LG_RULES: readonly CapabilityRule[] = [
  { when: { mode: 'live' }, routes: [html5('expected')] },
  // US-28 AC2: "DTS on LG webOS 22 or older" (webOS 22 is Chromium 87). UNVERIFIED.
  {
    when: { audio: ['dts'], maxEngine: 87 },
    routes: [html5('unknown')],
    badge: 'format-unsupported',
  },
  { when: { container: ['mp4', 'm4v', 'ts'] }, routes: [html5('expected')] },
  // MKV and AVI through the browser's `<video>`: UNVERIFIED (ADR-0005, G0-1), so `unknown`.
  { when: {}, routes: [html5('unknown')] },
];

/**
 * A Chromium WebView or browser on Android: no native HLS assumed, so hls.js for live (OD-08; the
 * CHiQ WebView UNVERIFIED, GT-3 did not run), and `external` as the second route: the launcher
 * bridge on the CHiQ (US-45 AC2), an `intent:` URL from a browser. Chromium plays no AVI or raw TS
 * file; MKV is left to the catch-all (UNVERIFIED). OD-08 default; revisit after the owner's test.
 */
const androidRules = (kind: ExternalKind): readonly CapabilityRule[] => [
  { when: { mode: 'live' }, routes: [hlsjs('unknown'), external(kind, 'unknown')] },
  {
    when: { audio: ['dts'] },
    routes: [external(kind, 'unknown'), html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: { container: ['mp4', 'm4v'] }, routes: [html5('expected'), external(kind, 'unknown')] },
  {
    when: { container: ['avi', 'ts'] },
    routes: [external(kind, 'unknown'), html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: {}, routes: [html5('unknown'), external(kind, 'unknown')] },
];

/**
 * iPhone Safari and the Home Screen app (iOS 16+). Native HLS and MP4; MKV, AVI and raw TS open in
 * VLC first, with "Try here anyway" second (US-28 AC1, US-45 AC1). G0-3 did not run, so nothing is
 * `verified` (VLC from a Home Screen app is UNVERIFIED). OD-08 default; revisit after the owner's
 * device test.
 */
const IOS_RULES: readonly CapabilityRule[] = [
  { when: { mode: 'live' }, routes: [html5('expected')] },
  {
    when: { audio: ['dts'] },
    routes: [external('vlc-ios', 'expected'), html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: { container: ['mp4', 'm4v'] }, routes: [html5('expected')] },
  {
    when: { container: ['mkv', 'avi', 'ts'] },
    routes: [external('vlc-ios', 'expected'), html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: {}, routes: [html5('unknown'), external('vlc-ios', 'expected')] },
];

/**
 * Desktop Chromium and Firefox: hls.js for live (it needs CORS on the stream chain: open on panels
 * B and D, unknown elsewhere, docs/09 G0-4), copy-link second (OD-08). "Likely no sound: AC-3"
 * (US-28 AC2). OD-08 default; revisit after the owner's test.
 */
const DESKTOP_MSE_RULES: readonly CapabilityRule[] = [
  { when: { mode: 'live' }, routes: [hlsjs('unknown'), COPY_LINK] },
  {
    when: { audio: ['ac3', 'eac3'] },
    routes: [html5('expected'), COPY_LINK],
    badge: 'no-sound-likely',
  },
  { when: { audio: ['dts'] }, routes: [html5('unknown'), COPY_LINK], badge: 'format-unsupported' },
  { when: { container: ['mp4', 'm4v'] }, routes: [html5('expected'), COPY_LINK] },
  {
    when: { container: ['avi', 'ts'] },
    routes: [COPY_LINK, html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: {}, routes: [html5('unknown'), COPY_LINK] },
];

/** Desktop Safari: native HLS for live; no MKV, AVI or raw TS. OD-08 default; revisit after the owner's test. */
const DESKTOP_SAFARI_RULES: readonly CapabilityRule[] = [
  { when: { mode: 'live' }, routes: [html5('expected'), COPY_LINK] },
  { when: { audio: ['dts'] }, routes: [html5('unknown'), COPY_LINK], badge: 'format-unsupported' },
  { when: { container: ['mp4', 'm4v'] }, routes: [html5('expected'), COPY_LINK] },
  {
    when: { container: ['mkv', 'avi', 'ts'] },
    routes: [COPY_LINK, html5('unknown')],
    badge: 'plays-in-external',
  },
  { when: {}, routes: [html5('unknown'), COPY_LINK] },
];

const profile = (
  family: DeviceFamily,
  base: Pick<CapabilityProfile, 'limits' | 'dataRuntime'>,
  rules: readonly CapabilityRule[],
  minEngine?: number,
): CapabilityProfile => ({
  id: family,
  match: minEngine === undefined ? { family } : { family, minEngine },
  limits: base.limits,
  dataRuntime: base.dataRuntime,
  rules,
});

/**
 * v2: one profile per device family, so every family finds one (capabilityProfileFor). Every value
 * is an OD-08 default, except OD-13's (the TV limit, `android-browser`); revisit after the owner's
 * device test.
 */
export const CAPABILITY_TABLE: CapabilityTable = {
  dataVersion: 2,
  profiles: [
    // The LG browser route (v0.1). Chromium 79 is the engine floor (D-7): a later webOS version gets
    // its own row above this one when a device shows a difference (WOS-01).
    profile('lg-webos-browser', TV, LG_RULES, 79),
    // The packaged LG app, only under D-9 (WOS-04): the same webOS media pipeline.
    profile('lg-webos-app', TV, LG_RULES, 79),
    // The CHiQ through the DIST-07 launcher (v0.1); its tuning is PLT-01.
    profile('android-launcher', TV, androidRules('launcher-bridge')),
    // A browser on an Android TV: the fallback route if the launcher fails a go criterion (OD-08).
    profile('android-tv-browser', TV, androidRules('android-intent')),
    // The Capacitor APK is Later (DIST-01): a placeholder until it has its own Media3 rows.
    profile('android-apk', TV, androidRules('android-intent')),
    // A browser on an Android phone or tablet (OD-13): the rules it had as `android-tv-browser`,
    // so its playback is unchanged; only the limit is its own.
    profile('android-browser', ANDROID_PHONE, androidRules('android-intent')),
    profile('ios-safari', IPHONE, IOS_RULES),
    profile('ios-standalone', IPHONE, IOS_RULES),
    profile('desktop-chromium', DESKTOP, DESKTOP_MSE_RULES),
    profile('desktop-firefox', DESKTOP, DESKTOP_MSE_RULES),
    profile('desktop-safari', DESKTOP, DESKTOP_SAFARI_RULES),
  ],
};
