// DbTx over one IndexedDB transaction (ports/storage.ts). The transaction is the raw IDB one, so
// the DOM types say exactly what each store call returns; idb's `wrap` turns each request into a
// promise. Every call rejects with an AppFailure (errors.ts), never with a DOMException.
import type { OperationId } from '@salon/core/domain';
import type { DbKey, DbQuery, DbTx } from '@salon/core/ports';
import { wrap } from 'idb';
import { OP_BY_KIND, toDbFailure, type DbOpKind } from './errors.ts';
import { toIdbKey, toIdbRange } from './keys.ts';

/** Runs one store call; a synchronous throw (unknown store, bad key) rejects like a failed request. */
async function run<R>(op: OperationId, call: () => Promise<R>): Promise<R> {
  try {
    return await call();
  } catch (caught) {
    throw toDbFailure(caught, op);
  }
}

/** The largest count getAll takes (an unsigned long); it throws on anything above. */
const MAX_COUNT = 2 ** 32 - 1;

/**
 * The port's `limit` as a whole count, so both read paths agree: undefined for "no limit" (also
 * `Infinity` and anything getAll would throw on), 0 for "nothing". getAll truncates a fraction and
 * reads a count of 0 as "no limit", so 0.5 would return everything; NaN and negatives give nothing.
 */
function toCount(limit: number | undefined): number | undefined {
  if (limit === undefined || limit > MAX_COUNT) return undefined;
  return limit > 0 ? Math.floor(limit) : 0;
}

/** Newest first: a cursor walking backwards, stopping at `limit` (getAll can't go backwards). */
function readBackwards(
  request: IDBRequest<IDBCursorWithValue | null>,
  limit: number | undefined,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const values: unknown[] = [];
    request.addEventListener('success', () => {
      const cursor = request.result;
      if (cursor === null) {
        resolve(values);
        return;
      }
      values.push(cursor.value);
      if (limit !== undefined && values.length >= limit) resolve(values);
      else cursor.continue();
    });
    request.addEventListener('error', () => {
      reject(request.error ?? new DOMException('Unknown error', 'UnknownError'));
    });
  });
}

/**
 * Settles when `tx` ends: resolves on `complete`; rejects on `abort` with the transaction's error
 * (the request that failed, or QuotaExceededError at commit), or an AbortError when code aborted
 * it. Call it right after creating the transaction. (idb's `done` rejects at the first request
 * error, before IndexedDB records the cause, so it would report every cause as AbortError.)
 */
export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.addEventListener('complete', () => {
      resolve();
    });
    tx.addEventListener('abort', () => {
      reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
    });
  });
}

/**
 * Store calls inside `tx`. Values are structured-clone data as the caller stored them; the port is
 * generic, so `T` is the caller's word for what it put there (the only casts in this file). `ops`
 * names what the app was doing when a call fails (an upgrade reports `start` for both).
 */
export function createTxApi(
  tx: IDBTransaction,
  ops: Readonly<Record<DbOpKind, OperationId>> = OP_BY_KIND,
): DbTx {
  const { read, write } = ops;
  return {
    get<T>(store: string, key: DbKey): Promise<T | undefined> {
      return run(read, async () => {
        const value: unknown = await wrap(tx.objectStore(store).get(toIdbKey(key)));
        return value as T | undefined;
      });
    },

    put<T>(store: string, value: T): Promise<void> {
      return run(write, async () => {
        await wrap(tx.objectStore(store).put(value));
      });
    },

    delete(store: string, key: DbKey): Promise<void> {
      return run(write, async () => {
        await wrap(tx.objectStore(store).delete(toIdbKey(key)));
      });
    },

    query<T>(store: string, query: DbQuery = {}): Promise<T[]> {
      return run(read, async () => {
        const { index, range, reverse = false } = query;
        const limit = toCount(query.limit);
        // IndexedDB reads a count of 0 as "no limit"; the port means "nothing".
        if (limit === 0) return [];
        const objectStore = tx.objectStore(store);
        const source = index === undefined ? objectStore : objectStore.index(index);
        const keyRange = toIdbRange(range);
        const values: unknown[] = reverse
          ? await readBackwards(source.openCursor(keyRange, 'prev'), limit)
          : await wrap(source.getAll(keyRange, limit));
        return values as T[];
      });
    },

    clear(store: string): Promise<void> {
      return run(write, async () => {
        await wrap(tx.objectStore(store).clear());
      });
    },
  };
}
