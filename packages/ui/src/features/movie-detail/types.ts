// What the film detail feature takes and keeps (US-27). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
// FE-3's own, not CORE-01 contracts.
import type { AccountItem, CardCopies, OtherSourcesMode, TitleCard } from '@salon/core/app';
import type { AccountId, Codecs, ItemSummary } from '@salon/core/domain';
import type { PlayOrigin, ReadableStore } from '@salon/core/ports';
import type { PageAccount } from '../../shell/types.ts';
import type { FilmList, LastShown } from '../browse/types.ts';
import type { FilmLauncher, PlayerSources } from '../player/types.ts';
import type { LinkWarning } from '../stream-link/link-warning.ts';

/** The page's account, as Play needs it: the one in use, or the one its route names (US-69). */
export type DetailAccount = PageAccount;

/** What the pages take of the other sources' parts, a lazy chunk; null when it didn't load. */
export interface SourceLists extends Pick<PlayerSources, 'listWith'> {
  /** The copies of `card` beside `open`, and the accounts that have none (`createCardCopies`). */
  copies(card: TitleCard, open: PlayOrigin): CardCopies;
  /**
   * The version that follows `open` in its own account when a rule says that this device can't play it
   * (OD-26; core's sources/cards/DESIGN.md §7); null when none says so, or when there is no other. A rule
   * alone: a failure learned here is about a container. The player's other sources know it from then on.
   */
  versionInstead(
    card: TitleCard,
    open: AccountItem,
    codecs: Codecs | undefined,
  ): AccountItem | null;
  /** Its picture came here since the app started: what a rule says of it no longer holds. */
  hasPlayed(copy: AccountItem): boolean;
  /** Settings' "When a stream fails" (US-66). */
  readonly mode: ReadableStore<OtherSourcesMode>;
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
  /**
   * The copies of a title in the household's accounts (US-71 AC6), a chunk loaded when Sources opens.
   * Absent: the page has no Sources.
   */
  readonly sources?: () => Promise<SourceLists | null>;
}

/**
 * The film a list chose, handed over in memory: the route holds its ID only (03 §3.6). The page
 * shows it at once (US-27 AC1); a page opened by its path alone (Home, a reload) has none.
 */
export interface Handoff {
  item: ItemSummary | null;
  /** The account the item came from, when the opener gave one (US-69): another's ID may be the same. */
  account?: AccountId | undefined;
  /** The grid it was chosen in, for the player's Previous film and Next film (US-70 AC2). */
  list?: FilmList | null;
  /** The film the player ended on, for the grid to land on (`ItemOpener.lastShown`). */
  shown?: LastShown | null;
}
