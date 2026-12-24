// Where a film that starts with no picture size has a picture that the device can't draw (CORE-20;
// core/app/sources/cards/DESIGN.md §7). DATA, like the capability table: the profiles whose `<video>`
// has the picture's size by the first frame, as the HTML standard says (`loadedmetadata`). The frozen
// CapabilityProfile has no field for it, so they are named by their ID here. The table itself can't
// say "no HEVC": a list gives no codec, and the answer is the hardware's.
//
// Measured with a film made for it (HEVC and AAC, MP4 and MKV; vod-hevc.mp4 of the mock), on desktop
// Chromium 79, 158 and 159 with no HEVC decoder: it plays the sound alone, with no error, 0 x 0 and no
// frame; an H.264 film has its size at `loadedmetadata`. So nothing is guessed after a time.
//
// `android-browser` is the same engine reading the same files (UNVERIFIED on the phone). The others
// aren't here until a device has shown it: the TVs, whose own players may give the size later, Safari
// and Firefox. There a film without a picture plays its sound, as before.

/** Profile IDs of the capability table. */
const PICTURE_SIZE_PROFILES: readonly string[] = ['desktop-chromium', 'android-browser'];

/** Whether the profile `id` tells a picture's size by the first frame; no for an unknown one. */
export const tellsPictureSize = (id: string): boolean => PICTURE_SIZE_PROFILES.includes(id);
