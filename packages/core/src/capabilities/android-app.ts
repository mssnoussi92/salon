// The Android app's own rows (AND-01; ADR-0021 §4, §6): the formats and the keys of `android-app-tv`
// and `android-app-touch`. DATA, of the shapes of CAPABILITY_TABLE and KEY_MAP_TABLE, and apart from
// them: the web version never has these families, so it doesn't download their rows. The app's
// composition root (AND-03) gives these tables to `capabilityProfileFor` and `keyMapFor`.
//
// STARTING VALUES. Nothing here is `verified`: AND-04 has the player, and the owner's test the last
// word. Which codecs a device decodes is the device's own to say (`hello.ok`, ports/native.ts); a row
// below holds what is known of the kind of device before that. AND-00 measured one TV (docs/qa/
// and-00-results.md §5): H.264, HEVC, VP9 and MPEG-2 in hardware, AC-3 and E-AC-3 by its own word, no
// DTS, no AV1. Phones: UNVERIFIED.
//
// The tables by profile ID have no row for the two, and their answer for an unknown one is the right
// start: the app draws the subtitles that are inside an MKV (`subtitleGapsFor`: no gap, UNVERIFIED);
// it offers no subtitle file until AND-05b says who draws it (`subtitleFilesFor`: no); and it says
// itself that a film has its sound alone (`player.error`, so `tellsPictureSize`: no).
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
import type { BackDeliveries, KeyMapTable } from '../ports/input.ts';
import { ANDROID_TV_KEYS } from './key-maps.ts';

const media3 = (confidence: RouteConfidence): PlaybackRoute => ({
  via: 'direct',
  engine: 'media3',
  confidence,
});
/** The way out (ADR-0021 §4): an Android intent, which the app sends (`app.openExternal`). */
const ANOTHER_APP: PlaybackRoute = {
  via: 'external',
  external: 'android-intent',
  confidence: 'unknown',
};

const LIVE: CapabilityRule = { when: { mode: 'live' }, routes: [media3('expected'), ANOTHER_APP] };
/** The picture plays. Another track of the same film comes first, when it has one (ADR-0021 §4). */
const DTS: CapabilityRule = {
  when: { audio: ['dts'] },
  routes: [media3('unknown'), ANOTHER_APP],
  badge: 'no-sound-likely',
};
/** Media3 reads the file; its picture is often MPEG-4 of an old kind, which the device may lack. */
const AVI: CapabilityRule = {
  when: { container: ['avi'] },
  routes: [media3('unknown'), ANOTHER_APP],
};
const REST: CapabilityRule = { when: {}, routes: [media3('expected'), ANOTHER_APP] };

const TV_RULES: readonly CapabilityRule[] = [
  LIVE,
  {
    when: { video: ['av1'] },
    routes: [media3('unknown'), ANOTHER_APP],
    badge: 'format-unsupported',
  },
  DTS,
  AVI,
  REST,
];
const TOUCH_RULES: readonly CapabilityRule[] = [LIVE, DTS, AVI, REST];

const profile = (
  id: 'android-app-tv' | 'android-app-touch',
  maxCategoryBytes: number,
  rules: readonly CapabilityRule[],
): CapabilityProfile => ({
  id,
  match: { family: id },
  limits: { maxCategoryBytes },
  dataRuntime: START_DATA_RUNTIME,
  rules,
});

export const ANDROID_APP_CAPABILITY_TABLE: CapabilityTable = {
  dataVersion: 1,
  profiles: [
    // OD-13's limit for a TV; memory is the tight one there (ADR-0021 §1.5).
    profile('android-app-tv', 12 * MB, TV_RULES),
    // As an Android phone's browser (OD-13).
    profile('android-app-touch', START_MAX_CATEGORY_BYTES.desktop, TOUCH_RULES),
  ],
};

/** By the app's `back` message only: no history trap, and no key mapped to it (ADR-0021 §6). */
const APP_BACK: BackDeliveries = ['native-event'];

export const ANDROID_APP_KEY_MAP_TABLE: KeyMapTable = {
  dataVersion: 1,
  profiles: [
    // For the keys the WebView gives the page; the others come as `key` messages, already actions.
    // Which are which is UNVERIFIED (AND-00 §5; the key test of US-52b).
    {
      id: 'android-app-tv',
      match: { family: 'android-app-tv' },
      keys: ANDROID_TV_KEYS,
      backDelivery: APP_BACK,
    },
    // A keyboard or a remote of its own: the same keys.
    {
      id: 'android-app-touch',
      match: { family: 'android-app-touch' },
      keys: ANDROID_TV_KEYS,
      backDelivery: APP_BACK,
    },
  ],
};
