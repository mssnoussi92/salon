// The BackupService's shapes (US-41; 03 §5.4): what the screen of Export and Import library gets.
// Answers are numbers, ids and codes, never a text: the words are the screen's. L3's own.
import type { Account, AccountId, AppError } from '../../domain/index.ts';
import type { Clock, Db, Logger, ReadableStore, SecretStore } from '../../ports/index.ts';
import type { AccountService } from '../accounts/types.ts';
import type { LibraryStore } from './library-repository.ts';

/** The file the person chose: a `File`, or anything that says its size before it is read. */
export interface BackupInput {
  /** Bytes. */
  readonly size: number;
  text(): Promise<string>;
}

export interface BackupExport {
  /** The file, JSON. With accounts it holds their passwords: for the download only, never a log. */
  readonly text: string;
  /** Its size in UTF-8. */
  readonly bytes: number;
  readonly favourites: number;
  /** Positions and watched marks. */
  readonly progress: number;
  readonly accounts: number;
  /**
   * What had no room in 5 MB, the last things to go in: pictures (an item shows its initials until
   * it is saved again), then the oldest positions, then favourites.
   */
  readonly leftOut: {
    readonly favourites: number;
    readonly progress: number;
    readonly pictures: number;
  };
}

export interface ImportReport {
  /** Favourites that weren't there, one removed here before included. */
  readonly favourites: number;
  readonly progress: {
    /** Positions and watched marks for items that had none. */
    readonly added: number;
    /** The file's was newer. */
    readonly updated: number;
    /** How many of both are watched marks: "5 resume points" would not be true of them. */
    readonly watched: number;
  };
  /** Category ticks, languages and sorts, sound and subtitle choices that changed. */
  readonly choices: number;
  /** Settings that changed, by key. */
  readonly settings: readonly string[];
  readonly accounts: {
    readonly added: readonly AccountId[];
    /** Already here with the same password. */
    readonly same: number;
    /** Already here with another password, and left as they are: Replace is the person's to choose. */
    readonly otherPassword: readonly AccountId[];
    /** The one now in use, when none was. */
    readonly opened: AccountId | null;
    /** It was added and didn't open. */
    readonly openError: AppError | null;
  };
  /** The file's records of servers no saved account is on: kept, shown once such an account is. */
  readonly waiting: {
    readonly servers: number;
    readonly favourites: number;
    readonly progress: number;
  };
  /**
   * The file was made more than 10 minutes in this device's future: one of the two clocks is wrong,
   * so the file only filled gaps.
   */
  readonly clocksApart: boolean;
}

/**
 * Why a file was refused, nothing having changed: over 5 MB; not an export of Salon's; written by a
 * newer Salon; an export that is cut short or altered.
 */
export type ImportRefusal = 'too-large' | 'not-salon' | 'newer' | 'damaged';

export type ImportOutcome =
  | { readonly kind: 'imported'; readonly report: ImportReport }
  | { readonly kind: 'refused'; readonly why: ImportRefusal }
  /** Nothing changed (op `import`): STORAGE_FULL, or the file couldn't be read. */
  | { readonly kind: 'failed'; readonly error: AppError };

export interface BackupService {
  /** The library in a file. Accounts, with their passwords, only when asked. Rejects, op `export`. */
  exportFile(o?: { readonly accounts?: boolean }): Promise<BackupExport>;
  /** Merges a file into the library, all of it or nothing. Never rejects. */
  importFile(file: BackupInput): Promise<ImportOutcome>;
}

/** A device setting the file carries (03 §5.2 `Setting`), and its owner's part. */
export interface PortableSetting {
  readonly key: string;
  /** The value when it is one of the setting's; undefined otherwise, and the file's is ignored. */
  readonly read: (value: unknown) => unknown;
  /** The stored record changed: the owner reads it again. */
  readonly changed: () => Promise<void>;
}

export interface BackupServiceDeps {
  readonly db: Pick<Db, 'tx'>;
  readonly library: Pick<LibraryStore, 'runImport'>;
  /** Stores the positions still waiting (`LibraryService.flush`), before both. */
  readonly flush: () => Promise<void>;
  readonly settings: readonly PortableSetting[];
  readonly accounts: Pick<AccountService, 'draft' | 'join'>;
  /** The saved accounts (`SessionService.accounts`), of which only this is read. */
  readonly session: {
    readonly accounts: Pick<
      ReadableStore<readonly { readonly id: AccountId; readonly order: number }[]>,
      'get'
    >;
  };
  readonly account: (id: AccountId) => Account | undefined;
  readonly secrets: SecretStore;
  /** This page's build, for a person who opens the file; null on the dev server. */
  readonly buildId: string | null;
  /** 16 bytes, for a new account's id. */
  readonly randomBytes: () => Uint8Array;
  readonly clock: Clock;
  readonly log: Logger;
}
