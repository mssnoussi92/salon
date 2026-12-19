// What the Live TV feature takes and shares (US-19). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
import type { AccountId, LibraryKey } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import type { LiveLauncher } from '../player/types.ts';

/** The active account: what a PlayContext and an ItemKey need (CORE-11a's `ActiveSession` fits). */
export interface LiveAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/** The session as Live TV reads it: the active account, or null with none. */
export interface LiveSession {
  readonly active: ReadableStore<LiveAccount | null>;
}

/** What `liveFeature` takes from the composition root. The catalogue comes through AppServices. */
export interface LiveDeps {
  readonly session: LiveSession;
  /**
   * The player feature's launcher (US-42): a chosen channel is handed over and the player opens;
   * after Back, the channel it was last on (US-20).
   */
  readonly player: LiveLauncher;
}

/**
 * Where Live TV was left in the session (05 §5.5): a tab switch drops the screen, so the next visit
 * opens on the same category and channel. For one account only: another account's catalogue
 * differs (05 §5.5 "Cleared: when the account changes").
 */
interface LiveVisit {
  readonly accountId: AccountId;
  readonly categoryId: string;
  /** The channel the list's focus was last on (its provider ID), or null. */
  readonly channelId: string | null;
}

/** Shared by the screens of one feature instance. */
export interface LiveShared extends LiveDeps {
  visit: LiveVisit | null;
}
