import { describe, expect, it } from 'vitest';
import type { CapabilityProfile, CapabilityRule } from '../ports/capabilities.ts';
import type { DeviceFamily } from '../ports/device.ts';
import type { KeyMapProfile } from '../ports/input.ts';
import {
  actionForKey,
  capabilityProfileFor,
  keyMapFor,
  matchesDevice,
  ruledOut,
  ruleMatches,
  selectProfile,
  selectRule,
  type DeviceKey,
  type MediaFacts,
  type ProfileMatch,
} from './select.ts';

const device = (family: DeviceFamily, major: number): DeviceKey => ({
  family,
  engine: { name: 'chromium', major },
});

describe('matchesDevice: the family, then the engine range, both ends included', () => {
  it.each<[ProfileMatch, DeviceKey, boolean]>([
    [{ family: 'lg-webos-browser' }, device('lg-webos-browser', 1), true],
    [{ family: 'lg-webos-browser' }, device('lg-webos-app', 79), false],
    [{ family: 'lg-webos-browser', minEngine: 79 }, device('lg-webos-browser', 79), true],
    [{ family: 'lg-webos-browser', minEngine: 79 }, device('lg-webos-browser', 78), false],
    [{ family: 'lg-webos-browser', maxEngine: 87 }, device('lg-webos-browser', 87), true],
    [{ family: 'lg-webos-browser', maxEngine: 87 }, device('lg-webos-browser', 88), false],
    [
      { family: 'lg-webos-browser', minEngine: 79, maxEngine: 87 },
      device('lg-webos-browser', 80),
      true,
    ],
  ])('%j with %j → %s', (match, dev, expected) => {
    expect(matchesDevice(match, dev)).toBe(expected);
  });
});

describe('selectProfile: the first match wins; outside every range, the family’s last row', () => {
  const rows = [
    { id: 'lg-new', match: { family: 'lg-webos-browser', minEngine: 94 } },
    { id: 'lg-mid', match: { family: 'lg-webos-browser', minEngine: 79, maxEngine: 93 } },
    { id: 'lg-any-79', match: { family: 'lg-webos-browser', minEngine: 79 } },
    { id: 'desktop', match: { family: 'desktop-chromium' } },
  ] as const;

  it.each<[DeviceKey, string | undefined]>([
    [device('lg-webos-browser', 120), 'lg-new'],
    [device('lg-webos-browser', 94), 'lg-new'],
    [device('lg-webos-browser', 87), 'lg-mid'],
    [device('lg-webos-browser', 79), 'lg-mid'],
    [device('lg-webos-browser', 68), 'lg-any-79'],
    [device('desktop-chromium', 0), 'desktop'],
    [device('ios-safari', 17), undefined],
  ])('%j → %s', (dev, id) => {
    expect(selectProfile(rows, dev)?.id).toBe(id);
  });

  it('throws only when the table has no row for the family', () => {
    const lg = device('lg-webos-browser', 79);
    expect(() => capabilityProfileFor(lg, { dataVersion: 1, profiles: [] })).toThrow(
      'no capability profile for lg-webos-browser',
    );
    expect(() => keyMapFor(lg, { dataVersion: 1, profiles: [] })).toThrow(
      'no key map for lg-webos-browser',
    );
  });
});

describe('selectRule and ruleMatches: every field given must match', () => {
  const profile: CapabilityProfile = {
    id: 'test',
    match: { family: 'desktop-chromium' },
    limits: { maxCategoryBytes: 1 },
    dataRuntime: 'worker',
    rules: [
      { when: { mode: 'live', minEngine: 100 }, routes: [], badge: 'may-not-play' },
      { when: { video: ['hevc'] }, routes: [], badge: 'format-unsupported' },
      { when: { container: ['mp4'], audio: ['aac'] }, routes: [] },
    ],
  };
  const ids = (rule: CapabilityRule | undefined): number | undefined =>
    rule === undefined ? undefined : profile.rules.indexOf(rule);

  it.each<[string, Parameters<typeof selectRule>[1], number, number | undefined]>([
    ['live at the range', { mode: 'live', container: 'm3u8' }, 100, 0],
    ['live below the range', { mode: 'live', container: 'm3u8' }, 99, undefined],
    [
      'a filled codec, any case',
      { mode: 'vod', container: 'mkv', codecs: { video: 'HEVC' } },
      1,
      1,
    ],
    ['no codecs never match a codec rule', { mode: 'vod', container: 'mkv' }, 1, undefined],
    ['container and codec', { mode: 'vod', container: 'MP4', codecs: { audio: 'aac' } }, 1, 2],
    ['container without the codec', { mode: 'vod', container: 'mp4' }, 1, undefined],
    ['another codec', { mode: 'vod', container: 'mp4', codecs: { audio: 'ac3' } }, 1, undefined],
  ])('%s → rule %s', (_name, media, engine, index) => {
    expect(ids(selectRule(profile, media, engine))).toBe(index);
  });

  it('an empty `when` matches everything', () => {
    expect(ruleMatches({ when: {}, routes: [] }, { mode: 'vod', container: '' }, 0)).toBe(true);
  });
});

describe('ruledOut: the profile’s own rule says that this device doesn’t play it (CORE-20)', () => {
  const on = (family: DeviceFamily, media: Omit<MediaFacts, 'mode'>): boolean =>
    ruledOut(capabilityProfileFor(device(family, 120)), { mode: 'vod', ...media }, 120);

  it.each<[DeviceFamily, string, boolean]>([
    ['desktop-chromium', 'mp4', false],
    ['desktop-chromium', 'mkv', false],
    ['desktop-chromium', 'avi', true],
    ['android-browser', 'mkv', false],
    ['android-browser', 'avi', true],
    ['ios-safari', 'mkv', true],
    ['lg-webos-browser', 'avi', false],
    // A film opened from Home may name no container.
    ['desktop-chromium', '', false],
  ])('%s, %j: %s', (family, container, out) => {
    expect(on(family, { container })).toBe(out);
  });

  it('a codec that a page has read: its badge says it doesn’t play; a warning doesn’t rule it out', () => {
    expect(on('desktop-chromium', { container: 'mkv', codecs: { audio: 'dts' } })).toBe(true);
    expect(on('desktop-chromium', { container: 'mkv', codecs: { audio: 'ac3' } })).toBe(false);
  });

  it('a profile with no rule for it plays it nowhere', () => {
    const none = { ...capabilityProfileFor(device('desktop-chromium', 120)), rules: [] };
    expect(ruledOut(none, { mode: 'vod', container: 'mp4' }, 120)).toBe(true);
  });
});

describe('actionForKey: by key, then kc:<keyCode>; Back only through a listed way', () => {
  const profile = (backDelivery: KeyMapProfile['backDelivery']): KeyMapProfile => ({
    id: 'test',
    match: { family: 'desktop-chromium' },
    keys: { Escape: 'back', Enter: 'ok', 'kc:13': 'menu', 'kc:461': 'back', 'kc:65': 'red' },
    backDelivery,
  });
  const keys = profile(['popstate', 'keydown']);

  it.each<[string, number, string | undefined]>([
    ['Enter', 13, 'ok'],
    ['', 13, 'menu'],
    ['Unidentified', 13, 'menu'],
    ['a', 65, 'red'],
    ['ArrowUp', 38, undefined],
    ['Escape', 27, 'back'],
    ['', 461, 'back'],
    // Names an object has by inheritance are never keys of a map.
    ['constructor', 0, undefined],
    ['__proto__', 0, undefined],
    ['toString', 0, undefined],
    ['hasOwnProperty', 0, undefined],
  ])('key %j, keyCode %i → %s', (key, keyCode, action) => {
    expect(actionForKey(keys, { key, keyCode })).toBe(action);
  });

  it('drops a key mapped to back where the profile does not take Back from keydown', () => {
    const noKeydown = profile(['native-event', 'popstate']);
    expect(actionForKey(noKeydown, { key: 'Escape', keyCode: 27 })).toBeUndefined();
    expect(actionForKey(noKeydown, { key: '', keyCode: 461 })).toBeUndefined();
    expect(actionForKey(noKeydown, { key: 'Enter', keyCode: 13 })).toBe('ok');
    expect(actionForKey(profile(['keydown']), { key: 'Escape', keyCode: 27 })).toBe('back');
  });
});
