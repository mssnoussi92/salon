// What Play has instead of a copy that this device is known not to play (US-71, OD-26; core's
// sources/cards/DESIGN.md §7): the profile's rules, with the codecs that a page's details name.
import type { AccountItem, TitleCard } from '@salon/core/app';
import { ANDROID_APP_CAPABILITY_TABLE, capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemKey,
} from '@salon/core/domain';
import { writable, type DeviceFamily } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { copyChoice, versionInstead } from './copy-choice.ts';

const accountId = accountIdFromBytes(new Array<number>(16).fill(1));
const other = accountIdFromBytes(new Array<number>(16).fill(2));
const libraryKey = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

const copy = (id: string, name: string, container: string, from = accountId): AccountItem => ({
  accountId: from,
  libraryKey,
  itemKey: itemKeyOf(libraryKey, 'movie', id),
  item: { kind: 'movie', id, name, title: 'Example Film', categoryIds: [], container },
  langHint: [],
});
const UHD = copy('1', 'Example Film 4K', 'mp4');
const HD = copy('2', 'Example Film', 'mp4');
const MKV = copy('3', 'Example Film HD', 'mkv');
const FRENCH = copy('4', 'FR - Example Film', 'mp4');
const ELSEWHERE = copy('5', 'Example Film', 'mp4', other);
const AV1 = { video: 'av1' };

function deps(family: DeviceFamily, known: ReadonlySet<ItemKey> = new Set()) {
  const engine = { name: 'chromium' as const, major: 120 };
  return {
    takingPart: writable([accountId, other]),
    languages: () => [],
    profile: family.startsWith('android-app')
      ? capabilityProfileFor({ family, engine }, ANDROID_APP_CAPABILITY_TABLE)
      : capabilityProfileFor({ family, engine }),
    engineMajor: engine.major,
    known,
  };
}

function instead(family: DeviceFamily, card: TitleCard, open: AccountItem, codecs = {}) {
  const from = deps(family);
  return versionInstead(from, copyChoice(from, undefined, card), card, open, codecs);
}

describe('versionInstead', () => {
  const card: TitleCard = { key: UHD.itemKey, sources: [UHD, ELSEWHERE, HD] };

  it('a codec that a rule says no to: the same account’s next version', () => {
    expect(instead('android-app-tv', card, UHD, AV1)).toBe(HD);
  });

  it('null when no rule says no: another codec, none known, or a device that has no such rule', () => {
    expect(instead('android-app-tv', card, UHD, { video: 'hevc' })).toBeNull();
    expect(instead('android-app-tv', card, UHD)).toBeNull();
    expect(instead('desktop-chromium', card, UHD, AV1)).toBeNull();
  });

  it('a warning about the sound alone isn’t a no', () => {
    expect(instead('android-app-tv', card, UHD, { audio: 'dts' })).toBeNull();
  });

  it('null without another version there: another account’s, or one in another language', () => {
    const alone: TitleCard = { key: UHD.itemKey, sources: [UHD, ELSEWHERE, FRENCH] };
    expect(instead('android-app-tv', alone, UHD, AV1)).toBeNull();
  });

  it('a container is enough, and a version that this device can’t play either is left out', () => {
    const two: TitleCard = {
      key: MKV.itemKey,
      sources: [MKV, copy('6', 'Example Film FHD', 'mkv'), HD],
    };
    expect(instead('ios-safari', two, MKV)).toBe(HD);
    const none: TitleCard = {
      key: MKV.itemKey,
      sources: [MKV, copy('6', 'Example Film FHD', 'mkv')],
    };
    expect(instead('ios-safari', none, MKV)).toBeNull();
  });

  it('a copy that has played here wins over the rule: its picture came, or it is the one begun last', () => {
    const from = deps('android-app-tv', new Set([UHD.itemKey]));
    const choice = copyChoice(from, undefined, card);
    expect(versionInstead(from, choice, card, UHD, AV1)).toBe(HD);
    expect(versionInstead(from, { ...choice, begun: HD }, card, UHD, AV1)).toBe(HD);
    expect(versionInstead(from, { ...choice, begun: UHD }, card, UHD, AV1)).toBeNull();
    const seen = { ...from, played: new Set([UHD.itemKey]) };
    const now = copyChoice(seen, undefined, card);
    expect(versionInstead(seen, now, card, UHD, AV1)).toBeNull();
    // Nor does the card's order put it last any more.
    expect(now.cannotPlay?.(UHD.item)).toBe(false);
  });

  it('once known, that copy is never the next one of another', () => {
    const from = deps('android-app-tv', new Set([UHD.itemKey]));
    const choice = copyChoice(from, undefined, card);
    expect(choice.cannotPlay?.(UHD.item)).toBe(true);
    expect(choice.cannotPlay?.(HD.item)).toBe(false);
  });
});
