// The volume a touch swipe sets (US-42c; OD-14 item 2): only where the page can set it. iOS Safari
// keeps a media element's volume read-only (the hardware buttons own it), so it is found out by
// setting it and reading it back, not by the device's name. The level chosen lives for the page's
// session in the player feature, and each player screen puts it back on the one `<video>`.

/** The level a swipe chose last, for the page's session (the player feature holds one). */
export interface VolumeMemory {
  level: number | null;
}

/** The page can set this element's volume: a level written reads back (not on iOS Safari). */
export function settableVolume(video: HTMLMediaElement): boolean {
  const before = video.volume;
  const probe = before > 0.5 ? before - 0.25 : before + 0.25;
  try {
    video.volume = probe;
  } catch {
    return false;
  }
  const settable = Math.abs(video.volume - probe) < 0.01;
  video.volume = before;
  return settable;
}
