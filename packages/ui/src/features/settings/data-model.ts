// Settings → Data and privacy's model (US-53, SET-04; 05 §4.12, §4.14.1, §4.15.2; OD-11):
// framework-free, so its rules are tested without a view.
// - Each row's action runs once the view has asked (its confirmation, Cancel focused), one at a
//   time: a second press while one runs does nothing, and the row that runs says so.
// - Whom each applies to, since several accounts can be saved (OD-11): Clear catalogue cache,
//   Remove all accounts and Reset app take every saved account; Clear watch progress the account in
//   use (its server's library, LIB-05), and under All accounts every saved one too (US-71 AC9). `scope` gives the rows their words.
// - Done: a toast says so (05 §4.14.1). Remove all accounts is US-10's own (`removeAllAccounts`:
//   its toast, then Welcome on a new stack). Reset app reloads the page, which opens at Welcome:
//   the row stays busy until then.
// - Failed: the AppError, which the view shows; nothing is logged here (the root logs codes).
import { toAppError, type AppError, type OperationId } from '@salon/core/domain';
import { derived, type ReadableStore } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { AppContext } from '../../shell/types.ts';
import { removeAllAccounts } from '../accounts/accounts-model.ts';
import type { BackupRowId, DataRowId, SettingsData, Working } from './types.ts';

/** What the rows say an action applies to. */
export interface DataScope {
  /** How many accounts are saved on this device. */
  readonly saved: number;
  /** The account in use's nickname, as every screen shows it (US-10); null with none. */
  readonly inUse: string | null;
  /** Clear watch progress takes every saved account. */
  readonly progressOfAll: boolean;
}

export interface DataModel {
  /** The action running, an export or an import included (US-41); null when none. */
  readonly working: ReadableStore<BackupRowId | DataRowId | null>;
  readonly scope: ReadableStore<DataScope>;
  /**
   * Runs the row's action, once the view has asked: null when done (or when there is nothing to
   * do: no account in use for Clear watch progress, none saved for Remove all accounts), else its
   * AppError.
   */
  run(row: DataRowId): Promise<AppError | null>;
  /** After a reset that failed: the page starts again (its storage may be closed). */
  reload(): void;
}

const OP = {
  'clear-cache': 'clear-cache',
  'clear-progress': 'clear-progress',
  'remove-accounts': 'remove-all-accounts',
  'reset-app': 'reset-app',
} as const satisfies Readonly<Record<DataRowId, OperationId>>;

const DONE = {
  'clear-cache': 'settings.data.cache.done',
  'clear-progress': 'settings.data.progress.done',
} as const satisfies Readonly<Record<'clear-cache' | 'clear-progress', MessageKey>>;

const sameScope = (a: DataScope, b: DataScope): boolean =>
  a.saved === b.saved && a.inUse === b.inUse && a.progressOfAll === b.progressOfAll;

export function createDataModel(ctx: AppContext, data: SettingsData, working: Working): DataModel {
  const scope = derived(
    [data.accounts.list, data.progressOfAll],
    ([list, progressOfAll]): DataScope => ({
      progressOfAll,
      saved: list.length,
      inUse: list.find((account) => account.isActive)?.nickname ?? null,
    }),
    sameScope,
  );

  /** Clear catalogue cache or Clear watch progress, then its toast. */
  async function clear(row: keyof typeof DONE, act: () => Promise<AppError | null>) {
    const error = await act();
    if (error === null) {
      void ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(DONE[row]) });
    }
    return error;
  }

  function act(row: DataRowId): Promise<AppError | null> {
    switch (row) {
      case 'clear-cache':
        return clear(row, () => data.clearCache());
      case 'clear-progress':
        return clear(row, () => data.clearProgress());
      case 'remove-accounts':
        return removeAllAccounts(ctx, data);
      case 'reset-app':
        return data.reset();
    }
  }

  /** Whether the row has something to act on. */
  function applies(row: DataRowId): boolean {
    const { saved, inUse, progressOfAll } = scope.get();
    if (row === 'clear-progress') return progressOfAll ? saved > 0 : inUse !== null;
    if (row === 'remove-accounts') return saved > 0;
    return true;
  }

  return {
    working,
    scope,
    async run(row) {
      if (working.get() !== null || !applies(row)) return null;
      working.set(row);
      let error: AppError | null;
      try {
        error = await act(row);
      } catch (caught) {
        // The root's actions resolve with their error; a rejection is read the same way.
        error = { ...toAppError(caught, OP[row]), op: OP[row] };
      }
      // A reset under way keeps its row busy until the page reloads.
      if (row !== 'reset-app' || error !== null) working.set(null);
      return error;
    },
    reload() {
      data.reload();
    },
  };
}
