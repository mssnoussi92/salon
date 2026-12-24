// Settings → Data and privacy's Export and Import library (US-41, LIB-08; 05 §4.12; the file, its
// merge and what it leaves out: docs/briefs/US-41.md): framework-free, so its rules are tested
// without a view.
// - One at a time, with the section's other actions: a second press does nothing, and the row that
//   runs says so. A long import goes on when Settings is left; its outcome is then a toast.
// - The box "Include accounts" is off each time Settings opens, and never stored.
// - The outcome stays under its row until the next one: counts and codes only. The file's text, which
//   may hold passwords, goes to the download and is kept nowhere here.
// - Ticking or unticking the box takes the last export's outcome away: under the warning, the words
//   on a file without the accounts would read as if it had them.
// - Failed: the AppError, which the view shows. Nothing is logged here (the service logs codes).
import type { BackupInput, BackupService } from '@salon/core/app';
import { toAppError, type AccountId, type AppError } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { replaceAccountPath } from '../onboarding/index.ts';
import { exportWords, importWords, type ExportDone, type ImportDone } from './backup-words.ts';
import { saveFile } from './save-file.ts';
import type { BackupRowId, DataRowId, SettingsData, Working } from './types.ts';

export interface BackupModel {
  /** The section's action that runs; null when none. */
  readonly working: ReadableStore<BackupRowId | DataRowId | null>;
  /** The box "Include accounts (contains passwords)". */
  readonly accounts: ReadableStore<boolean>;
  /** Ticks or unticks it, and clears `exported`: that file was made with the box as it was. */
  includeAccounts(on: boolean): void;
  readonly exported: ReadableStore<ExportDone | null>;
  /** Makes the file and saves it with the downloads. The AppError to show, or null. */
  exportLibrary(): Promise<AppError | null>;
  readonly imported: ReadableStore<ImportDone | null>;
  /**
   * Takes the chosen file in. The AppError to show, or null: a refused file is an outcome like
   * another, and an account that was added and didn't open is an error to show beside it.
   */
  importLibrary(file: BackupInput): Promise<AppError | null>;
  /** A saved account's nickname; '' once it is gone. */
  nickname(id: AccountId): string;
  /** The account's Replace details (US-08): the file had another password for it. */
  replace(id: AccountId): void;
  dispose(): void;
}

/**
 * `salon-backup-2026-12-23.json`, by this device's calendar, or
 * `salon-backup-with-passwords-2026-12-23.json` for a file that holds accounts: the one to delete
 * once it is imported. Nothing else in it about the household.
 */
export function backupFileName(at: number, withPasswords: boolean): string {
  const day = new Date(at);
  const two = (n: number): string => String(n).padStart(2, '0');
  const date = `${String(day.getFullYear())}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  return `salon-backup-${withPasswords ? 'with-passwords-' : ''}${date}.json`;
}

export function createBackupModel(
  ctx: AppContext,
  service: BackupService,
  saved: SettingsData['accounts'],
  working: Working,
): BackupModel {
  const accounts = writable(false);
  const exported = writable<ExportDone | null>(null);
  const imported = writable<ImportDone | null>(null);
  let left = false;
  const say = (text: string | undefined): void => {
    if (text !== undefined) ctx.overlays.showToast({ text });
  };
  const words = () => ctx.i18n.translator.get();
  const nickname = (id: AccountId): string =>
    saved.list.get().find((account) => account.id === id)?.nickname ?? '';

  /** Runs one of the two, and gives its error to the view, or to a toast once Settings is left. */
  async function run(row: BackupRowId, act: () => Promise<AppError | null>) {
    if (working.get() !== null) return null;
    working.set(row);
    let error: AppError | null;
    try {
      error = await act();
    } catch (caught) {
      error = { ...toAppError(caught, row), op: row };
    }
    working.set(null);
    if (error === null || !left) return error;
    say(words().t(`errors.op.${row}`));
    return null;
  }

  return {
    working,
    accounts,
    includeAccounts(on) {
      exported.set(null);
      accounts.set(on);
    },
    exported,
    exportLibrary: () =>
      run('export', async () => {
        exported.set(null);
        const asked = accounts.get();
        const { text, ...made } = await service.exportFile({ accounts: asked });
        const file = backupFileName(ctx.clock.now(), made.accounts > 0);
        saveFile(ctx.clock, file, text);
        const done = { file, made };
        // Under the box only while the box says how the file was made: a toast when it was turned
        // meanwhile, as when Settings was left.
        if (left || accounts.get() !== asked) say(exportWords(done, words())[0]);
        else exported.set(done);
        return null;
      }),
    imported,
    importLibrary: (chosen) =>
      run('import', async () => {
        imported.set(null);
        const outcome = await service.importFile(chosen);
        if (outcome.kind === 'failed') return outcome.error;
        imported.set(outcome);
        if (left) {
          say(importWords(outcome, words(), nickname)[0]);
          return null;
        }
        return outcome.kind === 'imported' ? outcome.report.accounts.openError : null;
      }),
    nickname,
    replace: (id) => ctx.navigation.navigate(replaceAccountPath(id)),
    dispose() {
      left = true;
    },
  };
}
