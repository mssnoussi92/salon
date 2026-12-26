// What the series detail feature takes and keeps (US-33). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
// FE-3's own, not CORE-01 contracts.
import type { ReadableStore } from '@salon/core/ports';
import type { DetailAccount, Handoff, MovieDetailDeps } from '../movie-detail/types.ts';
import type { PlayerLauncher } from '../player/types.ts';

/** What `seriesDetailFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface SeriesDetailDeps {
  readonly session: { readonly active: ReadableStore<DetailAccount | null> };
  /** The player's launcher (US-42): an episode plays through it. */
  readonly player: PlayerLauncher;
  /** As the film's page has it. */
  readonly sources?: MovieDetailDeps['sources'];
}

/** The series a list chose, handed over in memory as US-27's film is. */
export type { Handoff };
