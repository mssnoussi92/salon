// Export and import (US-41, LIB-08) in the composition root: a slot only, in the first download.
// The file's format, Valibot and the merge are a lazy chunk (./backup-service.ts), asked for at each
// call; the browser keeps it once it is loaded. A chunk that doesn't load is an ordinary failure:
// the export rejects, the import answers `failed` and nothing has changed; the next call asks again.
import type { BackupService } from '@salon/core/app';
import { AppFailure, toAppError, type AppError, type OperationId } from '@salon/core/domain';
import type { WebBackupDeps } from './backup-service.ts';

/** The chunk's loader; a test gives its own. */
type LoadBackup = () => Promise<{
  readonly webBackupService: (deps: WebBackupDeps) => BackupService;
}>;

const loadBackup: LoadBackup = () => import('./backup-service.ts');

const failure = (caught: unknown, op: OperationId): AppError => ({
  ...toAppError(caught, op),
  op,
});

export function createBackupSlot(
  deps: WebBackupDeps,
  load: LoadBackup = loadBackup,
): BackupService {
  const service = async (): Promise<BackupService> => (await load()).webBackupService(deps);
  return {
    async exportFile(o) {
      try {
        return await (await service()).exportFile(o);
      } catch (caught) {
        throw new AppFailure(failure(caught, 'export'));
      }
    },
    async importFile(file) {
      try {
        return await (await service()).importFile(file);
      } catch (caught) {
        return { kind: 'failed', error: failure(caught, 'import') };
      }
    },
  };
}
