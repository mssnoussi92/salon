// The salon-diag ring stores against an in-memory fake of the frozen Db port (the idb adapter,
// CORE-07a, isn't merged). The fake runs transactions one after the other, as IndexedDB does for
// overlapping read-write ones, and rolls a failed one back.
import { describe, expect, it, vi } from 'vitest';
import type {
  Db,
  DbKey,
  DbQuery,
  DbSchema,
  DbTx,
  LogEntry,
  StorageFactory,
} from '../../ports/index.ts';
import {
  DIAG_COUNTERS_STORE,
  DIAG_RING_CAPACITY,
  SALON_DIAG_VERSION,
  createDiagRing,
  openDiagDb,
  upgradeSalonDiag,
} from './diag-db.ts';
import { createLogPersistence } from './log-persistence.ts';
import { createLogger } from './logger.ts';

type Row = Readonly<Record<string, unknown>>;

/** A plain-data copy, the way IndexedDB clones what it stores. */
const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/** The rings are keyed by number (their slot); the fake takes nothing else. */
function slotKey(key: unknown): number {
  if (typeof key !== 'number') throw new Error('the fake takes number keys only');
  return key;
}

function memoryDb(keyPaths: Readonly<Record<string, string>>) {
  let data = new Map(Object.keys(keyPaths).map((name) => [name, new Map<number, Row>()]));
  let queue: Promise<unknown> = Promise.resolve();
  let failWrites = false;
  const table = (store: string): Map<number, Row> => {
    const rows = data.get(store);
    if (rows === undefined) throw new Error(`no store ${store}`);
    return rows;
  };
  const ops: DbTx = {
    get: <T>(store: string, key: DbKey) =>
      Promise.resolve(clone(table(store).get(slotKey(key))) as T | undefined),
    put<T>(store: string, value: T) {
      if (failWrites) return Promise.reject(new Error('write refused'));
      const row = clone(value) as Row;
      table(store).set(slotKey(row[keyPaths[store] ?? '']), row);
      return Promise.resolve();
    },
    delete(store, key) {
      table(store).delete(slotKey(key));
      return Promise.resolve();
    },
    query<T>(store: string, query: DbQuery = {}) {
      const range = query.range ?? {};
      const lower = 'lower' in range && range.lower !== undefined ? slotKey(range.lower) : null;
      const rows = [...table(store).entries()]
        .filter(([key]) => lower === null || key >= lower)
        .sort(([a], [b]) => a - b)
        .map(([, row]) => clone(row) as T);
      return Promise.resolve(rows);
    },
    clear(store) {
      table(store).clear();
      return Promise.resolve();
    },
  };
  const db: Db = {
    ...ops,
    tx<R>(
      _stores: readonly string[],
      _mode: 'readonly' | 'readwrite',
      fn: (t: DbTx) => Promise<R>,
    ): Promise<R> {
      const run = queue.then(async () => {
        const before = new Map([...data].map(([name, rows]) => [name, new Map(rows)]));
        try {
          return await fn(ops);
        } catch (caught) {
          data = before;
          throw caught;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
    close: () => undefined,
  };
  return {
    db,
    rows: (store: string): Row[] => [...table(store).values()],
    raw: (store: string, row: Row): void => void table(store).set(slotKey(row['slot']), row),
    failWrites(on: boolean): void {
      failWrites = on;
    },
  };
}

const ringStores = { logs: 'slot', perf: 'slot', keys: 'slot', counters: 'key' };

describe('upgradeSalonDiag', () => {
  it('drops every store and creates the three rings keyed by slot and the counters keyed by key', async () => {
    const storeNames = ['old', 'logs'];
    const calls: string[] = [];
    const tx: DbTx & DbSchema = {
      ...memoryDb({}).db,
      storeNames,
      deleteStore(name) {
        storeNames.splice(storeNames.indexOf(name), 1);
        calls.push(`delete ${name}`);
      },
      createStore(name, spec) {
        calls.push(`create ${name} ${JSON.stringify(spec)}`);
      },
      createIndex: vi.fn(),
      deleteIndex: vi.fn(),
    };
    await upgradeSalonDiag(tx, 0, SALON_DIAG_VERSION);
    expect(calls).toEqual([
      'delete old',
      'delete logs',
      'create logs {"keyPath":"slot"}',
      'create perf {"keyPath":"slot"}',
      'create keys {"keyPath":"slot"}',
      `create ${DIAG_COUNTERS_STORE} {"keyPath":"key"}`,
    ]);
  });

  it('is what openDiagDb opens salon-diag with', async () => {
    const { db } = memoryDb(ringStores);
    const open = vi.fn<StorageFactory['open']>(() => Promise.resolve(db));
    await expect(openDiagDb({ open })).resolves.toBe(db);
    expect(open).toHaveBeenCalledWith('salon-diag', SALON_DIAG_VERSION, upgradeSalonDiag);
  });
});

describe('createDiagRing', () => {
  it('keeps the last 200 log entries across appends, oldest first, in at most 201 records', async () => {
    const fake = memoryDb(ringStores);
    const ring = createDiagRing<string>(fake.db, 'logs');
    expect(ring.capacity).toBe(DIAG_RING_CAPACITY.logs);
    for (let batch = 0; batch < 5; batch += 1) {
      await ring.append(Array.from({ length: 70 }, (_, i) => `e${batch * 70 + i}`));
    }
    const kept = await ring.readAll();
    expect(kept).toHaveLength(200);
    expect(kept[0]).toBe('e150');
    expect(kept[199]).toBe('e349');
    expect(fake.rows('logs')).toHaveLength(201);
  });

  it('writes only the last capacity values of one large append, and nothing for an empty one', async () => {
    const fake = memoryDb(ringStores);
    const tx = vi.spyOn(fake.db, 'tx');
    const ring = createDiagRing<number>(fake.db, 'perf');
    await ring.append([]);
    expect(tx).not.toHaveBeenCalled();
    await ring.append(Array.from({ length: 120 }, (_, i) => i));
    expect(await ring.readAll()).toEqual(Array.from({ length: 50 }, (_, i) => 70 + i));
    expect(fake.rows('perf')).toHaveLength(51);
  });

  it('gives two writers at once (two tabs) their own numbers', async () => {
    const fake = memoryDb(ringStores);
    const tabA = createDiagRing<string>(fake.db, 'keys');
    const tabB = createDiagRing<string>(fake.db, 'keys');
    await Promise.all([tabA.append(['a1', 'a2']), tabB.append(['b1']), tabA.append(['a3'])]);
    expect(await tabB.readAll()).toEqual(['a1', 'a2', 'b1', 'a3']);
  });

  it('starts again from a damaged head, skips damaged records, and clears', async () => {
    const fake = memoryDb(ringStores);
    const ring = createDiagRing<string>(fake.db, 'logs');
    fake.raw('logs', { slot: -1, seq: 'x' });
    fake.raw('logs', { slot: 7, seq: 'x', value: 'junk' });
    fake.raw('logs', { slot: 8, seq: 1 });
    await ring.append(['first']);
    expect(await ring.readAll()).toEqual(['first']);
    await ring.clear();
    expect(await ring.readAll()).toEqual([]);
    expect(fake.rows('logs')).toEqual([]);
  });

  it('writes all or nothing: a refused write leaves the ring as it was and rejects', async () => {
    const fake = memoryDb(ringStores);
    const ring = createDiagRing<string>(fake.db, 'logs');
    await ring.append(['kept']);
    fake.failWrites(true);
    await expect(ring.append(['lost'])).rejects.toThrow('write refused');
    fake.failWrites(false);
    await ring.append(['next']);
    expect(await ring.readAll()).toEqual(['kept', 'next']);
  });
});

describe('logger, persistence and the logs ring together', () => {
  it('stores no secret, and gives a later session the redacted history', async () => {
    const fake = memoryDb(ringStores);
    const clock = { now: () => 1, after: () => () => undefined };
    const session = () => {
      const log = createLogger({ thread: 'main', clock });
      const ring = createDiagRing<LogEntry>(fake.db, 'logs');
      return { log, persistence: createLogPersistence({ logger: log, ring, clock }) };
    };

    // A new account is validated, logged, then saved: its secrets reach the redactor late.
    const first = session();
    first.log.info('validating zqDRAFT at http://provider.example:8080/live/zqDRAFT/zqPW/1.ts');
    first.log.ingest({
      at: 2,
      level: 'error',
      thread: 'worker',
      message: '{"username":"zqDRAFT","password":"zqPW"} from player_api.php?password=zqPW',
    });
    first.log.setSecrets(['zqDRAFT', 'zqPW']);
    first.log.warn('saved zqDRAFT', { password: 'zqPW' });
    await first.persistence.flush();
    expect(JSON.stringify(fake.rows('logs'))).not.toMatch(/zq/i);

    const second = session();
    second.log.setSecrets(['zqDRAFT', 'zqPW']);
    const history = await second.persistence.history();
    expect(history.map((entry) => entry.message)).toEqual([
      'validating ••• at http://provider.example:8080/live/U•••/•••/1.ts',
      '{"username":"•••","password":"•••"} from player_api.php?password=•••',
      'saved •••',
    ]);
    expect(history[1]?.thread).toBe('worker');
  });
});
