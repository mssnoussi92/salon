// What a press opens over the player, as its chunk gives it (CHORE-SIZE-18; ./sheets.ts loads it
// and opens them): the menus of sound and subtitles, ⋯ More, the sheet of the other sources, the
// stream's link and another app. Each opens in the shell's overlay layer, so nothing here is in the
// player's own tree.
import type { PlaybackTrack } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';
import type { FileRows, TrackKind } from '../tracks/track-menu.tsx';
import { openTrackMenu } from '../tracks/track-panel.tsx';
import { openTrackSheet } from '../tracks/track-sheet.tsx';
import { openExternal } from './external.ts';
import type { MoreMenu } from './more.ts';
import { openOptions } from './options-sheet.tsx';
import type { PlayerModel } from './player-model.ts';
import { openSourcesSheet } from './sources-sheet.tsx';

export { openExternal, openOptions, openSourcesSheet };

/** The TV's menu of the sound or the subtitles; elsewhere the sheet of both (05 §4.11.1, §4.11.4). */
export function openTracks(
  app: AppContext,
  model: PlayerModel,
  kind: TrackKind,
  files: FileRows | undefined,
): void {
  const spec = {
    kind,
    tracks: model.tracks,
    files,
    onChoose: (track: PlaybackTrack | null) => model.chooseTrack(track),
  };
  if (model.uiMode === 'tv') openTrackMenu(app.overlays, spec);
  else openTrackSheet(app.overlays, spec);
}

/**
 * ⋯ More's menu (US-45d; 05 §4.11.1, §4.11.4): the kinds the device offers for the item now, then
 * Other sources (US-65) while the policy has something to list. Never an empty one.
 */
export function openMore(app: AppContext, model: PlayerModel, menu: MoreMenu): void {
  const { t } = app.i18n.translator.get();
  const actions = model.external.get().map((kind) => {
    const link = kind === 'copy-link';
    return {
      key: link ? 'link' : 'app',
      label: t(link ? 'link.copy' : 'link.app'),
      icon: link ? ('copy' as const) : ('external-app' as const),
      onPress: () => menu.chosen(() => openExternal(model, app, kind)),
    };
  });
  const sources =
    model.sources?.several.get() === true && model.sources.listable()
      ? [
          {
            key: 'sources',
            label: t('player.options.sources'),
            icon: 'server' as const,
            onPress: () => menu.chosen(() => openSourcesSheet(app.overlays, model)),
          },
        ]
      : [];
  if (actions.length + sources.length === 0) return;
  menu.shown(true);
  openActionMenu(app.overlays, {
    id: 'player-more',
    title: model.channel.get()?.title ?? model.heading.get(),
    sheet: false,
    onClose: () => menu.shown(false),
    actions: [...actions, ...sources],
  });
}
