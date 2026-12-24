// A subtitle file from the device (PLY-07a; OD-09 §2; 05 §4.11.1, §4.14.1): what the player's
// Subtitles menu does with the file its picker gave. The file is read on the device, checked
// (2 MB at most, cues in it), turned into cues by the core and handed to the PlaybackController,
// which shows them over the film and keeps them for the item; a toast says what happened. Nothing
// is stored or logged: the words go to the controller, the name to the menu and the toast only.
// What reads a file is a part of its own, asked for as a file is chosen (CHORE-SIZE-17): the film
// goes on meanwhile; when it doesn't load the toast says so, and the next file asks for it again.
// The screen may move on while a file is read (Next film, Next episode): the file is for the item
// it was chosen on, and is dropped without a word once that one isn't on screen.
// Which devices offer it is capability data (`subtitleFilesFor`), never the UI mode.
import {
  SUBTITLE_FILE_MAX_BYTES,
  loadSubtitleReader,
  type OutsideSubtitlesControl,
  type OutsideTextState,
  type ReadSubtitleFile,
} from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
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
  | { readonly kind: 'too-large' | 'no-cues' | 'unreadable' | 'not-loaded' | 'not-shown' };

/** The Subtitles menu's side of the files, for one player screen. */
export interface SubtitleFiles {
  /** The subtitles from a file now: their entry in the menu, the offset; null when none. */
  readonly outside: ReadableStore<OutsideTextState | null>;
  /** The picker gave `file`: read, checked and shown, or a toast says why not. Never rejects. */
  load(file: PickedFile): Promise<void>;
  /** −0.5 s or +0.5 s: earlier or later. */
  shift(deltaSec: number): void;
}

export function createSubtitleFiles(deps: {
  readonly control: OutsideSubtitlesControl;
  readonly tell: (news: SubtitleFileNews) => void;
  /** The item on screen: a file is shown over the one it was chosen on, never over another. */
  readonly item: () => ItemKey;
  /** The player was left, or the controller isn't on `item` yet: nothing is shown or said. */
  readonly away: () => boolean;
  /** For the tests: the reader's part (`loadSubtitleReader`). */
  readonly reader?: () => Promise<ReadSubtitleFile>;
}): SubtitleFiles {
  const { control, tell, item, away, reader = loadSubtitleReader } = deps;
  return {
    outside: control.outsideText,
    async load(file) {
      // Checked before reading: a film picked by mistake is never read into memory.
      if (file.size > SUBTITLE_FILE_MAX_BYTES) {
        tell({ kind: 'too-large' });
        return;
      }
      const chosenOn = item();
      const part = reader().catch(() => null);
      const bytes = await file.arrayBuffer().catch(() => null);
      const read = bytes === null ? null : await part;
      if (away() || item() !== chosenOn) return;
      if (bytes === null) {
        tell({ kind: 'unreadable' });
        return;
      }
      if (read === null) {
        tell({ kind: 'not-loaded' });
        return;
      }
      const result = read(file.name, new Uint8Array(bytes));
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
