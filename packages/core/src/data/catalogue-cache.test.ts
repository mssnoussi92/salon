// salon-cache: the schema, and the recovery from a damaged database (CORE-07a §11).
import { describe, expect, it, vi } from 'vitest';
import { fail } from '../domain/index.ts';
import type { DbName, StorageFactory } from '../ports/index.ts';
import {
  CACHE_STORES,
  openCatalogueCache,
  SALON_CACHE_VERSION,
  upgradeSalonCache,
} from './catalogue-cache.ts';
import { failureOf, RecordingLogger } from './catalogue.test-support.ts';
import { createMemoryStorage } from './memory-storage.test-support.ts';

describe('upgradeSalonCache', () => {
  it('drops whatever was there and creates the current stores', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-cache', 0, { old: { keyPath: 'k' }, items: { keyPath: 'x' } });
    const db = await storage.open('salon-cache', SALON_CACHE_VERSION, upgradeSalonCache);
    await db.tx(Object.values(CACHE_STORES), 'readonly', async (t) => {
      for (const store of Object.values(CACHE_STORES)) expect(await t.query(store)).toEqual([]);
    });
    expect(await failureOf(db.get('old', 'k'))).toMatchObject({
      details: 'IndexedDB NotFoundError',
    });
    // Entries are keyed [accountId, kind, id], usage records [accountId, store, kind, id].
    await db.put(CACHE_STORES.items, { accountId: 'a', kind: 'movie', id: '1', data: [] });
    expect(await db.get(CACHE_STORES.items, ['a', 'movie', '1'])).toBeDefined();
  });
});

describe('openCatalogueCache', () => {
  it('opens salon-cache at the current version', async () => {
    const storage = createMemoryStorage();
    const log = new RecordingLogger();
    const db = await openCatalogueCache({ storage, log });
    expect(storage.version('salon-cache')).toBe(SALON_CACHE_VERSION);
    expect(await db.query(CACHE_STORES.usage)).toEqual([]);
    expect(log.lines).toEqual([]);
  });

  it('rebuilds a database left at the current version with a partial schema', async () => {
    const storage = createMemoryStorage();
    const log = new RecordingLogger();
    // An upgrade that outlived its transaction: the version moved, half the stores exist.
    storage.seed('salon-cache', SALON_CACHE_VERSION, {
      categories: { keyPath: ['accountId', 'kind', 'id'] },
      usage: { keyPath: ['accountId', 'store', 'kind', 'id'] },
    });
    const deleteDatabase = vi.fn((name: DbName) => storage.deleteDatabase(name));
    const db = await openCatalogueCache({ storage, deleteDatabase, log });
    expect(deleteDatabase).toHaveBeenCalledWith('salon-cache');
    expect(await db.query(CACHE_STORES.oversize, { index: 'by_account' })).toEqual([]);
    expect(log.lines).toEqual([
      {
        level: 'warn',
        message: 'salon-cache unusable',
        fields: { code: 'UNKNOWN', op: 'start', details: 'IndexedDB NotFoundError', rebuild: true },
      },
    ]);
  });

  it('rebuilds when a store is there but an index is missing', async () => {
    const storage = createMemoryStorage();
    const stores = Object.fromEntries(
      Object.values(CACHE_STORES).map((name) => [name, { keyPath: 'id' }]),
    );
    storage.seed('salon-cache', SALON_CACHE_VERSION, stores);
    const db = await openCatalogueCache({
      storage,
      deleteDatabase: (name) => storage.deleteDatabase(name),
      log: new RecordingLogger(),
    });
    expect(await db.query(CACHE_STORES.usage, { index: 'by_lastUsed' })).toEqual([]);
  });

  it('rebuilds a database a later build left at a higher version', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-cache', SALON_CACHE_VERSION + 1, {});
    const db = await openCatalogueCache({
      storage,
      deleteDatabase: (name) => storage.deleteDatabase(name),
      log: new RecordingLogger(),
    });
    expect(storage.version('salon-cache')).toBe(SALON_CACHE_VERSION);
    expect(await db.query(CACHE_STORES.items)).toEqual([]);
  });

  it('rejects with op start when it can’t delete, or the rebuilt one still fails', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-cache', SALON_CACHE_VERSION, {});
    expect(await failureOf(openCatalogueCache({ storage, log: new RecordingLogger() }))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB NotFoundError',
    });

    const refused = await failureOf(
      openCatalogueCache({
        storage,
        deleteDatabase: () =>
          Promise.reject(fail('UNKNOWN', 'reset-app', { details: 'IndexedDB blocked' })),
        log: new RecordingLogger(),
      }),
    );
    expect(refused).toEqual({ code: 'UNKNOWN', op: 'start', details: 'IndexedDB blocked' });

    const full: StorageFactory = {
      open: () => Promise.reject(fail('STORAGE_FULL', 'save-library')),
    };
    const stillFull = await failureOf(
      openCatalogueCache({
        storage: full,
        deleteDatabase: () => Promise.resolve(),
        log: new RecordingLogger(),
      }),
    );
    expect(stillFull).toEqual({ code: 'STORAGE_FULL', op: 'start' });
  });
});
