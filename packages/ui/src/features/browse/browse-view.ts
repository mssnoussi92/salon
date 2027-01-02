// What the S11 screen draws (US-26, US-32, US-69; 05 §4.7), whichever model is behind it: the account
// in use's films or series (./browse-model.ts), or, under All accounts, one rail across the accounts
// and one card for each title (./grouped-model.ts; ADR-0020 §11, §13). The view (./browse-screen.tsx) reads this
// shape only: a rail of entries, the entry selected, its items. The rail's states are Live TV's
// (../live/live-view.ts); what is under the rail is ./browse-grid.ts's for both models.
import type { BadgeIndex, CategoryGroupMember, GroupNote, ReadingState } from '@salon/core/app';
import type {
  AccountId,
  AppError,
  ItemKey,
  ItemSummary,
  Progress,
  SortOrder,
} from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import type { WallWords } from '../../shell/tv/stage.tsx';
import type { TouchLayout } from '../../shell/touch-layout.ts';
import type { ScreenModel } from '../../shell/types.ts';
import type { useLanguages } from '../live/languages.tsx';
import type { LiveEntry, OtherList, RailState } from '../live/live-view.ts';
import type { ListChips } from './chips.ts';
import type { BrowseSection } from './types.ts';

/** A line of the rail: a provider's category, Favourites, or a category across the accounts. */
export type BrowseEntry = LiveEntry;

export type ListState =
  /** No category is selected (the rail is loading, empty or failed). */
  | { readonly s: 'none' }
  /** `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly slow: boolean }
  /**
   * The items in the provider's order; `items` (the model's store) has them sorted. `sorted`: they are
   * in the order chosen already (the accounts' cards, ./card-list.ts).
   */
  | { readonly s: 'ready'; readonly items: readonly ItemSummary[]; readonly sorted?: true }
  | { readonly s: 'failed'; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled' };

/** Whose films the grid shows: an account's, or those of several in one grid. */
export interface SourceName {
  /** One nickname; several, when they are together. */
  readonly nicknames: readonly string[];
  /** The accounts whose films are one grid (US-71): "Together: …". */
  readonly together: boolean;
  /** Its category, when the account has two in the entry: the closed switch names it too. */
  readonly category?: string | undefined;
}

/** A row of "From" (US-71 AC11): the accounts together, then each one that couldn't join them. */
export interface SourceChoice extends SourceName {
  readonly shown: boolean;
  /** The account's category; null: the accounts together. */
  readonly member: CategoryGroupMember | null;
}

/**
 * Whose films the grid shows, under All accounts, where it has to be said: an account couldn't join
 * the others (05 §4.7 "From: ▾"), or none gave anything.
 */
export interface SourceShown extends SourceName {
  /** Another account than the one in use. */
  readonly other: boolean;
  /** What the switch offers, the one on screen `shown`; empty, there is no switch. */
  readonly choices: readonly SourceChoice[];
}

/** An account the lists are without; `tooMany`: with its films there would be too many to hold. */
export interface TitleNote extends GroupNote {
  readonly tooMany?: true;
}

/** How much of an entry of Salon's own is here. */
export interface EntryReading extends ReadingState {
  /** Nothing more comes, and the number of cards is a total; absent: as `read` and `lists` say. */
  readonly isWhole?: boolean;
  /** What the foot says when the device holds no more, in place of its own words. */
  readonly over?: (() => string) | undefined;
}

/** What Movies and Series say of the accounts under All accounts (US-69; 05 §4.7). */
export interface AcrossTitles {
  /** Null while every account that has the entry is in the grid, or still coming and not `late` (US-71 AC3). */
  readonly source: ReadableStore<SourceShown | null>;
  /** The accounts the rail or the grid is without, one each: the quiet lines at the foot. */
  readonly notes: ReadableStore<readonly TitleNote[]>;
  /** Other accounts' categories, or their films of the entry, are still being read. */
  readonly awaiting: ReadableStore<boolean>;
  /** Those of them awaited for long: the foot names them, and From has them. */
  readonly late: ReadableStore<readonly AccountId[]>;
  /** The account a failure on screen is about (its login, its expiry); null when none shows. */
  readonly failing: ReadableStore<AccountId | null>;
  /**
   * Salon's own categories (US-72): how much of the open entry is here, null for Favourites and while
   * nothing is, and the accounts whose lists aren't all in the rail. The notes are then said in one line.
   */
  readonly salon?: {
    readonly reading: ReadableStore<EntryReading | null>;
    readonly waiting: ReadableStore<readonly AccountId[]>;
  };
  /** The switch: the accounts together, or the one category of an account that isn't with them. */
  show(source: SourceChoice): void;
}

/** What touch and the laptop draw of the rail by language and by year (./origins-page.tsx). */
export interface OriginsPage {
  /** Touch: around the page, in the place of every rail's own: the title's key, and the table's slot. */
  readonly Around: ComponentType<{
    readonly label: string;
    readonly layout: TouchLayout;
    readonly isGone: boolean;
  }>;
  /** The phone, under the title: the filters that are on, each a key that takes it off. */
  readonly Chips: ComponentType;
  /** The laptop, before Sort: "Filters", "Comedy +1". */
  readonly FiltersKey: ComponentType;
  /** Before a title of the Top 500: its place, "12."; null in every other list. */
  readonly rank: (index: number) => string | null;
}

/** What is drawn of the rail by language and by year, besides what every rail has. */
export interface OriginsView {
  /** What changes the words of `say`, besides the model's stores. */
  readonly follow: ReadableStore<unknown>;
  /**
   * The wall's words with what only this rail knows. `poster`, `language`: where the remote is, in the
   * grid or in the list of languages.
   */
  readonly say: (
    words: WallWords,
    poster: number | undefined,
    language: number | undefined,
  ) => WallWords;
  /** OK held on a row (J13), a shortcut to the filters; false: on one that they don't rule. */
  readonly hold: (entryId: string) => boolean;
  /** After the number of titles, while the home server still sorts those of the entry. */
  readonly sorting: () => string | null;
  /** Absent on the TV. */
  readonly page?: OriginsPage;
  /** In the grid's place, the home server is silent and the entry isn't loaded. */
  readonly away: () => string;
  /** Nothing is in the entry, in this rail's own words; null: in those of every rail. */
  readonly empty: () => {
    readonly text: string;
    /** What to do about it: take the filters off. */
    readonly action?: { readonly label: string; readonly onPress: () => void };
  } | null;
}

export interface BrowseModel extends ScreenModel {
  /** Which list it is, and which round of it: another one is another screen (./browse-host.ts). */
  readonly screen?: string;
  readonly section: BrowseSection;
  readonly rail: ReadableStore<RailState<BrowseEntry>>;
  readonly selected: ReadableStore<BrowseEntry | null>;
  readonly list: ReadableStore<ListState>;
  /** The selected category's items in the chosen order; empty until they are ready. */
  readonly items: ReadableStore<readonly ItemSummary[]>;
  readonly order: ReadableStore<SortOrder>;
  /**
   * Whether the list can be sorted: Salon's own once nothing more comes to it (US-72), and in its own
   * order first. Absent: always, and first in the provider's.
   */
  readonly canSort?: ReadableStore<boolean>;
  /** The grid's focus ID: one per list and order, so each keeps its own place. */
  readonly gridId: ReadableStore<string>;
  /** The library's badges (CORE-11b), null without a library: no markers. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /**
   * The language chips of the shown list (US-29a; 05 §4.18): `card` without what the selected
   * category shares, `all` for the TV's wall. One per list, a Map lookup per tile.
   */
  readonly chips: ReadableStore<ListChips>;
  /** With two lists to choose from, Salon's and the providers' (US-72): the way on from a rail without rows. */
  readonly other?: OtherList;
  /**
   * With Salon's own entries: their languages in the rail's place, with the countries of one on the rail by
   * language and by year. The same for as long as the model is the screen's.
   */
  readonly useLanguages?: typeof useLanguages;
  /** What the rail by language and by year has of its own (UI-22; ./origins-model.ts). */
  readonly origins?: OriginsView;
  /** A last line at the foot, whatever is open. */
  readonly foot?: () => string;
  /** A finger or the mouse is on the rail, or has left it: entries that only add rows wait meanwhile. */
  holdRail?(isOn: boolean): void;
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
   * The person is among the posters: the first `count` keep their place while other accounts' films
   * join (US-71 AC3). Absent: nobody else's come.
   */
  hold?(count: number): void;
  /** The grid is back at its top, or the focus has left it: what waited takes its place. */
  settle?(): void;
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
