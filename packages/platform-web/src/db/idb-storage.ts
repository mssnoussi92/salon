// The web StorageFactory over idb (ADR-0007 §1; 03 §3.4.7, §5.7, §6.5). One per thread: the main
// thread opens `salon-library` and `salon-diag`, the data worker `salon-cache`.
import { fail, type OperationId } from '@salon/core/domain';
import {
  DB_NAMES,
  type Clock,
  type Db,
  type DbIndexSpec,
  type DbName,
  type DbSchema,
  type DbStoreSpec,
  type DbTx,
  type StorageFactory,
  type Unsubscribe,
  type UpgradeFn,
} from '@salon/core/ports';
import { deleteDB, openDB, unwrap } from 'idb';
import { toDbFailure } from './errors.ts';
import { createDb, type ClosedBy, type OpenDb } from './idb-db.ts';
import { createTxApi, transactionDone } from './tx-api.ts';

/**
 * How long an open or a delete waits for another connection to let go before it gives up. An
 * open's upgrade isn't timed: once it starts, nothing blocks the open any more.
 */
export const BLOCKED_TIMEOUT_MS = 5_000;

export interface IdbStorageOptions {
  /** Arms the deadline of a blocked open or delete (04 §7.3: timers go through the Clock). */
  readonly clock: Clock;
  /** Default {@link BLOCKED_TIMEOUT_MS}. */
  readonly blockedTimeoutMs?: number;
  /**
   * Another connection (an older Salon tab that didn't let go) holds the database open, so an
   * open with an upgrade, or a delete, waits for it. The app may say "Close other Salon tabs".
   */
  readonly onBlocked?: (name: DbName) => void;
  /**
   * A connection closed without the app asking: another tab upgrades or deletes the database
   * (`versionchange`: this one is now an older build, or was reset), or the browser closed it
   * (`terminated`: site data cleared, a disk error). Every later call on that Db rejects with
   * UNKNOWN; the app should reload.
   */
  readonly onClosed?: (name: DbName, reason: Exclude<ClosedBy, 'closed'>) => void;
}

/** The StorageFactory port plus what "Reset app" needs (US-53 AC2). */
export interface IdbStorage extends StorageFactory {
  /** Closes every connection this factory opened; their later calls reject. */
  closeAll(): void;
  /**
   * Closes this factory's connections to `name`, then deletes the database. Another thread or tab
   * gets a `versionchange` and closes its own. Rejects with UNKNOWN, op `reset-app`.
   */
  deleteDatabase(name: DbName): Promise<void>;
  /**
   * "Reset app": deletes `salon-library`, `salon-cache` and `salon-diag`, in that order. It stops
   * at the first one that fails or stays blocked, so the ones after it are left as they were.
   */
  deleteAll(): Promise<void>;
}

/** What one open learns about its upgrade, read when the open settles. */
interface UpgradeRun {
  state: 'none' | 'running' | 'done' | 'failed';
  /** What the UpgradeFn rejected with: it wins over the abort it causes. */
  error?: unknown;
  /** Why the version-change transaction ended badly (quota at its commit shows only here). */
  txError?: unknown;
}

const noop = (): void => undefined;

/** Kept by an older build as a newer one left it (ports/storage.ts `StorageFactory`). */
const opensNewer = (name: DbName): boolean => name !== 'salon-cache';

/**
 * Opens `name` at the version it has, with no upgrade. Never makes it: if it went away meanwhile
 * ("Reset app" in another tab), an empty database without a store would stand in its place for good,
 * so its creation is undone and the open fails with AbortError, which `openLibraryDb` tries again.
 */
function openAsFound(name: DbName): Promise<IDBDatabase> {
  return openDB(name, undefined, {
    upgrade(_database, _oldVersion, _newVersion, transaction) {
      transaction.done.catch(noop);
      transaction.abort();
    },
  }).then((database) => unwrap(database));
}

function toKeyPath(path: string | readonly string[]): string | string[] {
  return typeof path === 'string' ? path : [...path];
}

/** Inside an upgrade the app is starting: a failed call reports op `start` (quota excepted). */
const UPGRADE_OPS = { read: 'start', write: 'start' } as const;

/** DbSchema plus DbTx over the version-change transaction, for one UpgradeFn run. */
function createUpgradeTx(database: IDBDatabase, transaction: IDBTransaction): DbTx & DbSchema {
  return {
    ...createTxApi(transaction, UPGRADE_OPS),
    get storeNames(): readonly string[] {
      return Array.from(database.objectStoreNames);
    },
    createStore(name: string, spec: DbStoreSpec): void {
      database.createObjectStore(name, {
        keyPath: toKeyPath(spec.keyPath),
        autoIncrement: spec.autoIncrement ?? false,
      });
    },
    deleteStore(name: string): void {
      database.deleteObjectStore(name);
    },
    createIndex(store: string, name: string, spec: DbIndexSpec): void {
      transaction.objectStore(store).createIndex(name, toKeyPath(spec.keyPath), {
        unique: spec.unique ?? false,
        multiEntry: spec.multiEntry ?? false,
      });
    },
    deleteIndex(store: string, name: string): void {
      transaction.objectStore(store).deleteIndex(name);
    },
  };
}

/** Starts `upgrade` inside `onupgradeneeded` and records how it ends in `run`. */
function runUpgrade(
  upgrade: UpgradeFn,
  run: UpgradeRun,
  database: IDBDatabase,
  transaction: IDBTransaction,
  oldVersion: number,
  newVersion: number,
): void {
  run.state = 'running';
  let ran: Promise<void>;
  try {
    ran = upgrade(createUpgradeTx(database, transaction), oldVersion, newVersion);
  } catch (caught) {
    ran = Promise.reject(toDbFailure(caught, 'start'));
  }
  ran.then(
    () => {
      run.state = 'done';
    },
    (caught: unknown) => {
      run.state = 'failed';
      run.error = caught;
      // All or nothing (03 §5.7): aborting the version-change transaction keeps the old version.
      try {
        transaction.abort();
      } catch {
        // The transaction already ended; the open reports why.
      }
    },
  );
}

export function createIdbStorage(options: IdbStorageOptions): IdbStorage {
  const { clock, blockedTimeoutMs = BLOCKED_TIMEOUT_MS, onBlocked, onClosed } = options;
  /** The connections this factory opened and still holds, with their database. */
  const live = new Map<OpenDb, DbName>();

  /**
   * Runs an open or a delete. If another connection blocks it for longer than the deadline, the
   * promise rejects with UNKNOWN for `op`. The deadline runs from the first `blocked` call until
   * `unblocked` (an open's upgrade starts) or the request settles, so a long upgrade after a short
   * block still opens. The request itself can't be withdrawn, so a result that comes after the
   * deadline goes to `late` (an open closes the connection it got).
   */
  function untilUnblocked<T>(
    name: DbName,
    op: OperationId,
    start: (blocked: () => void, unblocked: () => void) => Promise<T>,
    late: (value: T) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let gaveUp = false;
      let cancel: Unsubscribe | undefined;
      const blocked = (): void => {
        onBlocked?.(name);
        if (cancel !== undefined) return;
        cancel = clock.after(blockedTimeoutMs, () => {
          gaveUp = true;
          reject(fail('UNKNOWN', op, { details: 'IndexedDB blocked' }));
        });
      };
      // IndexedDB fires `blocked` only before `upgradeneeded`, so nothing re-arms the deadline.
      const unblocked = (): void => {
        // A deadline that already fired stays fired: the open was refused, `late` closes it.
        if (!gaveUp) cancel?.();
      };
      let started: Promise<T>;
      try {
        started = start(blocked, unblocked);
      } catch (caught) {
        // `indexedDB.open` throws at once on a bad version, or where IndexedDB is missing.
        reject(toDbFailure(caught, op));
        return;
      }
      started.then(
        (value) => {
          cancel?.();
          if (gaveUp) late(value);
          else resolve(value);
        },
        (caught: unknown) => {
          cancel?.();
          if (!gaveUp) reject(toDbFailure(caught, op));
        },
      );
    });
  }

  function track(name: DbName, connection: IDBDatabase): Db {
    const db = createDb(connection, (gone) => {
      live.delete(gone);
    });
    live.set(db, name);
    const lost = (reason: Exclude<ClosedBy, 'closed'>) => (): void => {
      if (db.closedBy !== null) return;
      db.shut(reason);
      onClosed?.(name, reason);
    };
    // Close at once so the other connection's upgrade or delete isn't blocked by this one.
    connection.addEventListener('versionchange', lost('versionchange'));
    connection.addEventListener('close', lost('terminated'));
    return db;
  }

  async function open(name: DbName, version: number, upgrade: UpgradeFn): Promise<Db> {
    const run: UpgradeRun = { state: 'none' };
    const start = (blocked: () => void, unblocked: () => void): Promise<IDBDatabase> =>
      openDB(name, version, {
        blocked,
        upgrade(database, oldVersion, newVersion, transaction) {
          // `upgradeneeded` fires once every other connection let go: the block is over, and the
          // upgrade (a library migration on a slow TV) takes as long as it needs.
          unblocked();
          // idb made a `done` promise when it wrapped this transaction; an aborted upgrade would
          // leave it rejected with nobody listening. The cause is read from transactionDone.
          transaction.done.catch(noop);
          const rawTx = unwrap(transaction);
          transactionDone(rawTx).catch((caught: unknown) => {
            run.txError = caught;
          });
          runUpgrade(upgrade, run, unwrap(database), rawTx, oldVersion, newVersion ?? version);
        },
      }).then((database) => unwrap(database));

    let connection: IDBDatabase;
    try {
      connection = await untilUnblocked(name, 'start', start, (late) => {
        late.close();
      });
    } catch (caught) {
      if (run.state === 'failed') throw toDbFailure(run.error, 'start');
      const failure = toDbFailure(run.txError ?? caught, 'start');
      if (failure.error.details !== 'IndexedDB VersionError' || !opensNewer(name)) throw failure;
      // This build is the older one (a rollback): the database is the household's, as it is.
      const late = (found: IDBDatabase): void => found.close();
      connection = await untilUnblocked(name, 'start', () => openAsFound(name), late);
    }
    if (run.state === 'running' || run.state === 'failed') {
      // The UpgradeFn awaited something other than a DbTx call, so the version-change transaction
      // committed under it (ports/storage.ts). Refuse the half-upgraded database.
      connection.close();
      if (run.state === 'failed') throw toDbFailure(run.error, 'start');
      throw fail('UNKNOWN', 'start', { details: 'IndexedDB upgrade outlived its transaction' });
    }
    return track(name, connection);
  }

  async function deleteDatabase(name: DbName): Promise<void> {
    for (const [db, dbName] of [...live]) if (dbName === name) db.shut('closed');
    await untilUnblocked(name, 'reset-app', (blocked) => deleteDB(name, { blocked }), noop);
  }

  return {
    open,
    deleteDatabase,
    async deleteAll(): Promise<void> {
      for (const name of DB_NAMES) await deleteDatabase(name);
    },
    closeAll(): void {
      for (const db of [...live.keys()]) db.shut('closed');
    },
  };
}
