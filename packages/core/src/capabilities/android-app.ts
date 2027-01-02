// The Android app's own rows (AND-01; ADR-0021 §4, §6): the formats and the keys of `android-app-tv`
// and `android-app-touch`. DATA, of the shapes of CAPABILITY_TABLE and KEY_MAP_TABLE, and apart from
// them: the web version never has these families, so it doesn't download their rows. The app's
// composition root (AND-03) gives these tables to `capabilityProfileFor` and `keyMapFor`.
//
// STARTING VALUES. Nothing here is `verified`: the owner's test has the last word. Which codecs a
// device decodes is the device's own to say (`hello.ok`, ports/native.ts), and `withDeviceFacts` puts
// its answer in the rows (AND-04); the table holds what is known of the kind of device before that.
// AND-00 measured one TV (docs/qa/and-00-results.md §5): H.264, HEVC, VP9 and MPEG-2 in hardware, AC-3
// and E-AC-3 by its own word, no DTS, no AV1. Phones: UNVERIFIED.
//
// The tables by profile ID have no row for the two, and their answer for an unknown one is the right
// start: the app draws the subtitles that are inside an MKV (`subtitleGapsFor`: no gap, UNVERIFIED);
// it offers no subtitle file until the app can draw it, with a later protocol (AND-05b; `subtitleFilesFor`:
// no); and it says itself that a film has its sound alone (`player.error`, so `tellsPictureSize`: no).
import {
  MB,
  START_DATA_RUNTIME,
  START_MAX_CATEGORY_BYTES,
  type BadgeCode,
  type CapabilityProfile,
  type CapabilityRule,
  type CapabilityTable,
  type PlaybackRoute,
  type RouteConfidence,
} from '../ports/capabilities.ts';
import type { BackDeliveries, KeyMapTable } from '../ports/input.ts';
import type { NativeFacts } from '../ports/native.ts';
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
/** Media3 reads the file; its picture is often MPEG-4 of an old kind, which the device may lack. */
const AVI: CapabilityRule = {
  when: { container: ['avi'] },
  routes: [media3('unknown'), ANOTHER_APP],
};
/** Files that Media3 has no reader for, whatever is in them. */
const UNREAD: CapabilityRule = {
  when: { container: ['wmv', 'asf', 'rm', 'rmvb'] },
  routes: [media3('unknown'), ANOTHER_APP],
  badge: 'format-unsupported',
};
const REST: CapabilityRule = { when: {}, routes: [media3('expected'), ANOTHER_APP] };

/** The rows of a device that can't draw `pictures` and can't play `sounds`. */
function rulesFor(
  pictures: readonly string[],
  sounds: readonly string[],
): readonly CapabilityRule[] {
  const without = (when: CapabilityRule['when'], badge: BadgeCode): CapabilityRule => ({
    when,
    routes: [media3('unknown'), ANOTHER_APP],
    badge,
  });
  return [
    LIVE,
    // Before the codecs: a file that can't be read is more than a sound that can't be heard.
    UNREAD,
    ...(pictures.length === 0 ? [] : [without({ video: pictures }, 'format-unsupported')]),
    // The picture plays. Another sound of the same film comes first, when it has one (ADR-0021 §4).
    ...(sounds.length === 0 ? [] : [without({ audio: sounds }, 'no-sound-likely')]),
    AVI,
    REST,
  ];
}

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
  // v2 (AND-04): the files without a reader, and the device's own word over the codecs.
  dataVersion: 2,
  profiles: [
    // OD-13's limit for a TV; memory is the tight one there (ADR-0021 §1.5).
    profile('android-app-tv', 12 * MB, rulesFor(['av1'], ['dts'])),
    // As an Android phone's browser (OD-13).
    profile('android-app-touch', START_MAX_CATEGORY_BYTES.desktop, rulesFor([], ['dts'])),
  ],
};

/**
 * The pictures that need a decoder in hardware, by the app's name for it, as `get_vod_info` names
 * them. Android's own software draws the first three on a phone, and is too slow for it on a TV
 * (UNVERIFIED); it has none for MPEG-2.
 */
const PICTURES: Readonly<Record<string, string>> = {
  hevc: 'hevc',
  vp9: 'vp9',
  av1: 'av1',
  mpeg2: 'mpeg2video',
};
/** The sounds that a device may lack: the app's names are the provider's. */
const SOUNDS = ['ac3', 'eac3', 'dts', 'truehd'] as const;

/**
 * The same profile with what this device says of itself. A sound counts when the device decodes it,
 * or when what it is plugged into takes it as it is. The film's own tracks have the last word at each
 * load (`player.tracks`, `player.error`): this is for the badges, and for which copy comes first.
 */
export function withDeviceFacts(
  profile: CapabilityProfile,
  { ui, decoders, outputs }: Pick<NativeFacts, 'ui' | 'decoders' | 'outputs'>,
): CapabilityProfile {
  const draws = new Set(decoders.video.map(({ codec }) => codec));
  const plays = new Set([...decoders.audio, ...outputs.audio]);
  const pictures = Object.entries(PICTURES)
    .filter(([codec]) => !draws.has(codec) && (ui === 'tv' || codec === 'mpeg2'))
    .map(([, name]) => name);
  return {
    ...profile,
    rules: rulesFor(
      pictures,
      SOUNDS.filter((codec) => !plays.has(codec)),
    ),
  };
}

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
