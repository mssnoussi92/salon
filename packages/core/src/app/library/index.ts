// The library's storage (CORE-08; ADR-0007; 03 §5.3, §5.6, §5.7, §6.5): the `salon-library`
// schema and its migrations, the LibraryRepository with tombstones, the web SecretStore, the
// eviction canary, and the retry after the browser aborted an open or a delete. Main thread.
// CORE-11a (accounts) and CORE-11b (LibraryService) build on it; the root wires it.
export {
  LIBRARY_INDEXES,
  LIBRARY_MIGRATIONS,
  LIBRARY_STORES,
  SALON_LIBRARY_VERSION,
  openLibraryDb,
  upgradeSalonLibrary,
  type OpenLibraryDeps,
} from './library-db.ts';
export {
  TOMBSTONE_TTL_MS,
  createLibraryRepository,
  type ImportedRecords,
  type LibraryRepositoryDeps,
  type LibraryStore,
  type StoredRecords,
} from './library-repository.ts';
export { createLibrarySecretStore, type LibrarySecretStoreDeps } from './secret-store.ts';
export {
  BOOT_MARKER_KEY,
  createInstallCanary,
  type BootStorage,
  type InstallCanary,
  type InstallCanaryDeps,
  type InstallCheck,
  type StorageLossReason,
} from './install-canary.ts';
export { STORAGE_ABORT_RETRY_MS, isStorageAbort, retryAfterStorageAbort } from './storage-abort.ts';
// The LibraryService (CORE-11b; 03 §3.5 `library.index`, §4.6): favourites, progress and the
// watched state of the active host in memory, the O(1) badge index, the rows filtered through the
// one visibility rule, the paced progress writes (PLY-01b's seam) and the adult switch.
export {
  CONTINUE_WATCHING_LIMIT,
  PROGRESS_WRITE_GAP_MS,
  createLibraryService,
} from './library-service.ts';
export type {
  BadgeIndex,
  LibraryBadge,
  LibraryService,
  LibraryServiceDeps,
  LibraryState,
  RecordOptions,
} from './service-types.ts';
// The same across the accounts (CORE-11c; ADR-0020 §10): Home's rows under "All accounts" from every
// taking-part library, each record with its account, and any one library.
export {
  createAccountsLibrary,
  type AccountsLibrary,
  type AccountsLibraryDeps,
  type AccountsRecords,
  type OnAccount,
  type OneLibrary,
} from './accounts-library.ts';
// Export and import (US-41): the whole of it in a lazy chunk of the root's.
export { createBackupService } from './backup.ts';
export type {
  BackupExport,
  BackupInput,
  BackupService,
  BackupServiceDeps,
  ImportOutcome,
  ImportRefusal,
  ImportReport,
  PortableSetting,
} from './backup-types.ts';
// The channel watched last on this device (CORE-11e): when it counts, when it is forgotten.
export { LAST_CHANNEL_SETTING, followLastChannel, isLastChannel } from './last-channel.ts';
export { itemOfRecord } from './record-item.ts';
export {
  adultCategoryRule,
  itemSnapshotOf,
  librarySnapshotOf,
  savedNameOf,
  type SnapshotExtras,
} from './snapshot.ts';
