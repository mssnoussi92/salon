// Where a film that starts with no picture size has a picture that the device can't draw (CORE-20;
// core/app/sources/cards/DESIGN.md §7). DATA, like the capability table: for each profile, whether its
// `<video>` has the picture's size by the first frame, as the HTML standard says (`loadedmetadata`).
// The frozen CapabilityProfile has no field for it, so it is keyed by the profile's ID here. The table
// itself can't say "no HEVC": a list gives no codec, and the answer is the hardware's.
//
// Measured with a film made for it (HEVC and AAC, MP4 and MKV; vod-hevc.mp4 of the mock), on a
// desktop Chromium 158, 159 and 79 with no HEVC decoder: it plays the sound alone, with no error, 0 x 0 and
// no frame; an H.264 film has its size at `loadedmetadata`. So nothing is guessed after a time.
//
// - true: `desktop-chromium` (measured), and `android-browser`, the same engine reading the same files
//   (UNVERIFIED on the phone).
// - false until a device has shown it: the TVs, whose own players may give the size later, and Safari
//   and Firefox. There a film without a picture plays its sound, as before.

/** Per profile ID (the capability table's). */
export const PICTURE_SIZE_TABLE: Readonly<Record<string, boolean>> = {
  'lg-webos-browser': false,
  'lg-webos-app': false,
  'android-launcher': false,
  'android-tv-browser': false,
  'android-apk': false,
  'android-browser': true,
  'ios-safari': false,
  'ios-standalone': false,
  'desktop-chromium': true,
  'desktop-firefox': false,
  'desktop-safari': false,
};

/** Whether the profile `id` tells a picture's size by the first frame; no for an unknown one. */
export const tellsPictureSize = (id: string): boolean =>
  Object.prototype.hasOwnProperty.call(PICTURE_SIZE_TABLE, id) && PICTURE_SIZE_TABLE[id] === true;
