// Progress rules in the domain (CORE-09a; LIB-02, MOV-10, SER-03): the watched state and the next
// episode across seasons.
export {
  compareEpisodes,
  episodeAfter,
  nextEpisode,
  type EpisodePlace,
  type EpisodeProgress,
  type NextEpisode,
} from './next-episode.ts';
export {
  PROGRESS_RULE,
  PROGRESS_STATES,
  progressShare,
  progressState,
  progressStateOf,
  type ProgressFacts,
  type ProgressState,
} from './progress.ts';
