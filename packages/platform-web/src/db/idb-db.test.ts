// The Db and DbTx ports over a real IndexedDB in Chromium (04 §6.1 "Browser adapter"): every call,
// keys and ranges, `tx` all or nothing, and the storage errors (ports/storage.ts; CORE-07a).
import { AppFailure, fail } from '@salon/core/domain';
import type { Db, DbName, DbQuery, UpgradeFn } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { createIdbStorage, type IdbStorage } from './idb-storage.ts';
import { manualClock, nextTask, rejection, testDbName } from './test-support.ts';

interface Row {
  readonly id: string;
  readonly kind: string;
  readonly at: number;
  readonly slug?: string;
  readonly payload?: Uint8Array;
}

/** A store keyed by `id` with an index by kind and time and a unique one, and a compound key. */
const schema: UpgradeFn = (tx) => {
  tx.createStore('rows', { keyPath: 'id' });
  tx.createIndex('rows', 'by_kind_at', { keyPath: ['kind', 'at'] });
  tx.createIndex('rows', 'by_slug', { keyPath: 'slug', unique: true });
  tx.createStore('pairs', { keyPath: ['accountId', 'kind', 'categoryId'] });
  return Promise.resolve();
};

const ROWS: readonly Row[] = [
  { id: 'a', kind: 'movie', at: 3 },
  { id: 'b', kind: 'series', at: 1 },
  { id: 'c', kind: 'movie', at: 1 },
  { id: 'd', kind: 'movie', at: 2 },
  { id: 'e', kind: 'live', at: 5 },
];

let storage: IdbStorage;
let dbName: DbName;
let db: Db;

beforeEach(async () => {
  storage = createIdbStorage({ clock: manualClock() });
  dbName = testDbName('db');
  db = await storage.open(dbName, 1, schema);
});

afterEach(async () => {
  await storage.deleteDatabase(dbName);
});

async function seed(): Promise<void> {
  await db.tx(['rows'], 'readwrite', async (t) => {
    for (const row of ROWS) await t.put('rows', row);
  });
}

const ids = (rows: readonly Row[]): string[] => rows.map((row) => row.id);

describe('one call, one transaction', () => {
  it('puts, gets, replaces and deletes a record', async () => {
    await db.put<Row>('rows', { id: 'a', kind: 'movie', at: 1 });
    expect(await db.get<Row>('rows', 'a')).toEqual({ id: 'a', kind: 'movie', at: 1 });
    await db.put<Row>('rows', { id: 'a', kind: 'movie', at: 2 });
    expect(await db.get<Row>('rows', 'a')).toMatchObject({ at: 2 });
    await db.delete('rows', 'a');
    expect(await db.get('rows', 'a')).toBeUndefined();
  });

  it('reads and deletes by a compound key (a missing part is stored as "")', async () => {
    const pair = { accountId: 'acc-1', kind: 'movie', categoryId: '' };
    await db.put('pairs', pair);
    expect(await db.get('pairs', ['acc-1', 'movie', ''])).toEqual(pair);
    expect(await db.get('pairs', ['acc-1', 'movie', '7'])).toBeUndefined();
    await db.delete('pairs', ['acc-1', 'movie', '']);
    expect(await db.query('pairs')).toEqual([]);
  });

  it('clears one store and leaves the others', async () => {
    await seed();
    await db.put('pairs', { accountId: 'acc-1', kind: 'live', categoryId: '1' });
    await db.clear('rows');
    expect(await db.query('rows')).toEqual([]);
    expect(await db.query('pairs')).toHaveLength(1);
  });
});

describe('query: store or index, range, limit, reverse', () => {
  beforeEach(seed);

  const cases: readonly (readonly [string, DbQuery | undefined, readonly string[]])[] = [
    ['everything, in key order', undefined, ['a', 'b', 'c', 'd', 'e']],
    ['only one key', { range: { only: 'c' } }, ['c']],
    ['from a key', { range: { lower: 'c' } }, ['c', 'd', 'e']],
    ['after a key', { range: { lower: 'c', lowerOpen: true } }, ['d', 'e']],
    ['up to a key', { range: { upper: 'b' } }, ['a', 'b']],
    ['before a key', { range: { upper: 'b', upperOpen: true } }, ['a']],
    ['between keys', { range: { lower: 'b', upper: 'd' } }, ['b', 'c', 'd']],
    [
      'between, both open',
      { range: { lower: 'b', upper: 'd', lowerOpen: true, upperOpen: true } },
      ['c'],
    ],
    ['an empty range object', { range: {} }, ['a', 'b', 'c', 'd', 'e']],
    ['a limit', { limit: 2 }, ['a', 'b']],
    ['a limit of 0 (nothing, not "no limit")', { limit: 0 }, []],
    ['a fractional limit, whole records only', { limit: 2.5 }, ['a', 'b']],
    ['a limit under 1 (nothing, not "no limit")', { limit: 0.5 }, []],
    ['a negative limit (nothing)', { limit: -1 }, []],
    ['a NaN limit (nothing)', { limit: Number.NaN }, []],
    ['an infinite limit (no limit)', { limit: Infinity }, ['a', 'b', 'c', 'd', 'e']],
    ['a limit above an unsigned long (no limit)', { limit: 2 ** 32 }, ['a', 'b', 'c', 'd', 'e']],
    ['newest first', { reverse: true }, ['e', 'd', 'c', 'b', 'a']],
    ['newest first, limited', { reverse: true, limit: 2 }, ['e', 'd']],
    ['newest first, a fractional limit', { reverse: true, limit: 2.5 }, ['e', 'd']],
    ['newest first, a limit under 1', { reverse: true, limit: 0.5 }, []],
    [
      'newest first, an infinite limit',
      { reverse: true, limit: Infinity },
      ['e', 'd', 'c', 'b', 'a'],
    ],
    ['newest first, in a range', { reverse: true, range: { upper: 'c' } }, ['c', 'b', 'a']],
    [
      'an index by kind and time',
      { index: 'by_kind_at', range: { lower: ['movie', 0], upper: ['movie', Infinity] } },
      ['c', 'd', 'a'],
    ],
    [
      'an index, newest first, limited (Continue watching)',
      {
        index: 'by_kind_at',
        range: { lower: ['movie', 0], upper: ['movie', Infinity] },
        reverse: true,
        limit: 2,
      },
      ['a', 'd'],
    ],
    ['an index, nothing in range', { index: 'by_kind_at', range: { only: ['vod', 1] } }, []],
  ];

  it.each(cases)('%s', async (_label, query, expected) => {
    expect(ids(await db.query<Row>('rows', query))).toEqual(expected);
  });

  it('reads backwards over an empty store', async () => {
    await db.clear('rows');
    expect(await db.query('rows', { reverse: true })).toEqual([]);
  });
});

describe('tx: all or nothing', () => {
  it('commits writes to several stores together', async () => {
    const result = await db.tx(['rows', 'pairs'], 'readwrite', async (t) => {
      await t.put<Row>('rows', { id: 'a', kind: 'movie', at: 1 });
      await t.put('pairs', { accountId: 'acc-1', kind: 'movie', categoryId: '1' });
      return (await t.get<Row>('rows', 'a'))?.kind;
    });
    expect(result).toBe('movie');
    expect(await db.query('rows')).toHaveLength(1);
    expect(await db.query('pairs')).toHaveLength(1);
  });

  it('reads, queries, deletes and clears inside one transaction', async () => {
    await seed();
    const seen = await db.tx(['rows'], 'readwrite', async (t) => {
      await t.delete('rows', 'a');
      const left = await t.query<Row>('rows', { limit: 1 });
      await t.clear('rows');
      return ids(left);
    });
    expect(seen).toEqual(['b']);
    expect(await db.query('rows')).toEqual([]);
  });

  it('rolls everything back when fn rejects, and rejects with fn’s own error', async () => {
    await db.put<Row>('rows', { id: 'kept', kind: 'movie', at: 1 });
    const own = fail('UNKNOWN', 'import', { details: 'bad file' });
    const outcome = db.tx(['rows', 'pairs'], 'readwrite', async (t) => {
      await t.put<Row>('rows', { id: 'new', kind: 'movie', at: 2 });
      await t.delete('rows', 'kept');
      await t.put('pairs', { accountId: 'acc-1', kind: 'movie', categoryId: '1' });
      throw own;
    });
    await expect(outcome).rejects.toBe(own);
    expect(ids(await db.query<Row>('rows'))).toEqual(['kept']);
    expect(await db.query('pairs')).toEqual([]);
  });

  it('a readonly transaction refuses writes: UNKNOWN, op save-library', async () => {
    const outcome = db.tx(['rows'], 'readonly', (t) =>
      t.put<Row>('rows', { id: 'a', kind: 'movie', at: 1 }),
    );
    expect(await rejection(outcome)).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB ReadOnlyError',
    });
  });

  it('a store outside the transaction’s scope rejects: UNKNOWN', async () => {
    const outcome = db.tx(['rows'], 'readonly', (t) => t.get('pairs', ['a', 'b', 'c']));
    expect(await rejection(outcome)).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB NotFoundError',
    });
  });

  it('a transaction on an unknown store rejects before fn runs', async () => {
    const fn = vi.fn(() => Promise.resolve());
    expect(await rejection(db.tx(['nope'], 'readwrite', fn))).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB NotFoundError',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it('a call after an outside await finds the transaction committed (ports/storage.ts)', async () => {
    const outcome = db.tx(['rows'], 'readwrite', async (t) => {
      await t.put<Row>('rows', { id: 'a', kind: 'movie', at: 1 });
      await nextTask();
      await t.put<Row>('rows', { id: 'b', kind: 'movie', at: 1 });
    });
    // Chromium has committed the transaction by then (InvalidStateError); an engine that hasn't
    // yet would say TransactionInactiveError.
    expect(await rejection(outcome)).toMatchObject({ code: 'UNKNOWN', op: 'save-library' });
    expect((await rejection(outcome)).details).toMatch(
      /^IndexedDB (InvalidStateError|TransactionInactiveError)$/u,
    );
    // The first write committed before the outside await: IndexedDB can't hold it open.
    expect(ids(await db.query<Row>('rows'))).toEqual(['a']);
  });

  it('a failed request that fn swallows still aborts the transaction', async () => {
    const outcome = db.tx(['rows'], 'readwrite', async (t) => {
      await t.put<Row>('rows', { id: 'a', kind: 'movie', at: 1, slug: 'same' });
      await t
        .put<Row>('rows', { id: 'b', kind: 'movie', at: 1, slug: 'same' })
        .catch(() => undefined);
    });
    expect(await rejection(outcome)).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB ConstraintError',
    });
    expect(await db.query('rows')).toEqual([]);
  });
});

describe('errors are AppFailures without the exception text', () => {
  it('an invalid key: UNKNOWN, op load-library', async () => {
    expect(await rejection(db.get('rows', Number.NaN))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB DataError',
    });
  });

  it('a range whose lower end is above its upper end', async () => {
    expect(await rejection(db.query('rows', { range: { lower: 'z', upper: 'a' } }))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB DataError',
    });
  });

  it('a value that is not structured-clone data: UNKNOWN, op save-library', async () => {
    const value = { id: 'f', kind: 'movie', at: 1, run: () => 'not data' };
    expect(await rejection(db.put('rows', value))).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB DataCloneError',
    });
  });

  it('a value without its key path: UNKNOWN, op save-library', async () => {
    expect(await rejection(db.put('rows', { kind: 'movie' }))).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB DataError',
    });
  });

  it('a quota error on a request: STORAGE_FULL, op save-library (the contract)', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException(
        'The quota was exceeded for http://provider.example:8080',
        'QuotaExceededError',
      );
    });
    try {
      const failure = await db
        .put<Row>('rows', { id: 'a', kind: 'movie', at: 1 })
        .catch((caught: unknown) => caught);
      expect(failure).toBeInstanceOf(AppFailure);
      expect((failure as AppFailure).error).toEqual({ code: 'STORAGE_FULL', op: 'save-library' });
      expect((failure as AppFailure).message).not.toContain('provider.example');
    } finally {
      put.mockRestore();
    }
    expect(await db.query('rows')).toEqual([]);
  });

  it('a write past the real quota: STORAGE_FULL, op save-library, and nothing half-written', async () => {
    // Chromium reads an origin's quota when its IndexedDB first opens and keeps it: the override
    // counts only after the origin's IndexedDB data is cleared (which closes `db` too).
    const session = cdp();
    const origin = location.origin;
    // Chromium can still be tearing the cleared data down when CDP answers: in CI an open, or a
    // delete, sent right after the clear failed with AbortError (about one run in three, never
    // locally). Neither is what this test checks. So a reset waits until the browser has closed
    // every connection opened through `watched`, and the open or delete that follows tries again
    // on AbortError, at most three times, a task apart.
    const closed = vi.fn<(name: DbName, reason: string) => void>();
    const watched = createIdbStorage({ clock: manualClock(), onClosed: closed });
    let opened = 0;
    const afterReset = async <T>(op: () => Promise<T>, attempt = 1): Promise<T> => {
      try {
        return await op();
      } catch (caught) {
        const aborted =
          caught instanceof AppFailure && caught.error.details === 'IndexedDB AbortError';
        if (!aborted || attempt === 3) throw caught;
      }
      await nextTask();
      return afterReset(op, attempt + 1);
    };
    const openWatched = async (): Promise<Db> => {
      const connection = await afterReset(() => watched.open(dbName, 1, schema));
      opened += 1;
      return connection;
    };
    const resetIndexedDb = async (): Promise<void> => {
      await session.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
      await vi.waitFor(() => {
        expect(closed).toHaveBeenCalledTimes(opened);
      }, 5_000);
    };
    // Held across the first clear, so that the reset has a connection to see closed.
    await openWatched();
    await session.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 512 * 1024 });
    try {
      await resetIndexedDb();
      const small = await openWatched();
      await small.put<Row>('rows', { id: 'small', kind: 'movie', at: 1 });
      // Random bytes: Chromium compresses IndexedDB values, so a repeated pattern would fit. Twice the
      // quota and no more: 4 MB of them, refused twice, were most of this test's time.
      const payload = new Uint8Array(1024 * 1024);
      const AT_ONCE = 65_536; // the most that getRandomValues fills in one call
      for (let at = 0; at < payload.length; at += AT_ONCE) {
        crypto.getRandomValues(payload.subarray(at, at + AT_ONCE));
      }
      const outcome = small.tx(['rows'], 'readwrite', async (t) => {
        await t.delete('rows', 'small');
        await t.put<Row>('rows', { id: 'big', kind: 'movie', at: 2, payload });
      });
      expect(await rejection(outcome)).toEqual({ code: 'STORAGE_FULL', op: 'save-library' });
      expect(ids(await small.query<Row>('rows'))).toEqual(['small']);
      expect(
        await rejection(small.put<Row>('rows', { id: 'big', kind: 'movie', at: 2, payload })),
      ).toEqual({ code: 'STORAGE_FULL', op: 'save-library' });
    } finally {
      await session.send('Storage.overrideQuotaForOrigin', { origin });
      await resetIndexedDb();
      // Settles here rather than in `afterEach`, whose own delete then finds nothing to do.
      await afterReset(() => watched.deleteDatabase(dbName));
    }
  });
});

describe('a closed Db', () => {
  it('rejects every call with UNKNOWN; close is idempotent', async () => {
    db.close();
    db.close();
    expect(await rejection(db.get('rows', 'a'))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB connection closed',
    });
    expect(await rejection(db.put('rows', { id: 'a' }))).toMatchObject({ op: 'save-library' });
    expect(await rejection(db.delete('rows', 'a'))).toMatchObject({ op: 'save-library' });
    expect(await rejection(db.clear('rows'))).toMatchObject({ op: 'save-library' });
    expect(await rejection(db.query('rows'))).toMatchObject({ op: 'load-library' });
  });

  it('lets a transaction that already started finish', async () => {
    const writing = db.put<Row>('rows', { id: 'a', kind: 'movie', at: 1 });
    db.close();
    await expect(writing).resolves.toBeUndefined();
    const reopened = await storage.open(dbName, 1, schema);
    expect(await reopened.get('rows', 'a')).toBeDefined();
  });
});
