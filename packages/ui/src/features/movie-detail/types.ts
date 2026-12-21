// What the film detail feature takes and keeps (US-27). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
// FE-3's own, not CORE-01 contracts.
import type { AccountId, ItemSummary, LibraryKey } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { FilmList } from '../browse/types.ts';
import type { FilmLauncher } from '../player/types.ts';
import type { LinkWarning } from '../stream-link/link-warning.ts';

/** The active account, as Play needs it (CORE-11a's `ActiveSession` fits). */
export interface DetailAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/** What `movieDetailFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface MovieDetailDeps {
  readonly session: { readonly active: ReadableStore<DetailAccount | null> };
  /**
   * The player's launcher (US-42): Play hands it the film, with the grid it came from (US-70), and
   * it says which film Previous film or Next film left it on.
   */
  readonly player: FilmLauncher;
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
  /** The grid it was chosen in, for the player's Previous film and Next film (US-70 AC2). */
  list?: FilmList | null;
  /** The film the player ended on, for the grid to land on (`ItemOpener.lastShown`). */
  shown?: { readonly id: string; readonly listId: string } | null;
}
