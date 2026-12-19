// Audio and subtitles (US-44a; PRD US-44; 05 §4.11.1, §4.12.2, §4.18): what other parts of the app
// take from this feature. In the first download, so it holds only the lazy page's loader and the
// AC9 notice; the player's menus and the automatic line are imported by the player's own lazy
// screen.
// - `trackSettingsPage`: Settings → Playback → Audio and subtitles, for `SettingsPages.tracks`
//   (UI-08 registers `/settings/audio` and shows the row). It reads and writes
//   `AppServices.tracks`, the TrackService.
// - `SubtitleNotice`: "Subtitles may not show on this device." (US-44 AC9), for the film and
//   episode detail pages (US-27, US-33) to show under their action row when
//   `ctx.services.tracks.subtitlesMayNotShow(item, tags)` says so.
import type { ScreenModule } from '../../shell/types.ts';

export { SubtitleNotice } from './notice.tsx';

/** The page's lazy chunk (04 B7), for `settingsFeature({ pages: { tracks } })`. */
export const trackSettingsPage = (): Promise<ScreenModule> =>
  import('./page-screen.tsx').then((m) => m.trackSettingsScreen);
