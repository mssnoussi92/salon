// The BackupService (US-41, LIB-08; 03 §5.4; docs/briefs/US-41.md): the household's library, its
// language choices and its settings in one file, and back. Main thread, without a screen; the root
// loads it as a lazy part (apps/web/src/backup.ts), Valibot with it.
import { failAs } from '../accounts/rules.ts';
import { exportBackup } from './backup-export.ts';
import { importBackup } from './backup-import.ts';
import type { BackupService, BackupServiceDeps } from './backup-types.ts';

export function createBackupService(deps: BackupServiceDeps): BackupService {
  return {
    async exportFile({ accounts = false } = {}) {
      try {
        return await exportBackup(deps, accounts);
      } catch (caught) {
        const failure = failAs(caught, 'export');
        deps.log.warn('export: no file was made', { code: failure.error.code });
        throw failure;
      }
    },
    importFile: (file) => importBackup(file, deps),
  };
}
