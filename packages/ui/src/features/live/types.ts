// What the Live TV feature takes and shares (US-19, US-67). In their own file so the feature's
// entry (index.ts, in the first download) and its lazy screen share them without an import cycle.
import type {
  AccountsView,
  CategoryGroup,
  GroupedLive,
  GroupedLiveSetting,
  SalonChannels,
  SalonEntry,
  SalonPlace,
  SalonRail,
  SalonRails,
} from '@salon/core/app';
import type {
  AccountId,
  ItemKey,
  LibraryKey,
  SalonCategoryId,
  SalonView,
} from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { LiveLauncher } from '../player/types.ts';
import type { LoadChannelCopies } from './elsewhere.ts';
import type { GroupedZapLists } from './zap-rows.ts';

/** The active account: what a PlayContext and an ItemKey need (CORE-11a's `ActiveSession` fits). */
export interface LiveAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/** The session as Live TV reads it: the active account, or null with none. */
export interface LiveSession {
  readonly active: ReadableStore<LiveAccount | null>;
}

/** The lists of every taking-part account (ADR-0020 §4), as the grouped screen uses them. */
export type GroupedLists = Pick<
  GroupedLive,
  'rail' | 'channels' | 'favourites' | 'starred' | 'setFavourite' | 'hide' | 'nowNext' | 'onChanged'
>;

/** Salon's own categories of Live TV (US-72; ADR-0024), as the screen uses them. */
export interface SalonLive {
  readonly rails: Pick<SalonRails, 'open' | 'categories'>;
  readonly channels: Pick<SalonChannels, 'open'>;
  /** The entry of a rail for a list, or for an entry's ID (core/app/salon). */
  readonly entryIn: (rail: SalonRail, place: SalonPlace) => SalonEntry | undefined;
  /** Which list Live TV opens with, as the household chose: Salon's unless it said otherwise. */
  readonly view: () => SalonView;
  /**
   * Takes an entry off the rail, which draws itself again, and nothing else: its lists stay in the search
   * and in the providers' list. Rejects when the device didn't keep it.
   */
  readonly hide: (id: SalonCategoryId) => Promise<void>;
}

/**
 * Live TV across the saved accounts (US-67; ADR-0020 §4.1). The nicknames are the shell's
 * (`AppContext.accounts`, US-69).
 */
export interface LiveAccounts {
  /**
   * The chooser's view and who takes part (CORE-19e): the line "From “‹nickname›”" shows under All
   * accounts only, and a rail that didn't load is told as the first account's failure.
   */
  readonly view: Pick<AccountsView, 'view' | 'takingPart'>;
  /** Live TV is grouped now (CORE-19d); otherwise it is the account in use's, as with one account. */
  readonly grouped: GroupedLiveSetting['enabled'];
  /**
   * The lists, a lazy chunk with two or more saved accounts; null with one, or when the chunk
   * didn't load: Live TV is then the account in use's. The route's load waits for it. Never rejects.
   */
  readonly lists: () => Promise<GroupedLists | null>;
  /**
   * Salon's own categories, a chunk of their own; null with one saved account, or when it didn't
   * load: the rail is then the providers'. Never rejects.
   */
  readonly salon?: () => Promise<SalonLive | null>;
  /** Two or more accounts are saved: a screen loaded without the lists loads again. */
  readonly several: () => boolean;
  /**
   * Where the zap lists of grouped entries are kept with their rows (US-67b; ./zap-rows.ts): the
   * root's, shared with the other-sources policy and the player. Absent: kept nowhere (a test).
   */
  readonly zap?: Pick<GroupedZapLists, 'keep'>;
}

/** What `liveFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface LiveDeps {
  readonly session: LiveSession;
  /**
   * The player feature's launcher (US-42): a chosen channel is handed over and the player opens;
   * after Back, the channel it was last on (US-20).
   */
  readonly player: LiveLauncher;
  /** Several saved accounts (US-67). Absent: one at most (the page session, a test's shell). */
  readonly accounts?: LiveAccounts;
  /** Which other accounts have a favourite channel: asked when its sheet opens (US-72). */
  readonly copies?: LoadChannelCopies;
}

/**
 * Where Live TV was left in the session (05 §5.5): a tab switch drops the screen, so the next visit
 * opens on the same category and channel. For whose lists it showed only: another account's
 * catalogue differs, and a grouped entry's key is no category's ID (05 §5.5 "Cleared: when the
 * account changes"; ADR-0020 §9.8).
 */
export interface LiveVisit {
  /** The account, or `all`: the accounts together; `salon`: Salon's own categories. */
  readonly accountId: AccountId | 'all' | 'salon';
  /** The rail entry's ID: the category's, or the grouped entry's key. */
  readonly categoryId: string;
  /** The channel the list's focus was last on (its provider ID, or its ItemKey), or null. */
  readonly channelId: string | null;
}

/** Shared by the screens of one feature instance. */
export interface LiveShared extends LiveDeps {
  visit: LiveVisit | null;
  /** What `LiveAccounts.lists` gave the route's load: null with one saved account. */
  lists: GroupedLists | null;
  /** The favourite that a source found for its sheet was played from: Back lands on its row. */
  playedFor?: { readonly source: ItemKey; readonly row: ItemKey };
  /** How many channels Salon's entries had, by their rows' IDs, when they were last read whole. */
  counts?: Map<string, KnownCount>;
}

/** Of these lists: with others, the number says nothing. */
export interface KnownCount {
  readonly lists: CategoryGroup;
  readonly count: number;
}
