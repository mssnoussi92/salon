// The in-memory StorageFactory honours the storage port as the idb adapter does (CORE-07a's
// browser-mode tests check the same rules on IndexedDB), so the repository tests mean something.
import { describe, expect, it } from 'vitest';
import type { Db, UpgradeFn } from '../ports/index.ts';
import { failureOf } from './catalogue.test-support.ts';
import { compareKeys, createMemoryStorage } from './memory-storage.test-support.ts';

const schema: UpgradeFn = (tx) => {
  tx.createStore('rows', { keyPath: ['group', 'id'] });
  tx.createIndex('rows', 'by_group_at', { keyPath: ['group', 'at'] });
  tx.createIndex('rows', 'by_at', { keyPath: 'at' });
  tx.createStore('plain', { keyPath: 'key' });
  return Promise.resolve();
};

async function openRows(): Promise<{ db: Db; storage: ReturnType<typeof createMemoryStorage> }> {
  const storage = createMemoryStorage();
  const db = await storage.open('salon-cache', 1, schema);
  return { db, storage };
}

describe('compareKeys', () => {
  it('orders numbers before strings before arrays, arrays part by part then by length', () => {
    const keys = [['a', 2], 'b', ['a'], 3, -Infinity, 'a', ['a', 1], Infinity, ['a', 'x'], [1]];
    const sorted = [...keys].sort(compareKeys);
    expect(sorted).toEqual([
      -Infinity,
      3,
      Infinity,
      'a',
      'b',
      [1],
      ['a'],
      ['a', 1],
      ['a', 2],
      ['a', 'x'],
    ]);
    expect(compareKeys(['a', 1], ['a', 1])).toBe(0);
  });
});

describe('createMemoryStorage', () => {
  it('stores copies under compound keys and keeps 1 and "1" apart', async () => {
    const { db } = await openRows();
    const value = { group: 'g', id: 1, at: 5, list: [1, 2] };
    await db.put('rows', value);
    await db.put('rows', { group: 'g', id: '1', at: 6 });
    value.list.push(3);
    expect(await db.get('rows', ['g', 1])).toEqual({ group: 'g', id: 1, at: 5, list: [1, 2] });
    expect(await db.get('rows', ['g', '1'])).toEqual({ group: 'g', id: '1', at: 6 });
    expect(await db.get('rows', ['g', 2])).toBeUndefined();
    await db.delete('rows', ['g', 1]);
    expect(await db.query('rows')).toEqual([{ group: 'g', id: '1', at: 6 }]);
  });

  it('queries an index by range, in index then key order, with limit and reverse', async () => {
    const { db } = await openRows();
    for (const [group, id, at] of [
      ['a', 'x', 3],
      ['a', 'y', 1],
      ['b', 'z', 2],
      ['a', 'w', 1],
    ] as const) {
      await db.put('rows', { group, id, at });
    }
    // A record without the index's key path isn't in the index.
    await db.put('rows', { group: 'a', id: 'none' });
    const ids = (rows: { id: string }[]): string[] => rows.map((r) => r.id);
    const inA = { lower: ['a', -Infinity], upper: ['a', Infinity] };
    expect(ids(await db.query('rows', { index: 'by_group_at', range: inA }))).toEqual([
      'w',
      'y',
      'x',
    ]);
    expect(
      ids(await db.query('rows', { index: 'by_group_at', range: inA, reverse: true })),
    ).toEqual(['x', 'y', 'w']);
    expect(ids(await db.query('rows', { index: 'by_at', range: { only: 1 } }))).toEqual(['w', 'y']);
    expect(
      ids(await db.query('rows', { index: 'by_at', range: { lower: 1, lowerOpen: true } })),
    ).toEqual(['z', 'x']);
    expect(
      ids(await db.query('rows', { index: 'by_at', range: { upper: 2, upperOpen: true } })),
    ).toEqual(['w', 'y']);
    expect(ids(await db.query('rows', { index: 'by_at', limit: 2.7 }))).toEqual(['w', 'y']);
    for (const limit of [0, -1, Number.NaN]) {
      expect(await db.query('rows', { limit })).toEqual([]);
    }
    expect(await db.query('rows', { limit: 2 ** 40 })).toHaveLength(5);
  });

  it('runs tx all or nothing and refuses writes in a read-only one', async () => {
    const { db } = await openRows();
    await db.put('plain', { key: 'kept' });
    await expect(
      db.tx(['plain'], 'readwrite', async (t) => {
        await t.put('plain', { key: 'gone' });
        await t.clear('plain');
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await db.query('plain')).toEqual([{ key: 'kept' }]);
    const readOnly = await failureOf(
      db.tx(['plain'], 'readonly', (t) => t.put('plain', { key: 'x' })),
    );
    expect(readOnly).toMatchObject({ code: 'UNKNOWN', op: 'save-library' });
    expect(await failureOf(db.put('plain', { other: 1 }))).toMatchObject({
      details: 'IndexedDB DataError',
    });
  });

  it('rejects an unknown store, a store outside the transaction and an unknown index', async () => {
    const { db } = await openRows();
    expect(await failureOf(db.get('missing', 1))).toMatchObject({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB NotFoundError',
    });
    expect(await failureOf(db.tx(['plain'], 'readonly', (t) => t.get('rows', 1)))).toMatchObject({
      details: 'IndexedDB NotFoundError',
    });
    expect(await failureOf(db.query('plain', { index: 'nope' }))).toMatchObject({
      details: 'IndexedDB NotFoundError',
    });
  });

  it('rejects a write past the quota with STORAGE_FULL and keeps the rest', async () => {
    const { db, storage } = await openRows();
    await db.put('plain', { key: 'a', text: 'x'.repeat(50) });
    storage.quotaBytes = 100;
    expect(await failureOf(db.put('plain', { key: 'b', text: 'x'.repeat(50) }))).toMatchObject({
      code: 'STORAGE_FULL',
      op: 'save-library',
    });
    // Replacing a record counts only the difference.
    await db.put('plain', { key: 'a', text: 'y'.repeat(50) });
    expect(storage.rows('salon-cache', 'plain')).toEqual([{ key: 'a', text: 'y'.repeat(50) }]);
  });

  it('fails reads on demand and after close', async () => {
    const { db, storage } = await openRows();
    storage.failReads = true;
    expect(await failureOf(db.query('plain'))).toMatchObject({
      code: 'UNKNOWN',
      op: 'load-library',
    });
    storage.failReads = false;
    db.close();
    expect(await failureOf(db.get('plain', 'a'))).toMatchObject({
      details: 'IndexedDB connection closed',
    });
  });

  it('upgrades by version, refuses a lower one and rolls a failed upgrade back', async () => {
    const storage = createMemoryStorage();
    const first = await storage.open('salon-cache', 1, schema);
    await first.put('plain', { key: 'kept' });
    const seen: number[][] = [];
    const v2: UpgradeFn = (tx, oldVersion, newVersion) => {
      seen.push([oldVersion, newVersion]);
      expect(tx.storeNames).toEqual(['rows', 'plain']);
      tx.deleteIndex('rows', 'by_at');
      tx.deleteStore('rows');
      expect(tx.storeNames).toEqual(['plain']);
      return Promise.resolve();
    };
    const second = await storage.open('salon-cache', 2, v2);
    expect(seen).toEqual([[1, 2]]);
    expect(storage.version('salon-cache')).toBe(2);
    expect(await second.get('plain', 'kept')).toEqual({ key: 'kept' });
    expect(await failureOf(storage.open('salon-cache', 1, schema))).toMatchObject({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB VersionError',
    });
    const broken: UpgradeFn = async (tx) => {
      tx.deleteStore('plain');
      await tx.put('nowhere', {});
    };
    expect(await failureOf(storage.open('salon-cache', 3, broken))).toMatchObject({ op: 'start' });
    expect(storage.version('salon-cache')).toBe(2);
    expect(storage.rows('salon-cache', 'plain')).toEqual([{ key: 'kept' }]);
    // The same open, unchanged version: no upgrade runs.
    await storage.open('salon-cache', 2, v2);
    expect(seen).toHaveLength(1);
  });

  it('refuses schema calls on what is not there', async () => {
    const storage = createMemoryStorage();
    const tries: UpgradeFn[] = [
      (tx) => Promise.resolve(tx.deleteStore('none')),
      (tx) => Promise.resolve(tx.createIndex('none', 'i', { keyPath: 'k' })),
      (tx) => Promise.resolve(tx.deleteIndex('none', 'i')),
      (tx) => {
        tx.createStore('twice', { keyPath: 'k' });
        tx.createStore('twice', { keyPath: 'k' });
        return Promise.resolve();
      },
    ];
    for (const upgrade of tries) {
      expect(await failureOf(storage.open('salon-diag', 1, upgrade))).toMatchObject({
        op: 'start',
      });
    }
    expect(storage.version('salon-diag')).toBeUndefined();
  });

  it('seeds a partial schema and deletes a database, closing its connections', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-cache', 1, {
      plain: { keyPath: 'key', indexes: { by_x: { keyPath: 'x' } } },
    });
    const db = await storage.open('salon-cache', 1, schema);
    expect(storage.calls.opens).toBe(1);
    await db.put('plain', { key: 'a', x: 1 });
    expect(await db.query('plain', { index: 'by_x' })).toHaveLength(1);
    expect(await failureOf(db.query('rows'))).toMatchObject({ details: 'IndexedDB NotFoundError' });
    await storage.deleteDatabase('salon-cache');
    expect(storage.calls.deletes).toBe(1);
    expect(storage.rows('salon-cache', 'plain')).toEqual([]);
    expect(await failureOf(db.get('plain', 'a'))).toMatchObject({
      details: 'IndexedDB connection closed',
    });
    const fresh = await storage.open('salon-cache', 1, schema);
    expect(await fresh.query('rows')).toEqual([]);
  });
});
