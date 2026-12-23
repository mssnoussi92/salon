// Settings → Data and privacy's actions (US-53, SET-04; 05 §4.12; 03 §5.3, §6.5; ADR-0007): what
// the root does behind each row, over the services only it holds. Each stops playback first, so
// nothing is left playing and no stream is held (AGENTS.md rule 4).
// - Clear catalogue cache: every saved account's lists on this device (salon-cache), through
//   CORE-11a's AccountService (the active session, else a short one); the page session's through
//   its own data session (03 §6.4). Accounts, library and settings stay.
// - Clear watch progress: the LibraryService's, for the account in use's server (LIB-05), then the
//   channel watched last (CORE-11e), the device's one record, whatever its server.
// - Reset app (US-53 AC2: the first-launch state): salon-library goes first (the accounts and
//   their secrets, the library, the settings records), then `salon.boot` (CORE-08's canary
//   forgets the install, so the next start is a new one, not "data lost"), then salon-cache and
//   salon-diag; the page reloads, and opens at Welcome. If salon-library can't be deleted nothing
//   was lost, and the error says so (this page's connection to it is closed: the page needs a
//   reload). What fails after it is logged: the reset happened, and those are disposable. The
//   tab's `?ui=` (sessionStorage `salon.ui`) stays: it is the address's, not a setting.
// Remove all accounts is US-10's: CORE-11a's `removeAll`, through the saved accounts.
// Logs carry codes only (03 §6.6).
import {
  BOOT_MARKER_KEY,
  retryAfterStorageAbort,
  type AccountService,
  type BootStorage,
  type InstallCanary,
  type LibraryService,
} from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import { toAppError, type AppError, type LastChannel, type OperationId } from '@salon/core/domain';
import type { Clock, DbName, Logger, PlaybackController } from '@salon/core/ports';
import type { SettingsData } from '@salon/ui';
import type { WebSession } from './session.ts';
import type { StoredSetting } from './stored-setting.ts';

export interface DataPrivacyDeps {
  readonly playback: Pick<PlaybackController, 'stop'>;
  readonly session: Pick<WebSession, 'active' | 'saved'>;
  /** CORE-11a's AccountService; absent with the page session (salon-library didn't open). */
  readonly accounts?: Pick<AccountService, 'clearCache'>;
  /** The page session's cache clears through its open data session. */
  readonly data: Pick<DataClient, 'catalogue'>;
  readonly library: Pick<LibraryService, 'clearProgress'>;
  readonly lastChannel: Pick<StoredSetting<LastChannel | null>, 'set'>;
  /**
   * Deletes one database (IdbStorage's `deleteDatabase`: it closes this page's connections first;
   * another thread's or tab's close on `versionchange`). Absent: nothing to delete.
   */
  readonly deleteDatabase?: (name: DbName) => Promise<void>;
  /** salon-library opened at start: Reset app must delete it, or say it couldn't. */
  readonly libraryOpened: boolean;
  /**
   * CORE-08's canary, whose `forget()` removes `salon.boot` (with the settings' boot copies) so the
   * next start is a new install. Absent with the page session: `salon.boot` goes through `boot`.
   */
  readonly canary?: Pick<InstallCanary, 'forget'>;
  readonly boot: Pick<BootStorage, 'removeItem'>;
  readonly clock: Clock;
  readonly log: Logger;
  readonly reload: () => void;
  /** Welcome (S01): where Remove all accounts lands. */
  readonly welcome: string;
}

const failed = (caught: unknown, op: OperationId): AppError => ({ ...toAppError(caught, op), op });

/** The databases Reset app deletes after salon-library, in ADR-0007's order. */
const DISPOSABLE: readonly DbName[] = ['salon-cache', 'salon-diag'];

export function createDataPrivacy(deps: DataPrivacyDeps): SettingsData {
  const { playback, session, clock, log } = deps;

  /** Deletes one database, once more after the browser aborted it (CORE-07a §11). */
  const remove = (name: DbName): Promise<void> => {
    const { deleteDatabase } = deps;
    if (deleteDatabase === undefined) return Promise.resolve();
    return retryAfterStorageAbort(clock, () => deleteDatabase(name), log);
  };

  /** The next start is a new install (CORE-08). */
  const forgetInstall = (): void => {
    if (deps.canary !== undefined) {
      deps.canary.forget();
      return;
    }
    try {
      deps.boot.removeItem(BOOT_MARKER_KEY);
    } catch {
      log.warn('reset: localStorage unwritable');
    }
  };

  return {
    accounts: session.saved,
    welcome: deps.welcome,

    async clearCache() {
      try {
        await playback.stop('back');
        if (deps.accounts !== undefined) {
          await deps.accounts.clearCache();
        } else {
          const active = session.active.get();
          if (active !== null) await deps.data.catalogue(active.id).clear('all');
        }
        return null;
      } catch (caught) {
        const error = failed(caught, 'clear-cache');
        log.warn('data: the catalogue cache was not cleared', { code: error.code });
        return error;
      }
    },

    async clearProgress() {
      try {
        // The position this stop saves goes with the rest.
        await playback.stop('back');
        await deps.library.clearProgress();
        await deps.lastChannel.set(null);
        return null;
      } catch (caught) {
        const error = failed(caught, 'clear-progress');
        log.warn('data: the watch progress was not cleared', { code: error.code });
        return error;
      }
    },

    async reset() {
      try {
        await playback.stop('account-switch');
        await remove('salon-library');
      } catch (caught) {
        const error = failed(caught, 'reset-app');
        log.warn('reset: salon-library was not deleted', { code: error.code });
        // The page session never had one: nothing of it to lose.
        if (deps.libraryOpened) return error;
      }
      forgetInstall();
      for (const name of DISPOSABLE) {
        try {
          await remove(name);
        } catch (caught) {
          log.warn('reset: a database was left', {
            db: name,
            code: failed(caught, 'reset-app').code,
          });
        }
      }
      log.info('reset: the app was reset');
      deps.reload();
      return null;
    },

    reload() {
      deps.reload();
    },
  };
}
