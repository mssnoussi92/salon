// What Search takes and shows (US-37; 05 §4.10). In their own file so the feature's entry (index.ts, in
// the first download) and its lazy screen share them without an import cycle.
import type { ScopeLine, SearchCard, SearchService, SearchView } from '@salon/core/app';
import type { CatalogueKind } from '@salon/core/domain';
import type { ItemOpener } from '../browse/types.ts';
import type { GroupedZapLists } from '../live/zap-rows.ts';
import type { PlayerLauncher } from '../player/types.ts';

/** What `searchFeature` takes from the composition root. */
export interface SearchDeps {
  /**
   * The search (CORE-16), made at the first visit with its own chunk. Rejects when that didn't load:
   * the screen says so, and offers to try again.
   */
  readonly service: () => Promise<SearchService>;
  /** The film's and the series' page, as Movies and Series open them (US-37 AC7). */
  readonly movies: ItemOpener;
  readonly series: ItemOpener;
  readonly player: PlayerLauncher;
  /** Where the channels found are kept with their rows, as Live TV's (US-67b). */
  readonly zap: Pick<GroupedZapLists, 'keep'>;
  /**
   * The Android app without a home server (AND-03): where its address is typed. Then the page says what a
   * server would add, before anything is typed and when nothing is found.
   */
  readonly server?: string;
}

/** The filter: everything, a part of each kind, or one kind, whole (05 §4.10). */
export type SearchPart = 'all' | CatalogueKind;

/** One kind's results on the page. */
export interface ResultGroup {
  readonly kind: CatalogueKind;
  readonly cards: readonly SearchCard[];
  /** How many of them stand as rows under All, on a phone held upright: six at most. */
  readonly rows: number;
}

/** The status line under the field. */
export interface StatusLine {
  /** What it says; null: nothing. */
  readonly line: ScopeLine | null;
  /** Its room is kept: it has nothing to say any more, and a finger is among the results under it. */
  readonly room: boolean;
}

/** What Back brings back: the results as they were, the filter, and where the page stood. */
export interface SearchSnapshot {
  readonly view: SearchView;
  readonly part: SearchPart;
  readonly status: StatusLine;
  readonly top: number;
}
