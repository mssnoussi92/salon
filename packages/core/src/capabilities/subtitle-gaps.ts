// Where subtitles may not show (US-44a; PRD US-44 AC9, RK12; 05 §4.18; G0-18). DATA, like the
// capability table: for each profile, the containers whose subtitle tracks its engine can't show,
// so a detail page with the **Sub** chip says "Subtitles may not show on this device". "The rule is
// capability data, not code" (US-44 AC9): a device result changes this file only, with the
// evidence in the PR (07 §8.2). The frozen CapabilityProfile has no field for it, so it is keyed by
// the profile's ID here (US-44a's PR proposes the field).
//
// v1 holds OD-08's starting value on every profile: G0-18 did not run, so it is an "OD-08 default;
// revisit after the owner's device test". MKV carries its subtitles as tracks of its own (SRT, ASS)
// that no browser engine of v0.1's devices is expected to expose as text tracks (Chromium on the
// desktop, the CHiQ and the LG plays the picture and sound only; iPhone and Safari don't play MKV
// at all and offer VLC). UNVERIFIED until each device has played the OD-01 test items. The Android
// app draws them itself: no row (android-app.ts).

/** OD-08 default; revisit after the owner's device test (G0-18). */
const MKV_ONLY: readonly string[] = ['mkv'];

/** Per profile ID (the capability table's): the containers, lower case. */
export const SUBTITLE_GAP_TABLE: Readonly<Record<string, readonly string[]>> = {
  'lg-webos-browser': MKV_ONLY,
  'lg-webos-app': MKV_ONLY,
  'android-launcher': MKV_ONLY,
  'android-tv-browser': MKV_ONLY,
  'android-browser': MKV_ONLY,
  'ios-safari': MKV_ONLY,
  'ios-standalone': MKV_ONLY,
  'desktop-chromium': MKV_ONLY,
  'desktop-firefox': MKV_ONLY,
  'desktop-safari': MKV_ONLY,
};

/** The containers whose subtitle tracks the profile `id` can't show; none for an unknown one. */
export function subtitleGapsFor(id: string): readonly string[] {
  return Object.prototype.hasOwnProperty.call(SUBTITLE_GAP_TABLE, id)
    ? (SUBTITLE_GAP_TABLE[id] ?? [])
    : [];
}
