// The way to a subtitle file's reader (PLY-07a; CHORE-SIZE-17): what turns a file into subtitles
// (./subtitle-file.ts with ./subtitles.ts, DESIGN.md §10.2) is a part of its own, asked for when a
// file is chosen, as the companion's body check is (../companion/capabilities-body.ts). Neither the
// first download nor the player's chunk has it, and no playback waits for it.
import type { ReadSubtitleFile } from './types.ts';

/** Rejects when the part didn't load; the next call asks for it again. */
export function loadSubtitleReader(): Promise<ReadSubtitleFile> {
  return import('./subtitle-file.ts').then((part) => part.readSubtitleFile);
}
