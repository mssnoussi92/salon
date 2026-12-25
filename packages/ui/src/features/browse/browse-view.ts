// What the S11 screen draws (US-26, US-32, US-69; 05 §4.7), whichever model is behind it: the account
// in use's films or series (./browse-model.ts), or, under All accounts, one rail across the accounts
// and one account's grid (./grouped-model.ts; ADR-0020 §11). The view (./browse-screen.tsx) reads this
// shape only: a rail of entries, the entry selected, its items. The rail's states are Live TV's
// (../live/live-view.ts); what is under the rail is ./browse-grid.ts's for both models.
import type { BadgeIndex, CategorySource, GroupNote } from '@salon/core/app';
import type {
  AccountId,
  AppError,
  ItemKey,
  ItemSummary,
  Progress,
  SortOrder,
} from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { ScreenModel } from '../../shell/types.ts';
import type { LiveEntry, RailState } from '../live/live-view.ts';
import type { ListChips } from './chips.ts';
import type { BrowseSection } from './types.ts';

/** A line of the rail: a provider's category, Favourites, or a category across the accounts. */
export type BrowseEntry = LiveEntry;

export type ListState =
  /** No category is selected (the rail is loading, empty or failed). */
  | { readonly s: 'none' }
  /** `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly slow: boolean }
  /** The items in the provider's order; `items` (the model's store) has them sorted. */
  | { readonly s: 'ready'; readonly items: readonly ItemSummary[] }
  | { readonly s: 'failed'; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled' };

/** The account whose category the grid shows, under All accounts (US-69; 05 §4.7 "From: ▾"). */
export interface SourceShown {
  readonly nickname: string;
  /** Its category, when the account has two in the entry: the closed switch names it too. */
  readonly category?: string;
  /** Another account than the one in use. */
  readonly other: boolean;
  /**
   * The toolbar names it: there is a choice, it is another account than the one in use, or it
   * failed (its panel's title can be the account's own state).
   */
  readonly named: boolean;
  /**
   * What the source switch offers: two sources or more, the one on screen `shown`; empty, there is
   * no switch.
   */
  readonly choices: readonly CategorySource[];
}

/** What Movies and Series say of the accounts under All accounts (US-69; 05 §4.7). */
export interface AcrossTitles {
  /** Null in Favourites, which mix the accounts, and while no entry is open. */
  readonly source: ReadableStore<SourceShown | null>;
  /** The accounts the rail is without, one each: the quiet lines at the foot. */
  readonly notes: ReadableStore<readonly GroupNote[]>;
  /** Other accounts' categories are still being read. */
  readonly awaiting: ReadableStore<boolean>;
  /** The account a failure on screen is about (its login, its expiry); null when none shows. */
  readonly failing: ReadableStore<AccountId | null>;
  /** The source switch: drops the list on screen and loads that one category (ADR-0020 §11.2). */
  show(source: CategorySource): void;
}

export interface BrowseModel extends ScreenModel {
  readonly section: BrowseSection;
  readonly rail: ReadableStore<RailState<BrowseEntry>>;
  readonly selected: ReadableStore<BrowseEntry | null>;
  readonly list: ReadableStore<ListState>;
  /** The selected category's items in the chosen order; empty until they are ready. */
  readonly items: ReadableStore<readonly ItemSummary[]>;
  readonly order: ReadableStore<SortOrder>;
  /** The grid's focus ID: one per list and order, so each keeps its own place. */
  readonly gridId: ReadableStore<string>;
  /** The library's badges (CORE-11b), null without a library: no markers. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /**
   * The language chips of the shown list (US-29a; 05 §4.18): `card` without what the selected
   * category shares, `all` for the TV focus info line. One per list, a Map lookup per tile.
   */
  readonly chips: ReadableStore<ListChips>;
  /**
   * Where the focus goes first (05 §5.4 Movies): the rail on the first visit; the grid when a
   * category is already chosen (the route's, or the one this section was left on).
   */
  readonly start: 'rail' | 'grid';
  /** Under All accounts, two or more taking part (US-69); absent: one account's screen. */
  readonly across?: AcrossTitles;
  /** The item's key in its list: focus memory and anchoring follow it. */
  readonly keyOf: (item: ItemSummary) => string;
  /** Selects a category at once (OK, a click, a tap, the phone's sheet) and loads its items. */
  select(entryId: string): void;
  /**
   * The rail's focus: the category is selected 350 ms later, or `waitMs`, unless the focus moves on; null
   * cancels.
   */
  focusCategory(entryId: string | null, waitMs?: number): void;
  /** Sorts the list; rejects when the device couldn't keep the choice (it still applies). */
  chooseOrder(order: SortOrder): Promise<void>;
  /** Loads again what failed or was cancelled. */
  retry(): void;
  /** Stops a slow load (05 §4.15.1). */
  cancel(): void;
  /**
   * A chosen poster: its detail page (US-27 for a film, US-33 for a series). Without one, a film
   * plays (US-42) and a series says its page is coming.
   */
  open(item: ItemSummary): void;
  /** The poster's key for its library badge; null with no active account. */
  badgeKey(item: ItemSummary): ItemKey | null;
  /**
   * The item's progress record, for the words of the focused poster only ("52 min left", 05 §2.3);
   * the grid's tiles read the badge index. Undefined without a library, an account or a record.
   */
  progressOf(item: ItemSummary): Progress | undefined;
  /** The grid's focus moved to `item` (or left it): where the grid is entered next time. */
  remember(item: ItemSummary | null): void;
  /** Where the grid is entered: the item remembered for the list, else the first. */
  entryIndex(): number;
  /**
   * The film the player's Previous film or Next film left the household on (US-70 AC10): its place
   * in the list now, once; null when there is none, or it isn't in this list.
   */
  landing(): number | null;
  /** Back from the screen's own action (the byte guard's panel on the phone): the shell's Back. */
  back(): void;
  /**
   * Whether an entry has options (US-48; 05 §4.16): a provider's category, with the household's
   * choices to write to. Favourites (the library's) has none.
   */
  canHide(entry: BrowseEntry | null): boolean;
  /** Hide this category (US-48 AC1, AC2): gone from the rail at once; the next one is selected. */
  hide(entry: BrowseEntry): void;
  /** Content languages (05 §4.15.2): Settings' page when it exists, else Settings. */
  openLanguages(): void;
}
