// salon-library: the version-1 schema, its migrations runner, the checks at open, and the one retry
// after the browser aborted an open (CORE-07a §11, PR #41).
import { describe, expect, it } from 'vitest';
import { failureOf, flush } from '../../data/catalogue.test-support.ts';
import { upgradeInSteps, type UpgradeStep } from '../../data/index.ts';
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

/** Every store of version 1 with records, and three accounts with their logins. */
const FILLED: Readonly<Record<string, readonly unknown[]>> = {
  ...VERSION_1_ROWS,
  ...Object.fromEntries(
    [LIBRARY_STORES.accounts, LIBRARY_STORES.secrets].map((store) => [
      store,
      (VERSION_1_ROWS[store] ?? []).flatMap((row) =>
        ['1', '2', '3'].map((n) => ({
          ...(row as object),
          ...(store === LIBRARY_STORES.accounts
            ? { id: n.repeat(32), nickname: `Example ${n}`, order: Number(n) }
            : { accountId: n.repeat(32), secrets: { username: `USER${n}`, password: 'PASS' } }),
        })),
      ),
    ]),
  ),
};

/**
 * Runs `steps` one after the other on a database whose every store has records before each step, and
 * says what a rollback couldn't live with: a record that is gone or has lost or changed one of its
 * fields; a store or an index that is gone or made in another way (the older build then opens
 * nothing, or lists nothing); a unique index. A step that adds a store gives {@link FILLED} its records.
 */
async function wrongsOf(steps: readonly UpgradeStep[]): Promise<string[]> {
  const wrongs: string[] = [];
  /** What makes each store (its name) and each index (`store.index`). */
  const schema = new Map<string, string>();
  await createMemoryStorage().open('salon-library', steps.length, async (tx) => {
    const watched: typeof tx = {
      ...tx,
      get storeNames() {
        return tx.storeNames;
      },
      createStore(name, spec) {
        schema.set(name, JSON.stringify(spec));
        tx.createStore(name, spec);
      },
      deleteStore(name) {
        for (const made of [...schema.keys()]) {
          if (made === name || made.startsWith(`${name}.`)) schema.delete(made);
        }
        tx.deleteStore(name);
      },
      createIndex(store, name, spec) {
        if (spec.unique === true) wrongs.push(`${store}.${name} is unique`);
        schema.set(`${store}.${name}`, JSON.stringify(spec));
        tx.createIndex(store, name, spec);
      },
      deleteIndex(store, name) {
        schema.delete(`${store}.${name}`);
        tx.deleteIndex(store, name);
      },
    };
    for (const step of steps) {
      const before = new Map<string, readonly object[]>();
      for (const store of [...tx.storeNames]) {
        for (const row of FILLED[store] ?? []) await tx.put(store, row);
        const rows = await tx.query<object>(store);
        if (rows.length === 0) wrongs.push(`FILLED has no record for ${store}`);
        before.set(store, JSON.parse(JSON.stringify(rows)) as object[]);
      }
      const made = new Map(schema);
      await step(watched);
      for (const [name, spec] of made) {
        if (schema.get(name) !== spec) wrongs.push(`${name} is gone or changed`);
      }
      for (const [store, rows] of before) {
        const after = [...tx.storeNames].includes(store) ? await tx.query<object>(store) : [];
        const same = (old: object): boolean =>
          after.some((row) =>
            Object.entries(old).every(
              ([field, value]) => JSON.stringify(Reflect.get(row, field)) === JSON.stringify(value),
            ),
          );
        const lost = rows.filter((row) => !same(row)).length;
        if (lost > 0) {
          wrongs.push(
            `${store}: ${String(lost)} of ${String(rows.length)} records lost or changed`,
          );
        }
      }
    }
  });
  return wrongs;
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

  describe('a step only adds', () => {
    it('is so for every step of this build', async () => {
      expect(await wrongsOf(LIBRARY_MIGRATIONS)).toEqual([]);
    });

    const [first] = LIBRARY_MIGRATIONS;
    const then = (step: UpgradeStep) => wrongsOf([...(first === undefined ? [] : [first]), step]);
    const accounts = LIBRARY_STORES.accounts;
    /** Reads each account, as a step that means well does, and writes what `change` makes of it. */
    const rewrite =
      (change: (row: Record<string, unknown>) => object): UpgradeStep =>
      async (tx) => {
        for (const row of await tx.query<Record<string, unknown>>(accounts)) {
          await tx.put(accounts, change(row));
        }
      };

    it('takes a step that adds a store, an index and what can be worked out again', async () => {
      const wrongs = await then(async (tx) => {
        tx.createStore('later', { keyPath: 'key' });
        await tx.put('later', { key: 'a' });
        tx.createIndex(accounts, 'by_colour', { keyPath: 'colour' });
        await rewrite((row) => ({ ...row, colour: 'plum' }))(tx);
      });
      expect(wrongs).toEqual([]);
    });

    it.each<[string, UpgradeStep, string]>([
      [
        'deletes the accounts it reads',
        async (tx) => {
          for (const { id } of await tx.query<{ id: string }>(accounts)) {
            await tx.delete(accounts, id);
          }
        },
        'accounts: 3 of 3 records lost or changed',
      ],
      [
        'empties the logins',
        (tx) => tx.clear(LIBRARY_STORES.secrets),
        'secrets: 3 of 3 records lost or changed',
      ],
      [
        'drops a store',
        (tx) => Promise.resolve(tx.deleteStore(LIBRARY_STORES.progress)),
        'progress is gone or changed',
      ],
      [
        'builds the accounts again without their index',
        async (tx) => {
          const rows = await tx.query(accounts);
          tx.deleteStore(accounts);
          tx.createStore(accounts, { keyPath: 'id' });
          for (const row of rows) await tx.put(accounts, row);
        },
        'accounts.by_order is gone or changed',
      ],
      [
        'makes an index again on another field',
        (tx) => {
          tx.deleteIndex(accounts, LIBRARY_INDEXES.byOrder);
          tx.createIndex(accounts, LIBRARY_INDEXES.byOrder, { keyPath: 'createdAt' });
          return Promise.resolve();
        },
        'accounts.by_order is gone or changed',
      ],
      [
        'changes a field',
        rewrite((row) => ({ ...row, nickname: '' })),
        'accounts: 3 of 3 records lost or changed',
      ],
      [
        'renames a field',
        rewrite(({ order, ...row }) => ({ ...row, rank: order })),
        'accounts: 3 of 3 records lost or changed',
      ],
      [
        'makes a unique index',
        (tx) => {
          tx.createIndex(accounts, 'one', { keyPath: 'id', unique: true });
          return Promise.resolve();
        },
        'accounts.one is unique',
      ],
      [
        'drops an index',
        (tx) => Promise.resolve(tx.deleteIndex(accounts, LIBRARY_INDEXES.byOrder)),
        'accounts.by_order is gone or changed',
      ],
    ])('refuses one that %s', async (_what, step, wrong) => {
      expect(await then(step)).toContain(wrong);
    });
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
