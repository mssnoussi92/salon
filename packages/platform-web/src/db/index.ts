// platform-web/db (L2, CORE-07a): IndexedDB behind the frozen Db and StorageFactory ports
// (ADR-0007; 03 §3.4.7). The composition root and the data worker each make one factory.
export { BLOCKED_TIMEOUT_MS, createIdbStorage } from './idb-storage.ts';
export type { IdbStorage, IdbStorageOptions } from './idb-storage.ts';
export type { ClosedBy } from './idb-db.ts';
