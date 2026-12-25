// What the platform knows about the device (03 §3.4.7; ADR-0009; D-7). Contract file (CORE-01):
// a change needs an ADR. The family is detected from data tables (UA → platform, core/capabilities,
// PLT-03), never by `if (isIOS)` in features (ADR-0005).

/**
 * Device families. OD-08's ten stay: OD-08 default; revisit after the owner's device test (G0-1,
 * G0-2, D-7, D-9). `android-launcher` is the CHiQ route and `lg-webos-browser` the LG route;
 * `android-tv-browser` and `lg-webos-app` stay as the fallbacks if the owner's test shows a TV
 * failing its go criteria (OD-08's accepted risk; D-9 for the LG). OD-13 adds `android-browser`.
 * The Android app has two of its own since ADR-0021 (AND-01), in place of an `android-apk` that
 * nothing ever gave.
 */
export const DEVICE_FAMILIES = [
  'lg-webos-browser',
  'lg-webos-app',
  'android-tv-browser',
  'android-launcher',
  /**
   * Salon's Android app (ADR-0021), on a TV and on a phone or a tablet. The app says which one
   * (`nativeDeviceFamily`, ports/native.ts): no user agent gives them. Their rows are apart from the
   * web's (core/capabilities/android-app.ts).
   */
  'android-app-tv',
  'android-app-touch',
  /**
   * A browser on an Android phone or tablet, not a TV (OD-13): its own capability profile, so it
   * no longer takes a TV's limits; touch layout.
   */
  'android-browser',
  'ios-safari',
  'ios-standalone',
  'desktop-chromium',
  'desktop-firefox',
  'desktop-safari',
] as const;
export type DeviceFamily = (typeof DEVICE_FAMILIES)[number];

export type EngineName = 'chromium' | 'webkit' | 'gecko';
export type UiMode = 'tv' | 'touch' | 'desktop';

export interface DeviceInfo {
  readonly family: DeviceFamily;
  /** Browser engine and major version, from the user agent (the floor is Chromium 79, iOS 16). */
  readonly engine: { readonly name: EngineName; readonly major: number };
  /** NAV-13; overridden by `?ui=` and Settings. */
  readonly uiModeHint: UiMode;
  readonly screen: { readonly w: number; readonly h: number; readonly dpr: number };
  /** False on every v0.1 origin (plain HTTP, ADR-0013). */
  readonly secureContext: boolean;
  readonly userAgent: string;
  canPlayType(mime: string): '' | 'maybe' | 'probably';
}
