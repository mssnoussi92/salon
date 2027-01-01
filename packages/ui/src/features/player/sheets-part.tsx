// What a press opens over the player, as its chunk gives it (CHORE-SIZE-18; ./sheets.ts loads it
// and opens them): the sheet of sound and subtitles, the seasons and episodes, the options, the sources, the
// stream's link and another app. Each opens in the shell's overlay layer, so nothing here is in the
// player's own tree.
import type { PlaybackTrack } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import type { FileRows, TrackKind } from '../tracks/track-menu.tsx';
import { openTrackSheet } from '../tracks/track-sheet.tsx';
import { openEpisodes } from './episodes-sheet.tsx';
import { openExternal } from './external.ts';
import { openOptions } from './options-sheet.tsx';
import type { PlayerModel } from './player-model.ts';
import { openSourcesSheet } from './sources-sheet.tsx';

export { openEpisodes, openExternal, openOptions, openSourcesSheet };

/** The sheet of both, entered on `kind`'s group (05 §4.11.1, §4.11.4). */
export function openTracks(
  app: AppContext,
  model: PlayerModel,
  kind: TrackKind,
  files: FileRows | undefined,
): void {
  openTrackSheet(app.overlays, {
    kind,
    tracks: model.tracks,
    files,
    onChoose: (track: PlaybackTrack | null) => model.chooseTrack(track),
  });
}
