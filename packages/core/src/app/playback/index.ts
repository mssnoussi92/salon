// core/app/playback: the PlaybackController (L7, PLT; ADR-0005 §1; 03 §3.4.5, §4.5). Design:
// ./DESIGN.md. The composition root builds one controller with `createPlaybackController` (and the
// app's one lease with `createStreamLease`, to show its holder in Diagnostics), and passes it
// `createRouteSelector` (US-43: the capability table refined by the engines' prerequisites,
// `canPlayType` and the learned failures; also the screens' playability answer), `createTrackPolicy`
// for the track preferences (PLY-01f), and (PLY-01b) `createFailureClassifier` (03 §6.3 as data)
// and `createResumeSaver` (positions into the LibraryService). The player builds `createNextEpisodes` (US-36): the episode after the one playing,
// worked out just in time from the series details. PLY-28 (ADR-0020 §3): `createOtherSources`, the
// policy for a stream that fails when another saved account has the same title, made next to the
// controller and bound to its `refuse` hook and `intents`; its screens are US-65's and US-66's.
// Also here: the seams later items fill, the US-47 state machine as data, the pure zap helpers and
// `chooseTrack`, the audio and subtitle menus' call, and the TrackService (US-44a: the device's
// track preferences, Settings → Audio and subtitles, and US-44 AC9's notice). `core/app/index.ts`
// re-exports it. The parts' own files and the fakes in ./testing/ are not exported.
export {
  FAILURE_RULES,
  createFailureClassifier,
  type AccountCheck,
  type FailureClassifierDeps,
  type FailureRules,
} from './classify.ts';
export { createPlaybackController } from './controller.ts';
export { episodePlaceIn } from './episode-place.ts';
export { createStreamLease } from './lease.ts';
export {
  NEXT_EPISODE_MAX_AGE_MS,
  createNextEpisodes,
  type NextEpisodeDeps,
  type NextEpisodes,
  type NextUp,
} from './next-episode.ts';
export {
  ACCOUNT_WIDE_FAILURES,
  FALLBACK_TRIGGERS,
  OTHER_SOURCES_LIMITS,
  createOtherSources,
  lineOf,
  listWith,
  type FailedPlay,
  type OtherSources,
  type OtherSourcesDeps,
  type OtherSourcesHandle,
  type OtherSourcesLimits,
  type OtherSourcesLine,
  type OtherSourcesList,
  type OtherSourcesState,
  type SourceAccountRow,
  type SourceWord,
} from './other-sources.ts';
export {
  DEFAULT_OTHER_SOURCES_MODE,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSourcesMode,
} from './other-sources-setting.ts';
export { outsideSubtitlesOf } from './outside-text.ts';
export { createResumeSaver, type ResumeSaverDeps } from './resume.ts';
export {
  createRouteSelector,
  type Playability,
  type PlayabilityFacts,
  type PlayabilityReason,
  type PlayabilityService,
  type PlayabilityVerdict,
  type RouteSelectorDeps,
  type RouteSelectorHandle,
} from './route-selector.ts';
export { loadSubtitleReader } from './subtitle-reader.ts';
export {
  chooseTrack,
  createTrackPolicy,
  type ItemTrackMemory,
  type TrackPolicyDeps,
} from './track-policy.ts';
export {
  TRACK_PREFS_SETTING,
  createTrackService,
  moveLanguage,
  parseTrackPreferences,
  type TrackService,
  type TrackServiceDeps,
  type TrackServiceHandle,
} from './track-settings.ts';
export {
  STATE_NAMES,
  TRANSITIONS,
  canTransition,
  type StateName,
  type TransitionRow,
} from './transitions.ts';
export {
  BUSY_RETRY_MS,
  DEFAULT_SETTLE_MS,
  DEFAULT_TIMINGS,
  LIVE_IDLE_MS,
  LONG_PAUSE_MS,
  LeaseAborted,
  OUTSIDE_OFFSET_MAX_SEC,
  OUTSIDE_TEXT_ID,
  POSITION_INTERVAL_MS,
  RECOVERY_WAITS_MS,
  RELEASE_WARN_MS,
  RESUME_SAVE_MS,
  STALL_LIVE_MS,
  STALL_VOD_MS,
  START_TIMEOUT_MS,
  STILL_WATCHING_MS,
  SUBTITLE_FILE_MAX_BYTES,
  WATCHDOG_MS,
  type ActivitySource,
  type CreatePlaybackController,
  type CreateStreamLease,
  type FailureClassifier,
  type ForgetsFailures,
  type NowNextLookup,
  type OutsideSubtitles,
  type OutsideSubtitlesControl,
  type OutsideTextEngine,
  type OutsideTextState,
  type OutsideTextTrack,
  type PlaybackControllerDeps,
  type PlaybackControllerHandle,
  type PlaybackObserver,
  type PlaybackResolver,
  type PlaybackTimings,
  type PositionSnapshot,
  type ReadSubtitleFile,
  type RefuseStart,
  type ResumeMoment,
  type SeekInPlace,
  type SoundAlone,
  type SoundLost,
  type StartFailure,
  type StartMarks,
  type SubtitleCue,
  type SubtitleFileProblem,
  type SubtitleFileResult,
  type TrackChoice,
  type TrackLists,
  type TrackPolicy,
} from './types.ts';
export { bannerOf, chosenOf, contextAt, sameChosen, wrapIndex, zapTarget } from './zap.ts';
