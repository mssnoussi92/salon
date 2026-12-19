// Where the player offers "Load a subtitle file…" (PLY-07a; OD-09 §2; 05 §4.11.1). DATA, like the
// capability table: for each profile, whether the device has a file picker the household can use.
// The player asks this, never the UI mode: a laptop in the TV layout still has its picker, and a TV
// in the desktop layout still has none. The frozen CapabilityProfile has no field for it, so it is
// keyed by the profile's ID here (the PR proposes `CapabilityProfile.subtitleFiles`).
//
// - `yes`: desktop browsers, the iPhone (the Files app), and an Android phone or tablet
//   (`android-browser`, OD-13).
// - `no`: the TVs. The LG's browser and the CHiQ's launcher have no file picker worth offering, and
//   a TV has no subtitle files on it; the Android APK (D-9 only) has none either.
// - `touch`: `android-tv-browser`, offered only when the user agent said a phone or a tablet (the
//   device's `uiModeHint` is `touch`), never on a TV's. It was written for phones, which shared
//   that family; since OD-13 they are `android-browser` (`yes`, the same answer they had), and no
//   user-agent row gives `android-tv-browser` a touch hint, so it is offered on no device today.
// OD-08 default; revisit after the owner's device test. UNVERIFIED on the Fold 4 and the iPhone.
import type { DeviceInfo } from '../ports/index.ts';

type Offer = 'yes' | 'no' | 'touch';

/** Per profile ID (the capability table's). */
export const SUBTITLE_FILE_TABLE: Readonly<Record<string, Offer>> = {
  'lg-webos-browser': 'no',
  'lg-webos-app': 'no',
  'android-launcher': 'no',
  'android-tv-browser': 'touch',
  'android-apk': 'no',
  'android-browser': 'yes',
  'ios-safari': 'yes',
  'ios-standalone': 'yes',
  'desktop-chromium': 'yes',
  'desktop-firefox': 'yes',
  'desktop-safari': 'yes',
};

/**
 * Whether the profile `id`, on `device` as its user agent was read, offers a subtitle file: no for
 * an unknown profile.
 */
export function subtitleFilesFor(id: string, device: Pick<DeviceInfo, 'uiModeHint'>): boolean {
  if (!Object.prototype.hasOwnProperty.call(SUBTITLE_FILE_TABLE, id)) return false;
  const offer = SUBTITLE_FILE_TABLE[id];
  return offer === 'yes' || (offer === 'touch' && device.uiModeHint === 'touch');
}
