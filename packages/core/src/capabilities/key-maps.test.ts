import { describe, expect, expectTypeOf, it } from 'vitest';
import { DEVICE_FAMILIES, type DeviceFamily } from '../ports/device.ts';
import {
  BACK_DELIVERIES,
  INPUT_ACTIONS,
  START_BACK_DELIVERY,
  type InputAction,
  type KeyMapProfile,
} from '../ports/input.ts';
import { KEY_MAP_TABLE } from './key-maps.ts';
import { actionForKey, keyMapFor, type KeyFacts } from './select.ts';

const mapOf = (family: DeviceFamily, major = 120): KeyMapProfile =>
  keyMapFor({ family, engine: { name: 'chromium', major } });

describe('the key-map profiles v3 (PLT-03, OD-08 defaults; PLT-03b, OD-13; CHORE-BACK-19)', () => {
  it('type-checks against the frozen KeyMapTable and is dataVersion 3 (CHORE-BACK-19)', () => {
    expectTypeOf(KEY_MAP_TABLE.profiles).toEqualTypeOf<readonly KeyMapProfile[]>();
    expect(KEY_MAP_TABLE.dataVersion).toBe(3);
  });

  it('gives an Android phone or tablet the keys and Back a TV’s Android browser has (OD-13)', () => {
    const phone = mapOf('android-browser');
    const tv = mapOf('android-tv-browser');
    expect(phone.keys).toEqual(tv.keys);
    expect(phone.backDelivery).toEqual(tv.backDelivery);
  });

  it('has exactly one profile per device family of the web version, named after it', () => {
    const families = KEY_MAP_TABLE.profiles.map((p) => p.match.family);
    // The Android app's two have a table of their own (android-app.test.ts).
    const app: readonly DeviceFamily[] = ['android-app-tv', 'android-app-touch'];
    expect([...families, ...app].sort()).toEqual([...DEVICE_FAMILIES].sort());
    for (const p of KEY_MAP_TABLE.profiles) expect(p.id).toBe(p.match.family);
  });

  it('never uses "" or "Unidentified" as a key; codes are kc:<positive integer>', () => {
    for (const p of KEY_MAP_TABLE.profiles) {
      for (const key of Object.keys(p.keys)) {
        expect(key, p.id).not.toBe('');
        expect(key, p.id).not.toBe('Unidentified');
      }
      const codes = Object.keys(p.keys).filter((key) => key.startsWith('kc:'));
      for (const code of codes) expect(code, p.id).toMatch(/^kc:[1-9]\d*$/);
    }
  });

  it('maps only to the closed set of actions', () => {
    for (const p of KEY_MAP_TABLE.profiles) {
      for (const action of Object.values(p.keys)) expect(INPUT_ACTIONS).toContain(action);
    }
  });

  it('lists each Back delivery once, and maps a key to back only where keydown is listed', () => {
    for (const p of KEY_MAP_TABLE.profiles) {
      expect(new Set(p.backDelivery).size, p.id).toBe(p.backDelivery.length);
      for (const way of p.backDelivery) expect(BACK_DELIVERIES).toContain(way);
    }
    const withBackKey = KEY_MAP_TABLE.profiles.filter((p) =>
      Object.values(p.keys).includes('back'),
    );
    expect(withBackKey.length).toBeGreaterThan(0);
    for (const p of withBackKey) expect(p.backDelivery, p.id).toContain('keydown');
  });

  it('LG: popstate plus kc:461, matched by family from the Chromium 79 floor (OD-08, GA-3)', () => {
    const lg = mapOf('lg-webos-browser', 79);
    expect(lg.match).toEqual({ family: 'lg-webos-browser', minEngine: 79 });
    expect(lg.backDelivery).toEqual(['popstate', 'keydown']);
    expect(lg.keys['kc:461']).toBe('back');
  });

  it('the CHiQ launcher takes Back from its bridge, from the Escape its app sends, and from the history step', () => {
    const launcher = mapOf('android-launcher');
    expect(launcher.backDelivery).toEqual(['native-event', 'keydown', 'popstate']);
    expect(Object.entries(launcher.keys).filter(([, key]) => key === 'back')).toEqual([
      ['Escape', 'back'],
    ]);
  });

  it('every other profile takes OD-08’s starting Back delivery', () => {
    for (const p of KEY_MAP_TABLE.profiles.filter((p) => p.id !== 'android-launcher')) {
      expect(p.backDelivery, p.id).toEqual(START_BACK_DELIVERY);
    }
  });
});

type KeyCase = readonly [DeviceFamily, KeyFacts, InputAction | undefined];
const k = (key: string, keyCode: number): KeyFacts => ({ key, keyCode });

describe('actionForKey on the v1 data: by key, then kc:<keyCode> (05 §6.1)', () => {
  it.each<KeyCase>([
    // The LG remote: webOS often reports '' or 'Unidentified' (GT-4 saw '' for 461).
    ['lg-webos-browser', k('', 461), 'back'],
    ['lg-webos-browser', k('Unidentified', 461), 'back'],
    ['lg-webos-browser', k('GoBack', 461), 'back'],
    ['lg-webos-browser', k('ArrowUp', 38), 'up'],
    ['lg-webos-browser', k('Unidentified', 40), 'down'],
    ['lg-webos-browser', k('', 37), 'left'],
    ['lg-webos-browser', k('ArrowRight', 39), 'right'],
    ['lg-webos-browser', k('Enter', 13), 'ok'],
    ['lg-webos-browser', k('', 415), 'play'],
    ['lg-webos-browser', k('', 19), 'pause'],
    ['lg-webos-browser', k('MediaStop', 413), 'stop'],
    ['lg-webos-browser', k('', 417), 'fastForward'],
    ['lg-webos-browser', k('', 412), 'rewind'],
    ['lg-webos-browser', k('', 403), 'red'],
    ['lg-webos-browser', k('', 406), 'blue'],
    // CH± and the digits are not delivered to apps on the LG.
    ['lg-webos-browser', k('5', 53), undefined],
    ['lg-webos-browser', k('Escape', 27), undefined],
    ['lg-webos-app', k('', 461), 'back'],
    // The CHiQ launcher (names UNVERIFIED, G0-2). Back comes from the bridge, or as the Escape its app sends.
    ['android-launcher', k('ArrowLeft', 37), 'left'],
    ['android-launcher', k('Escape', 27), 'back'],
    ['android-launcher', k('Enter', 13), 'ok'],
    ['android-launcher', k('ChannelUp', 166), 'channelUp'],
    ['android-launcher', k('ChannelDown', 167), 'channelDown'],
    ['android-launcher', k('5', 53), 'digit5'],
    ['android-launcher', k('ColorF0Red', 403), 'red'],
    ['android-launcher', k('MediaPlayPause', 179), 'playPause'],
    ['android-launcher', k('MediaRewind', 227), 'rewind'],
    ['android-launcher', k('', 461), undefined],
    ['android-launcher', k('GoBack', 4), undefined],
    ['android-tv-browser', k('MediaFastForward', 228), 'fastForward'],
    ['android-browser', k('MediaFastForward', 228), 'fastForward'],
    ['android-browser', k('Escape', 27), undefined],
    // Desktop (05 §5.7).
    ['desktop-chromium', k('Escape', 27), 'back'],
    ['desktop-firefox', k('Backspace', 8), 'back'],
    ['desktop-safari', k(' ', 32), 'playPause'],
    ['desktop-chromium', k('PageUp', 33), 'channelUp'],
    ['desktop-chromium', k('PageDown', 34), 'channelDown'],
    ['desktop-chromium', k('7', 55), 'digit7'],
    ['desktop-chromium', k('MediaPause', 19), 'pause'],
    ['desktop-chromium', k('Pause', 19), undefined],
    ['desktop-chromium', k('Tab', 9), undefined],
    // The iPhone has no keys.
    ['ios-safari', k('ArrowUp', 38), undefined],
    ['ios-standalone', k('Escape', 27), undefined],
  ])('%s: %j → %s', (family, event, action) => {
    expect(actionForKey(mapOf(family), event)).toBe(action);
  });
});
