// A subtitle file from the device (PLY-07a; OD-09 §2; 05 §4.11.1, §4.14.1): what the player's
// Subtitles menu does with the file its picker gave. The file is read on the device, checked
// (2 MB at most, cues in it), turned into cues by the core and handed to the PlaybackController,
// which shows them over the film and keeps them for the item; a toast says what happened. Nothing
// is stored or logged: the words go to the controller, the name to the menu and the toast only.
// Which devices offer it is capability data (`subtitleFilesFor`), never the UI mode.
import {
  SUBTITLE_FILE_MAX_BYTES,
  readSubtitleFile,
  type OutsideSubtitlesControl,
  type OutsideTextState,
} from '@salon/core/app';
import type { ReadableStore } from '@salon/core/ports';

/**
 * What the file input offers: SubRip and WebVTT by their extensions and types. `text/plain` is
 * left out: a phone would then offer every text file. UNVERIFIED: whether Android's and iOS's
 * pickers grey out `.srt` files for this list (the owner's check).
 */
export const SUBTITLE_FILE_ACCEPT = '.srt,.vtt,text/vtt,application/x-subrip';

/** One press of −0.5 s or +0.5 s (PLY-07a). */
export const SHIFT_STEP_SEC = 0.5;

/** The file the picker gave: a `File` in the page, a stand-in in tests. */
export interface PickedFile {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** What the player says after a file, as a toast (05 §4.14.1). */
export type SubtitleFileNews =
  | { readonly kind: 'added'; readonly name: string }
  | { readonly kind: 'too-large' | 'no-cues' | 'unreadable' | 'not-shown' };

/** The Subtitles menu's side of the files, for one player screen. */
export interface SubtitleFiles {
  /** The subtitles from a file now: their entry in the menu, the offset; null when none. */
  readonly outside: ReadableStore<OutsideTextState | null>;
  /** The picker gave `file`: read, checked and shown, or a toast says why not. */
  load(file: PickedFile): Promise<void>;
  /** −0.5 s or +0.5 s: earlier or later. */
  shift(deltaSec: number): void;
}

export function createSubtitleFiles(deps: {
  readonly control: OutsideSubtitlesControl;
  readonly tell: (news: SubtitleFileNews) => void;
}): SubtitleFiles {
  const { control, tell } = deps;
  return {
    outside: control.outsideText,
    async load(file) {
      // Checked before reading: a film picked by mistake is never read into memory.
      if (file.size > SUBTITLE_FILE_MAX_BYTES) {
        tell({ kind: 'too-large' });
        return;
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        tell({ kind: 'unreadable' });
        return;
      }
      const result = readSubtitleFile(file.name, bytes);
      if (!result.ok) {
        tell({ kind: result.problem });
        return;
      }
      if (!control.addSubtitles(result.subtitles)) {
        tell({ kind: 'not-shown' });
        return;
      }
      tell({ kind: 'added', name: result.subtitles.label });
    },
    shift(deltaSec) {
      control.shiftSubtitles(deltaSec);
    },
  };
}
