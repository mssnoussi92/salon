// What the series detail feature takes and keeps (US-33). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
// FE-3's own, not CORE-01 contracts.
import type { ItemSummary } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { DetailAccount } from '../movie-detail/types.ts';
import type { PlayerLauncher } from '../player/types.ts';

/** What `seriesDetailFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface SeriesDetailDeps {
  readonly session: { readonly active: ReadableStore<DetailAccount | null> };
  /** The player's launcher (US-42): an episode plays through it. */
  readonly player: PlayerLauncher;
}

/**
 * The series a list chose, handed over in memory: the route holds its ID only (03 §3.6). The page
 * shows it at once; a page opened by its path alone (Home, a reload) has none.
 */
export interface Handoff {
  item: ItemSummary | null;
}
