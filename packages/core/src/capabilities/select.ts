// Pure first-match selection over the v1 data (PLT-03; 03 §3.4.6, §3.7; ADR-0005 §4, ADR-0006 §1).
// No DOM, no state: the platform calls them with what it read from the device. The RouteSelector
// (US-43) builds on `selectRule`: it adds the `canPlayType` refinement, the learned failures
// (`CapabilityMemo`) and the prerequisites (no hls.js without MSE).
import type { CapabilityProfile, CapabilityRule, CapabilityTable } from '../ports/capabilities.ts';
import type { DeviceInfo } from '../ports/device.ts';
import type { InputAction, KeyMapProfile, KeyMapTable } from '../ports/input.ts';
import type { PlaybackSource } from '../ports/source.ts';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { KEY_MAP_TABLE } from './key-maps.ts';

/** What a profile is matched on: `CapabilityProfile.match` and `KeyMapProfile.match` share it. */
export type ProfileMatch = CapabilityProfile['match'];
/** The part of `DeviceInfo` a profile is matched against. */
export type DeviceKey = Pick<DeviceInfo, 'family' | 'engine'>;

const inRange = (major: number, min: number | undefined, max: number | undefined): boolean =>
  (min === undefined || major >= min) && (max === undefined || major <= max);

/** The family is the same and the engine's major version is inside the range (both ends included). */
export function matchesDevice(match: ProfileMatch, device: DeviceKey): boolean {
  return (
    match.family === device.family && inRange(device.engine.major, match.minEngine, match.maxEngine)
  );
}

/**
 * The first profile whose `match` fits the device. A device outside every engine range of its
 * family (an LG below the Chromium 79 floor) gets the family's last row, the broadest by the
 * table's order: the build's floor (D-7) decides whether the app runs there, not this data, and
 * the device still needs its keys and limits. Undefined only when the family has no row at all.
 */
export function selectProfile<T extends { readonly match: ProfileMatch }>(
  profiles: readonly T[],
  device: DeviceKey,
): T | undefined {
  const exact = profiles.find((p) => matchesDevice(p.match, device));
  if (exact !== undefined) return exact;
  const family = profiles.filter((p) => p.match.family === device.family);
  return family[family.length - 1];
}

/** The capability profile for this device. Throws only for a table with no row for its family. */
export function capabilityProfileFor(
  device: DeviceKey,
  table: CapabilityTable = CAPABILITY_TABLE,
): CapabilityProfile {
  const found = selectProfile(table.profiles, device);
  if (found === undefined) throw new Error(`no capability profile for ${device.family}`);
  return found;
}

/** The key-map profile for this device (`Platform.keyMap`). Throws only for a table with no row for its family. */
export function keyMapFor(device: DeviceKey, table: KeyMapTable = KEY_MAP_TABLE): KeyMapProfile {
  const found = selectProfile(table.profiles, device);
  if (found === undefined) throw new Error(`no key map for ${device.family}`);
  return found;
}

/**
 * What a capability rule is matched on: a `PlaybackSource` fits as it is (its URL is never read),
 * and a badge lookup builds one from the item's container and the detail's codecs.
 */
export type MediaFacts = Pick<PlaybackSource, 'mode' | 'container' | 'codecs'>;

const listed = (list: readonly string[] | undefined, value: string | undefined): boolean =>
  list === undefined || (value !== undefined && list.includes(value.toLowerCase()));

/** Every field the rule gives must match; a codec field matches only a codec the detail filled. */
export function ruleMatches(rule: CapabilityRule, media: MediaFacts, engineMajor: number): boolean {
  const { when } = rule;
  return (
    (when.mode === undefined || when.mode === media.mode) &&
    listed(when.container, media.container) &&
    listed(when.video, media.codecs?.video) &&
    listed(when.audio, media.codecs?.audio) &&
    inRange(engineMajor, when.minEngine, when.maxEngine)
  );
}

/**
 * The first matching rule of the profile (03 §3.7: "first matching rule wins"). In the v1 data the
 * codec rules come before the container rules and every profile ends with a catch-all, so a rule is
 * always found there; undefined only for a table without one.
 */
export function selectRule(
  profile: CapabilityProfile,
  media: MediaFacts,
  engineMajor: number,
): CapabilityRule | undefined {
  return profile.rules.find((rule) => ruleMatches(rule, media, engineMajor));
}

/**
 * The profile's own rule says that this device doesn't play it: nothing in the app does, another app
 * comes first, or its badge says so. The rules alone, never a learned failure, which is about a whole
 * container (CORE-20: `CopyChoice.cannotPlay`), nor a warning ("Likely no sound").
 */
export function ruledOut(
  profile: CapabilityProfile,
  media: MediaFacts,
  engineMajor: number,
): boolean {
  const rule = selectRule(profile, media, engineMajor);
  const first = rule?.routes[0];
  return first === undefined || first.via === 'external' || rule?.badge === 'format-unsupported';
}

/** The parts of a `KeyboardEvent` the lookup reads. */
export interface KeyFacts {
  readonly key: string;
  readonly keyCode: number;
}

/** `''` and `'Unidentified'` are never keys of a map: such a key is looked up by its code only. */
const NOT_A_KEY_NAME: readonly string[] = ['', 'Unidentified'];

const own = (keys: KeyMapProfile['keys'], name: string): InputAction | undefined =>
  Object.prototype.hasOwnProperty.call(keys, name) ? keys[name] : undefined;

/**
 * The action for a raw key (ports/input.ts `KeyMapProfile.keys`): by `key`; if that misses, by
 * `kc:<keyCode>`. A key mapped to `back` counts only where the profile takes Back from `keydown`;
 * otherwise it is dropped, so one press stays one `back` (BackDeliveries).
 */
export function actionForKey(profile: KeyMapProfile, event: KeyFacts): InputAction | undefined {
  const byName = NOT_A_KEY_NAME.includes(event.key) ? undefined : own(profile.keys, event.key);
  const action = byName ?? own(profile.keys, `kc:${event.keyCode}`);
  if (action === 'back' && !profile.backDelivery.includes('keydown')) return undefined;
  return action;
}
