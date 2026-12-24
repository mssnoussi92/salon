// The key-map profiles, v3 (PLT-03, PLT-03b, CHORE-BACK-19; 03 §3.4.6; ADR-0006 §1, §4; 05 §6.1). DATA, typed by
// the frozen `KeyMapTable` (ports/input.ts). The input normaliser (US-11b) turns raw keys into
// `InputAction`s through the profile `keyMapFor(device)` picks; a device result changes this file
// only, with a `dataVersion` bump and the evidence in the PR (07 §8.2).
//
// Lookup (actionForKey): by `KeyboardEvent.key`; if that misses, by `kc:<keyCode>`. `''` and
// `'Unidentified'` are never keys of a map (webOS often reports them; GT-4 saw `''` for 461), so the
// TV rows also list the codes of 05 §6.1. A key mapped to `back` counts only where the profile's
// `backDelivery` lists `keydown` (ports/input.ts, BackDeliveries).
//
// v1 held OD-08's starting values (decisions-log OD-08): no G0a device session ran, so every row is
// "OD-08 default; revisit after the owner's device test". The key codes are those of 05 §6.1 (LG
// documentation and research §3.1); the CHiQ's `event.key` names are UNVERIFIED (G0-2). Keys 05 §6.1
// lists without an `InputAction` (Info, next and previous track) are left out (PR open question).
// v2 (OD-13) adds the `android-browser` family (an Android phone or tablet) with the keys and the
// Back delivery it had as `android-tv-browser`: nothing changes for it but the profile's name.
// v3 (CHORE-BACK-19): `android-launcher` takes `Escape` as Back, which the app on the TV sends.
import type { DeviceFamily } from '../ports/device.ts';
import {
  START_BACK_DELIVERY,
  type BackDeliveries,
  type InputAction,
  type KeyMapProfile,
  type KeyMapTable,
} from '../ports/input.ts';

type Keys = Readonly<Record<string, InputAction>>;

const ARROWS_AND_OK: Keys = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'ok',
};

const MEDIA: Keys = {
  MediaPlay: 'play',
  MediaPause: 'pause',
  MediaPlayPause: 'playPause',
  MediaStop: 'stop',
};

const MEDIA_SEEK: Keys = { MediaFastForward: 'fastForward', MediaRewind: 'rewind' };

const COLOURS: Keys = {
  ColorF0Red: 'red',
  ColorF1Green: 'green',
  ColorF2Yellow: 'yellow',
  ColorF3Blue: 'blue',
};

const DIGITS: Keys = {
  '0': 'digit0',
  '1': 'digit1',
  '2': 'digit2',
  '3': 'digit3',
  '4': 'digit4',
  '5': 'digit5',
  '6': 'digit6',
  '7': 'digit7',
  '8': 'digit8',
  '9': 'digit9',
};

/**
 * The LG remote (05 §6.1): Back is key 461; CH± and the digits are not delivered to apps. The codes
 * catch keys webOS reports as `''` or `'Unidentified'`; the names catch the same keys if it doesn't.
 * OD-08 default; revisit after the owner's device test (G0-1, GA-3: what the LG browser sends is
 * UNVERIFIED; GT-4 shows Chromium 79 delivers keyCode 461 through CDP).
 */
const LG_KEYS: Keys = {
  ...ARROWS_AND_OK,
  ...MEDIA,
  ...MEDIA_SEEK,
  ...COLOURS,
  'kc:38': 'up',
  'kc:40': 'down',
  'kc:37': 'left',
  'kc:39': 'right',
  'kc:13': 'ok',
  'kc:461': 'back',
  'kc:415': 'play',
  'kc:19': 'pause',
  'kc:413': 'stop',
  'kc:417': 'fastForward',
  'kc:412': 'rewind',
  'kc:403': 'red',
  'kc:404': 'green',
  'kc:405': 'yellow',
  'kc:406': 'blue',
};

/**
 * An Android TV remote through a Chromium WebView or browser (05 §6.1, the CHiQ column). Back is not
 * a key here: the launcher bridges it (`native-event`), a browser turns it into a history step.
 * OD-08 default; revisit after the owner's device test (G0-2: the names are UNVERIFIED).
 */
const ANDROID_TV_KEYS: Keys = {
  ...ARROWS_AND_OK,
  ...MEDIA,
  ...MEDIA_SEEK,
  ...COLOURS,
  ...DIGITS,
  ChannelUp: 'channelUp',
  ChannelDown: 'channelDown',
};

/**
 * In an Android app of ours the WebView never gets the Back key. The app sends it as Escape: a step
 * back in the history, as a browser does, was lost in the player on the owner's TV (CHORE-BACK-19).
 */
const LAUNCHER_KEYS: Keys = { ...ANDROID_TV_KEYS, Escape: 'back' };

/**
 * The desktop keyboard (05 §5.7, §6.1). Escape and Backspace are Back; the normaliser ignores
 * Backspace, Space and the digits inside a text field (US-11b). Space is play/pause: unconsumed, it
 * keeps its default and activates the focused button. PageUp and PageDown are CH±. OD-08 default;
 * revisit after the owner's device test.
 */
const DESKTOP_KEYS: Keys = {
  ...ARROWS_AND_OK,
  ...MEDIA,
  ...DIGITS,
  Escape: 'back',
  Backspace: 'back',
  ' ': 'playPause',
  PageUp: 'channelUp',
  PageDown: 'channelDown',
};

/**
 * The iPhone has no keys (05 §6.1): Back is the on-screen ‹ Back button and the history step of the
 * edge swipe (UNVERIFIED for a Home Screen app, G0-3). OD-08 default; revisit after the owner's test.
 */
const NO_KEYS: Keys = {};

/**
 * The CHiQ launcher bridges Back as a `salonhost` event and the WebView may add a history step
 * (ports/launcher.ts). OD-08 default; revisit after the owner's device test (G0-2, GA-3, UV-6).
 */
const LAUNCHER_BACK: BackDeliveries = ['native-event', 'keydown', 'popstate'];

const keyMap = (
  family: DeviceFamily,
  keys: Keys,
  backDelivery: BackDeliveries,
  minEngine?: number,
): KeyMapProfile => ({
  id: family,
  match: minEngine === undefined ? { family } : { family, minEngine },
  keys,
  backDelivery,
});

/**
 * v2: one profile per device family, so every family finds one (keyMapFor). `START_BACK_DELIVERY` is
 * `['popstate', 'keydown']`: the history trap plus the keys mapped to `back` (OD-08). Every value is
 * an OD-08 default; revisit after the owner's device test.
 */
export const KEY_MAP_TABLE: KeyMapTable = {
  dataVersion: 3,
  profiles: [
    // The LG browser: popstate plus kc:461, from the Chromium 79 floor (D-7). A webOS version that
    // behaves differently gets its own row above this one (WOS-01).
    keyMap('lg-webos-browser', LG_KEYS, START_BACK_DELIVERY, 79),
    // The packaged LG app, only under D-9 (WOS-04).
    keyMap('lg-webos-app', LG_KEYS, START_BACK_DELIVERY, 79),
    // The CHiQ through the DIST-07 launcher; its tuning is PLT-01.
    keyMap('android-launcher', LAUNCHER_KEYS, LAUNCHER_BACK),
    keyMap('android-tv-browser', ANDROID_TV_KEYS, START_BACK_DELIVERY),
    // The Capacitor APK is Later (DIST-01): a placeholder until it has its own key bridge.
    keyMap('android-apk', ANDROID_TV_KEYS, START_BACK_DELIVERY),
    // An Android phone or tablet (OD-13): what it had as `android-tv-browser`.
    keyMap('android-browser', ANDROID_TV_KEYS, START_BACK_DELIVERY),
    keyMap('ios-safari', NO_KEYS, START_BACK_DELIVERY),
    keyMap('ios-standalone', NO_KEYS, START_BACK_DELIVERY),
    keyMap('desktop-chromium', DESKTOP_KEYS, START_BACK_DELIVERY),
    keyMap('desktop-firefox', DESKTOP_KEYS, START_BACK_DELIVERY),
    keyMap('desktop-safari', DESKTOP_KEYS, START_BACK_DELIVERY),
  ],
};
