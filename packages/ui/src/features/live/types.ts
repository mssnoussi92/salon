// What the Live TV feature takes and shares (US-19, US-67). In their own file so the feature's
// entry (index.ts, in the first download) and its lazy screen share them without an import cycle.
import type { AccountsView, GroupedLive, GroupedLiveSetting } from '@salon/core/app';
import type { AccountId, LibraryKey } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { LiveLauncher } from '../player/types.ts';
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
  /** The TV draws this screen on its stage (UI-21): its half comes with a TV's first visit. */
  readonly tvStage?: boolean;
}

/**
 * Where Live TV was left in the session (05 §5.5): a tab switch drops the screen, so the next visit
 * opens on the same category and channel. For whose lists it showed only: another account's
 * catalogue differs, and a grouped entry's key is no category's ID (05 §5.5 "Cleared: when the
 * account changes"; ADR-0020 §9.8).
 */
interface LiveVisit {
  /** The account, or `all`: the accounts together. */
  readonly accountId: AccountId | 'all';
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
  /** The TV's half of the screen (UI-21), a chunk that only a TV asks for. */
  tv?: typeof import('./tv-live.tsx') | null;
}
