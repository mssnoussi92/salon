// The Android app's rows (AND-01, ADR-0021 §4, §6): Media3 first and another app as the way out, Back
// by the app's message only, and the web's tables without them.
import { describe, expect, it } from 'vitest';
import { MB, type PlaybackRoute } from '../ports/capabilities.ts';
import { DEVICE_FAMILIES } from '../ports/device.ts';
import { nativeDeviceFamily } from '../ports/native.ts';
import { ANDROID_APP_CAPABILITY_TABLE, ANDROID_APP_KEY_MAP_TABLE } from './android-app.ts';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { KEY_MAP_TABLE } from './key-maps.ts';
import { ruledOut } from './ruled-out.ts';
import { actionForKey, capabilityProfileFor, keyMapFor, selectRule } from './select.ts';
import { subtitleFilesFor } from './subtitle-files.ts';
import { subtitleGapsFor } from './subtitle-gaps.ts';

/** AND-02's floor (ADR-0021 §5). */
const WEBVIEW = 83;
const KINDS = ['tv', 'touch'] as const;
const deviceOf = (ui: (typeof KINDS)[number]) => ({
  family: nativeDeviceFamily(ui),
  engine: { name: 'chromium' as const, major: WEBVIEW },
});
const profileOf = (ui: (typeof KINDS)[number]) =>
  capabilityProfileFor(deviceOf(ui), ANDROID_APP_CAPABILITY_TABLE);
const wayOf = (route: PlaybackRoute | undefined): string =>
  route?.via === 'external' ? route.external : (route?.engine ?? 'none');

describe('the Android app’s two families', () => {
  it('each has its rows, and the web’s tables have none of them', () => {
    const families = KINDS.map((ui) => nativeDeviceFamily(ui));
    expect(families).toEqual(['android-app-tv', 'android-app-touch']);
    for (const family of families) expect(DEVICE_FAMILIES).toContain(family);
    for (const table of [ANDROID_APP_CAPABILITY_TABLE, ANDROID_APP_KEY_MAP_TABLE]) {
      expect(table.profiles.map(({ id }) => id)).toEqual(families);
      for (const { id, match } of table.profiles) expect(match).toEqual({ family: id });
    }
    for (const table of [CAPABILITY_TABLE, KEY_MAP_TABLE]) {
      for (const family of families) {
        expect(table.profiles.some(({ match }) => match.family === family)).toBe(false);
      }
    }
  });

  it('Media3 comes first and another app last, whatever the film; nothing is verified yet', () => {
    for (const ui of KINDS) {
      const { rules } = profileOf(ui);
      expect(rules[0]?.when).toEqual({ mode: 'live' });
      expect(rules[rules.length - 1]).toMatchObject({ when: {} });
      for (const { routes } of rules) {
        expect(routes.map(wayOf)).toEqual(['media3', 'android-intent']);
        for (const { confidence } of routes) expect(confidence).not.toBe('verified');
      }
    }
  });

  it('a film with a sound browsers don’t play has no warning, and DTS has one', () => {
    for (const ui of KINDS) {
      const badge = (audio: string) =>
        selectRule(profileOf(ui), { mode: 'vod', container: 'mkv', codecs: { audio } }, WEBVIEW)
          ?.badge;
      expect(badge('ac3')).toBeUndefined();
      expect(badge('eac3')).toBeUndefined();
      expect(badge('dts')).toBe('no-sound-likely');
    }
  });

  it('AV1 is ruled out on the TV only, so another copy of the film comes first there', () => {
    const av1 = { mode: 'vod', container: 'mkv', codecs: { video: 'av1' } } as const;
    expect(ruledOut(profileOf('tv'), av1, WEBVIEW)).toBe(true);
    expect(ruledOut(profileOf('touch'), av1, WEBVIEW)).toBe(false);
    const hevc = { mode: 'vod', container: 'mkv', codecs: { video: 'hevc' } } as const;
    expect(ruledOut(profileOf('tv'), hevc, WEBVIEW)).toBe(false);
  });

  it('a category opens up to a TV’s limit, and to a phone’s', () => {
    expect(profileOf('tv').limits.maxCategoryBytes).toBe(12 * MB);
    expect(profileOf('touch').limits.maxCategoryBytes).toBe(32 * MB);
  });

  it('Back is the app’s message: no history step, and no key', () => {
    for (const ui of KINDS) {
      const map = keyMapFor(deviceOf(ui), ANDROID_APP_KEY_MAP_TABLE);
      expect(map.backDelivery).toEqual(['native-event']);
      expect(Object.values(map.keys)).not.toContain('back');
      expect(actionForKey(map, { key: 'Escape', keyCode: 27 })).toBeUndefined();
      expect(actionForKey(map, { key: 'ArrowDown', keyCode: 40 })).toBe('down');
      expect(actionForKey(map, { key: 'ChannelUp', keyCode: 166 })).toBe('channelUp');
    }
  });

  it('subtitles inside an MKV show, and no file of subtitles is offered', () => {
    for (const ui of KINDS) {
      const { id } = profileOf(ui);
      expect(subtitleGapsFor(id)).toEqual([]);
      expect(subtitleFilesFor(id, { uiModeHint: ui })).toBe(false);
    }
  });
});
