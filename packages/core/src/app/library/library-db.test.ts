// salon-library: the version-1 schema, its migrations runner, the checks at open, and the one retry
// after the browser aborted an open (CORE-07a §11, PR #41).
import { describe, expect, it } from 'vitest';
import { failureOf, flush } from '../../data/catalogue.test-support.ts';
import { upgradeInSteps } from '../../data/index.ts';
import { createMemoryStorage } from '../../data/memory-storage.test-support.ts';
import { fail, itemKeyOf } from '../../domain/index.ts';
import type { StorageFactory } from '../../ports/index.ts';
import {
  LIBRARY_INDEXES,
  LIBRARY_MIGRATIONS,
  LIBRARY_STORES,
  SALON_LIBRARY_VERSION,
  openLibraryDb,
  upgradeSalonLibrary,
} from './library-db.ts';
import {
  LIBRARY,
  RecordingLogger,
  VERSION_1_ROWS,
  episodeAt,
  seedVersion1,
  testClock,
} from './library.test-support.ts';
import { STORAGE_ABORT_RETRY_MS } from './storage-abort.ts';

const STORES = Object.values(LIBRARY_STORES);
const abort = () => fail('UNKNOWN', 'start', { details: 'IndexedDB AbortError' });

/** A StorageFactory whose first opens fail with the given failures, then open for real. */
function failingOpens(failures: Error[]) {
  const storage = createMemoryStorage();
  let opens = 0;
  const factory: StorageFactory = {
    open(name, version, upgrade) {
      opens += 1;
      const next = failures.shift();
      return next === undefined ? storage.open(name, version, upgrade) : Promise.reject(next);
    },
  };
  return { storage, factory, opens: () => opens };
}

describe('the salon-library schema', () => {
  it('has one migration per version', () => {
    expect(LIBRARY_MIGRATIONS).toHaveLength(SALON_LIBRARY_VERSION);
  });

  it('opens a new database at the current version with every store and index', async () => {
    const storage = createMemoryStorage();
    const log = new RecordingLogger();
    const db = await openLibraryDb({ storage, clock: testClock(), log });
    expect(storage.version('salon-library')).toBe(SALON_LIBRARY_VERSION);
    expect(await db.get(LIBRARY_STORES.meta, 'schemaVersion')).toEqual({
      key: 'schemaVersion',
      value: SALON_LIBRARY_VERSION,
    });
    await db.tx(STORES, 'readonly', async (t) => {
      for (const store of STORES.filter((s) => s !== LIBRARY_STORES.meta)) {
        expect(await t.query(store)).toEqual([]);
      }
    });
    expect(log.lines).toEqual([]);
  });

  it('keys each store as 03 §5.3 and the frozen CapabilityMemo say', async () => {
    const storage = createMemoryStorage();
    const db = await openLibraryDb({ storage, clock: testClock(), log: new RecordingLogger() });
    await db.tx(STORES, 'readwrite', async (t) => {
      for (const [store, rows] of Object.entries(VERSION_1_ROWS)) {
        for (const row of rows) await t.put(store, row);
      }
    });
    const film = itemKeyOf(LIBRARY, 'movie', '2');
    expect(await db.get(LIBRARY_STORES.favourites, film)).toMatchObject({ addedAt: 2 });
    expect(await db.get(LIBRARY_STORES.categoryPrefs, [LIBRARY, 'movie', '10'])).toMatchObject({
      visibility: 'hide',
    });
    expect(
      await db.get(LIBRARY_STORES.capabilityMemo, ['desktop-chromium', 'mkv', '', '', 'html5']),
    ).toMatchObject({ failedAt: 9 });
    expect(await db.get(LIBRARY_STORES.sourcePrefs, LIBRARY)).toMatchObject({ showAdult: false });
    // by_series indexes episodes only: a film has no seriesId.
    await db.put(LIBRARY_STORES.progress, {
      ...episodeAt('9', 1),
      itemKey: film,
      kind: 'movie',
      seriesId: undefined,
    });
    const series = await db.query(LIBRARY_STORES.progress, {
      index: LIBRARY_INDEXES.bySeries,
      range: { only: [LIBRARY, '7'] },
    });
    expect(series).toHaveLength(1);
    expect(
      await db.query(LIBRARY_STORES.accounts, { index: LIBRARY_INDEXES.byOrder }),
    ).toHaveLength(1);
  });

  it('reopens a version-1 database without running a step and keeps its data', async () => {
    const storage = createMemoryStorage();
    await seedVersion1(storage);
    const db = await openLibraryDb({ storage, clock: testClock(), log: new RecordingLogger() });
    for (const [store, rows] of Object.entries(VERSION_1_ROWS)) {
      expect(await db.query(store)).toHaveLength(rows.length);
    }
    // The fixture was built without the meta write: no upgrade ran at this open.
    expect(await db.get(LIBRARY_STORES.meta, 'schemaVersion')).toBeUndefined();
  });

  it('upgrades the version-1 fixture to a next version without losing a record (03 §5.7)', async () => {
    // The pattern the version-2 migration copies, with a stand-in step that adds an index.
    const storage = createMemoryStorage();
    await seedVersion1(storage);
    const db = await storage.open(
      'salon-library',
      2,
      upgradeInSteps([
        ...LIBRARY_MIGRATIONS,
        (tx) => {
          tx.createIndex(LIBRARY_STORES.itemPrefs, 'by_updated', { keyPath: 'updatedAt' });
          return Promise.resolve();
        },
      ]),
    );
    for (const [store, rows] of Object.entries(VERSION_1_ROWS)) {
      expect(await db.query(store)).toEqual(rows);
    }
    expect(
      await db.query(LIBRARY_STORES.itemPrefs, { index: 'by_updated', range: { lower: 7 } }),
    ).toHaveLength(1);
  });

  it('writes meta.schemaVersion in the upgrade transaction', async () => {
    const storage = createMemoryStorage();
    const db = await storage.open('salon-library', 1, upgradeSalonLibrary);
    expect(await db.get(LIBRARY_STORES.meta, 'schemaVersion')).toMatchObject({ value: 1 });
  });
});

describe('a rollback, and the way forward (ADR-0021 §7.4)', () => {
  it('opens the newer database a later build left, runs no step, and reads and writes in it', async () => {
    const storage = createMemoryStorage();
    await seedVersion1(storage);
    const newer = await storage.open('salon-library', SALON_LIBRARY_VERSION + 1, (tx) => {
      tx.createStore('later', { keyPath: 'key' });
      return Promise.resolve();
    });
    newer.close();
    const log = new RecordingLogger();
    const db = await openLibraryDb({ storage, clock: testClock(), log });
    for (const [store, rows] of Object.entries(VERSION_1_ROWS)) {
      expect(await db.query(store)).toEqual(rows);
    }
    await db.put(LIBRARY_STORES.settings, { key: 'older', value: 1 });
    expect(storage.version('salon-library')).toBe(SALON_LIBRARY_VERSION + 1);
    expect(log.lines).toEqual([]);
  });

  it('a step only adds: nothing deleted, no unique index', async () => {
    const storage = createMemoryStorage();
    const wrong: string[] = [];
    await storage.open('salon-library', LIBRARY_MIGRATIONS.length, async (tx) => {
      const watched: typeof tx = {
        ...tx,
        get storeNames() {
          return tx.storeNames;
        },
        deleteStore: (name) => wrong.push(`deletes ${name}`),
        deleteIndex: (store, name) => wrong.push(`deletes ${store}.${name}`),
        delete: (store) => Promise.resolve(void wrong.push(`deletes in ${store}`)),
        clear: (store) => Promise.resolve(void wrong.push(`clears ${store}`)),
        createIndex(store, name, spec) {
          if (spec.unique === true) wrong.push(`${store}.${name} is unique`);
          tx.createIndex(store, name, spec);
        },
      };
      for (const step of LIBRARY_MIGRATIONS) await step(watched);
    });
    expect(wrong).toEqual([]);
  });
});

describe('openLibraryDb refuses a database it can’t use, and deletes nothing', () => {
  it('a newer version without this build’s stores', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-library', SALON_LIBRARY_VERSION + 1, { meta: { keyPath: 'key' } });
    expect(
      await failureOf(openLibraryDb({ storage, clock: testClock(), log: new RecordingLogger() })),
    ).toEqual({ code: 'UNKNOWN', op: 'start', details: 'IndexedDB NotFoundError' });
    expect(storage.version('salon-library')).toBe(SALON_LIBRARY_VERSION + 1);
    expect(storage.calls.deletes).toBe(0);
  });

  it('a current version with part of its schema (an upgrade that outlived its transaction)', async () => {
    const storage = createMemoryStorage();
    storage.seed('salon-library', SALON_LIBRARY_VERSION, {
      meta: { keyPath: 'key' },
      favourites: { keyPath: 'itemKey', indexes: { by_updated: { keyPath: 'updatedAt' } } },
    });
    const log = new RecordingLogger();
    expect(await failureOf(openLibraryDb({ storage, clock: testClock(), log }))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB NotFoundError',
    });
    expect(storage.calls.deletes).toBe(0);
    expect(storage.version('salon-library')).toBe(SALON_LIBRARY_VERSION);
    expect(log.find('schema incomplete')).toHaveLength(1);
  });

  it('a store without one of its indexes', async () => {
    const storage = createMemoryStorage();
    const db = await openLibraryDb({ storage, clock: testClock(), log: new RecordingLogger() });
    db.close();
    // Same version, every store, but progress lost by_series.
    const stores: Record<string, { keyPath: string | string[] }> = {};
    for (const store of STORES) stores[store] = { keyPath: 'key' };
    storage.seed('salon-library', SALON_LIBRARY_VERSION, stores);
    expect(
      await failureOf(openLibraryDb({ storage, clock: testClock(), log: new RecordingLogger() })),
    ).toMatchObject({ code: 'UNKNOWN', op: 'start', details: 'IndexedDB NotFoundError' });
  });
});

describe('an open the browser aborted (it cleared the origin’s data meanwhile)', () => {
  it('is tried once more after a pause, and opens', async () => {
    const { storage, factory, opens } = failingOpens([abort()]);
    const clock = testClock();
    const log = new RecordingLogger();
    const opened = openLibraryDb({ storage: factory, clock, log });
    await flush();
    expect(opens()).toBe(1);
    clock.advance(STORAGE_ABORT_RETRY_MS - 1);
    await flush();
    expect(opens()).toBe(1);
    clock.advance(1);
    const db = await opened;
    expect(opens()).toBe(2);
    expect(storage.version('salon-library')).toBe(SALON_LIBRARY_VERSION);
    expect(await db.get(LIBRARY_STORES.meta, 'schemaVersion')).toBeDefined();
    expect(log.lines).toEqual([
      {
        level: 'warn',
        message: 'storage: IndexedDB aborted, trying once more',
        fields: { op: 'start' },
      },
    ]);
  });

  it('rejects when the second try is aborted too', async () => {
    const { factory, opens } = failingOpens([abort(), abort()]);
    const clock = testClock();
    const opened = failureOf(
      openLibraryDb({ storage: factory, clock, log: new RecordingLogger() }),
    );
    await flush();
    clock.advance(STORAGE_ABORT_RETRY_MS);
    expect(await opened).toEqual({ code: 'UNKNOWN', op: 'start', details: 'IndexedDB AbortError' });
    expect(opens()).toBe(2);
  });

  it('is the only failure tried again', async () => {
    const { factory, opens } = failingOpens([
      fail('UNKNOWN', 'start', { details: 'IndexedDB blocked' }),
    ]);
    const log = new RecordingLogger();
    expect(await failureOf(openLibraryDb({ storage: factory, clock: testClock(), log }))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB blocked',
    });
    expect(opens()).toBe(1);
    expect(log.find('trying once more')).toEqual([]);
  });

  it('a quota error during the first upgrade is reported for op start', async () => {
    const { factory } = failingOpens([fail('STORAGE_FULL', 'save-library')]);
    expect(
      await failureOf(
        openLibraryDb({ storage: factory, clock: testClock(), log: new RecordingLogger() }),
      ),
    ).toEqual({ code: 'STORAGE_FULL', op: 'start' });
  });
});
