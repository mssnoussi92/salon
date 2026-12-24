// The `salon-diag` database (CORE-03; 03 §5.3, §6.6; ADR-0007 §1): ring buffers on the main
// thread, written only through the frozen `Db` port (the idb adapter is CORE-07a).
//
// A ring store holds fixed slots: entry number `seq` goes to slot `seq % capacity`, so the store
// never grows past its capacity and a write never deletes. A head record at slot -1 holds the
// next `seq`; it is read and written in the same transaction as the entries, so two tabs writing
// at once each get their own numbers. Reading keeps the records of the last `capacity` numbers,
// oldest first.
import type { Db, StorageFactory, UpgradeFn } from '../../ports/index.ts';

/**
 * Bump it to change a store: `salon-diag` is dropped and recreated, never migrated (03 §5.3).
 * 2: the keys of whole sessions that version 1 kept are gone; only Diagnostics' key test records
 * keys now (US-52b; US-52 AC5).
 */
export const SALON_DIAG_VERSION = 2;

/** 03 §5.3: the last 200 log entries, 50 perf events (DIAG-10) and 50 key events (DIAG-05). */
export const DIAG_RING_CAPACITY = { logs: 200, perf: 50, keys: 50 } as const;
export type DiagRingStore = keyof typeof DIAG_RING_CAPACITY;
/** Plays started and failed by code (M8): CORE-14 writes it, keyed by `key`. */
export const DIAG_COUNTERS_STORE = 'counters';

const HEAD_SLOT = -1;
const RING_STORES = Object.keys(DIAG_RING_CAPACITY);

/** Drops every store and creates the current ones: diagnostics are never worth a migration. */
export const upgradeSalonDiag: UpgradeFn = (tx) => {
  for (const name of [...tx.storeNames]) tx.deleteStore(name);
  for (const name of RING_STORES) tx.createStore(name, { keyPath: 'slot' });
  tx.createStore(DIAG_COUNTERS_STORE, { keyPath: 'key' });
  return Promise.resolve();
};

/** Opens `salon-diag` at the current version (main thread). */
export function openDiagDb(storage: StorageFactory): Promise<Db> {
  return storage.open('salon-diag', SALON_DIAG_VERSION, upgradeSalonDiag);
}

export interface DiagRing<T> {
  readonly capacity: number;
  /** Writes the values in one transaction, oldest first; only the last `capacity` of them count. */
  append(values: readonly T[]): Promise<void>;
  /**
   * The kept values, oldest first. `unknown`: they come from storage, so the caller checks their
   * shape (the log persistence redacts each entry again).
   */
  readAll(): Promise<unknown[]>;
  clear(): Promise<void>;
}

interface SlotRecord {
  readonly slot: number;
  readonly seq: number;
  readonly value: unknown;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** The next `seq` from the head record; 0 when there is none or it is damaged. */
function nextSeq(head: unknown): number {
  if (typeof head !== 'object' || head === null) return 0;
  const seq: unknown = Reflect.get(head, 'seq');
  return isCount(seq) ? seq : 0;
}

function isSlotRecord(value: unknown): value is SlotRecord {
  return (
    typeof value === 'object' &&
    value !== null &&
    isCount(Reflect.get(value, 'slot')) &&
    isCount(Reflect.get(value, 'seq')) &&
    'value' in value
  );
}

/** The ring in one of the `salon-diag` ring stores. Rejections are the `Db` adapter's AppFailures. */
export function createDiagRing<T>(db: Db, store: DiagRingStore): DiagRing<T> {
  const capacity = DIAG_RING_CAPACITY[store];
  return {
    capacity,
    append(values) {
      if (values.length === 0) return Promise.resolve();
      const kept = values.slice(-capacity);
      return db.tx([store], 'readwrite', async (t) => {
        let seq = nextSeq(await t.get<unknown>(store, HEAD_SLOT));
        for (const value of kept) {
          await t.put<SlotRecord>(store, { slot: seq % capacity, seq, value });
          seq += 1;
        }
        await t.put(store, { slot: HEAD_SLOT, seq });
      });
    },
    readAll() {
      return db.tx([store], 'readonly', async (t) => {
        const head = nextSeq(await t.get<unknown>(store, HEAD_SLOT));
        const records = await t.query<unknown>(store, { range: { lower: 0 } });
        return records
          .filter(isSlotRecord)
          .filter((record) => record.seq < head && record.seq >= head - capacity)
          .sort((a, b) => a.seq - b.seq)
          .map((record) => record.value);
      });
    },
    clear() {
      return db.clear(store);
    },
  };
}
