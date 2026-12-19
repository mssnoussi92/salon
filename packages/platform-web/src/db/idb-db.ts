// Db over one open IndexedDB connection (ports/storage.ts; ADR-0007 §1).
import { fail } from '@salon/core/domain';
import type { Db, DbKey, DbQuery, DbTx } from '@salon/core/ports';
import { OP_BY_KIND, toDbFailure } from './errors.ts';
import { createTxApi, transactionDone } from './tx-api.ts';

/**
 * Why the connection is gone: the app closed it, another connection needed it closed (a newer
 * build or "Reset app" in another tab: `versionchange`), or the browser closed it (site data
 * cleared, the disk failed: `terminated`).
 */
export type ClosedBy = 'closed' | 'versionchange' | 'terminated';

/** The adapter's own handle: a Db plus what the factory needs to close it for a reason. */
export interface OpenDb extends Db {
  /** `null` while the connection is open. */
  readonly closedBy: ClosedBy | null;
  /** Closes the connection; every later call rejects. Idempotent: the first reason stays. */
  shut(reason: ClosedBy): void;
}

const noop = (): void => undefined;

function abortQuietly(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch {
    // Already committed or aborted (an InvalidStateError): nothing left to undo.
  }
}

/** Wraps `connection`; `onShut` runs once, whatever closed it. */
export function createDb(connection: IDBDatabase, onShut: (db: OpenDb) => void): OpenDb {
  let closedBy: ClosedBy | null = null;

  async function tx<R>(
    stores: readonly string[],
    mode: 'readonly' | 'readwrite',
    fn: (t: DbTx) => Promise<R>,
  ): Promise<R> {
    const op = OP_BY_KIND[mode === 'readonly' ? 'read' : 'write'];
    if (closedBy !== null) throw fail('UNKNOWN', op, { details: 'IndexedDB connection closed' });
    let transaction: IDBTransaction;
    try {
      transaction = connection.transaction([...stores], mode);
    } catch (caught) {
      throw toDbFailure(caught, op);
    }
    // Rejects on abort, quota at commit included. Handled at once so an early abort is never an
    // unhandled rejection; awaited below.
    const done = transactionDone(transaction);
    done.catch(noop);
    let result: R;
    try {
      result = await fn(createTxApi(transaction));
    } catch (caught) {
      // All or nothing: `fn` failed, so nothing it wrote stays. Its own error goes back as is.
      abortQuietly(transaction);
      await done.catch(noop);
      throw caught;
    }
    try {
      await done;
    } catch (caught) {
      throw toDbFailure(caught, op);
    }
    return result;
  }

  const db: OpenDb = {
    get closedBy() {
      return closedBy;
    },
    shut(reason: ClosedBy): void {
      if (closedBy !== null) return;
      closedBy = reason;
      // Lets the running transactions finish, then frees the database for the other connection.
      connection.close();
      onShut(db);
    },
    tx,
    get<T>(store: string, key: DbKey): Promise<T | undefined> {
      return tx([store], 'readonly', (t) => t.get<T>(store, key));
    },
    put<T>(store: string, value: T): Promise<void> {
      return tx([store], 'readwrite', (t) => t.put(store, value));
    },
    delete(store: string, key: DbKey): Promise<void> {
      return tx([store], 'readwrite', (t) => t.delete(store, key));
    },
    query<T>(store: string, query?: DbQuery): Promise<T[]> {
      return tx([store], 'readonly', (t) => t.query<T>(store, query));
    },
    clear(store: string): Promise<void> {
      return tx([store], 'readwrite', (t) => t.clear(store));
    },
    close(): void {
      db.shut('closed');
    },
  };
  return db;
}
