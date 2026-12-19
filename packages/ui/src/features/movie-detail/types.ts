// What the film detail feature takes and keeps (US-27). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
// FE-3's own, not CORE-01 contracts.
import type { AccountId, ItemSummary, LibraryKey } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { PlayerLauncher } from '../player/types.ts';
import type { LinkWarning } from '../stream-link/link-warning.ts';

/** The active account, as Play needs it (CORE-11a's `ActiveSession` fits). */
export interface DetailAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/** What `movieDetailFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface MovieDetailDeps {
  readonly session: { readonly active: ReadableStore<DetailAccount | null> };
  /** The player's launcher (US-42): Play hands it the film. */
  readonly player: PlayerLauncher;
  /**
   * The app's stream-link warning (US-45a): "Don't show this again" holds for the player too.
   * Absent: the feature keeps its own, for the page.
   */
  readonly links?: LinkWarning;
}

/**
 * The film a list chose, handed over in memory: the route holds its ID only (03 §3.6). The page
 * shows it at once (US-27 AC1); a page opened by its path alone (Home, a reload) has none.
 */
export interface Handoff {
  item: ItemSummary | null;
}
