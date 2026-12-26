// The web StorageFactory in a real Chromium (04 §6.1 "Browser adapter"): open, versioned upgrades
// (03 §5.7), blocked and versionchange, close and delete for "Reset app" (CORE-07a).
import { createDiagRing, openDiagDb, SALON_DIAG_VERSION } from '@salon/core/app';
import { upgradeInSteps, type UpgradeStep } from '@salon/core/data';
import { AppFailure, fail } from '@salon/core/domain';
import { DB_NAMES, type Db, type DbName, type UpgradeFn } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { BLOCKED_TIMEOUT_MS, createIdbStorage, type IdbStorage } from './idb-storage.ts';
import {
  manualClock,
  nextTask,
  openStubbornConnection,
  rejection,
  storedVersion,
  testDbName,
  type ManualClock,
} from './test-support.ts';

interface Item {
  readonly id: string;
  readonly kind: string;
  readonly title?: string;
  readonly order?: number;
}

/** Version 1: one store of items. */
const v1: UpgradeStep = (tx) => {
  tx.createStore('items', { keyPath: 'id' });
  return Promise.resolve();
};

/** Version 2: an index, a new store, and a data move on the records version 1 left. */
const v2: UpgradeStep = async (tx) => {
  tx.createIndex('items', 'by_kind', { keyPath: ['kind', 'id'] });
  tx.createStore('prefs', { keyPath: ['libraryKey', 'kind'] });
  const items = await tx.query<Item>('items');
  for (const [order, item] of items.entries()) await tx.put('items', { ...item, order });
};

let clock: ManualClock;
let storage: IdbStorage;
const names: string[] = [];

function name(label: string): DbName {
  const fresh = testDbName(label);
  names.push(fresh);
  return fresh;
}

function deleteRaw(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(dbName);
    request.addEventListener('success', () => {
      resolve();
    });
    request.addEventListener('error', () => {
      resolve();
    });
  });
}

beforeEach(() => {
  clock = manualClock();
  storage = createIdbStorage({ clock });
});

afterEach(async () => {
  storage.closeAll();
  await Promise.all(names.splice(0).map(deleteRaw));
});

describe('open and versioned upgrades (03 §5.7)', () => {
  it('creates a database at version 1 and reopens it without upgrading again', async () => {
    const dbName = name('create');
    const upgrade = vi.fn<UpgradeFn>(upgradeInSteps([v1]));
    const db = await storage.open(dbName, 1, upgrade);
    await db.put<Item>('items', { id: 'a', kind: 'movie' });
    db.close();

    const again = await storage.open(dbName, 1, upgrade);
    expect(await again.get<Item>('items', 'a')).toEqual({ id: 'a', kind: 'movie' });
    expect(upgrade).toHaveBeenCalledTimes(1);
    expect(upgrade.mock.calls[0]?.slice(1)).toEqual([0, 1]);
  });

  it('upgrades from version 1 to 2: the data stays, the new schema and the migration apply', async () => {
    const dbName = name('upgrade');
    const first = await storage.open(dbName, 1, upgradeInSteps([v1]));
    await first.put<Item>('items', { id: 'b', kind: 'series' });
    await first.put<Item>('items', { id: 'a', kind: 'movie' });
    first.close();

    const upgrade = vi.fn<UpgradeFn>(upgradeInSteps([v1, v2]));
    const db = await storage.open(dbName, 2, upgrade);
    expect(upgrade.mock.calls[0]?.slice(1)).toEqual([1, 2]);
    expect(await storedVersion(dbName)).toBe(2);
    expect(await db.query<Item>('items')).toEqual([
      { id: 'a', kind: 'movie', order: 0 },
      { id: 'b', kind: 'series', order: 1 },
    ]);
    expect(
      await db.query<Item>('items', { index: 'by_kind', range: { only: ['series', 'b'] } }),
    ).toEqual([{ id: 'b', kind: 'series', order: 1 }]);
    await db.put('prefs', { libraryKey: 'http://provider.example:8080', kind: 'live' });
    expect(await db.get('prefs', ['http://provider.example:8080', 'live'])).toBeDefined();
  });

  it('gives the upgrade the store names and lets it delete stores and indexes', async () => {
    const dbName = name('schema');
    await storage.open(dbName, 2, upgradeInSteps([v1, v2])).then((db) => {
      db.close();
    });
    const seen: string[][] = [];
    const v3: UpgradeStep = (tx) => {
      seen.push([...tx.storeNames].sort());
      tx.deleteIndex('items', 'by_kind');
      tx.deleteStore('prefs');
      seen.push([...tx.storeNames]);
      return Promise.resolve();
    };
    const db = await storage.open(dbName, 3, upgradeInSteps([v1, v2, v3]));
    expect(seen).toEqual([['items', 'prefs'], ['items']]);
    expect(await rejection(db.query('items', { index: 'by_kind' }))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB NotFoundError',
    });
  });

  it('creates auto-increment stores and unique, multi-entry indexes', async () => {
    const dbName = name('specs');
    const db = await storage.open(dbName, 1, (tx) => {
      tx.createStore('log', { keyPath: 'seq', autoIncrement: true });
      tx.createStore('tagged', { keyPath: 'id' });
      tx.createIndex('tagged', 'by_tag', { keyPath: 'tags', multiEntry: true });
      tx.createIndex('tagged', 'by_slug', { keyPath: 'slug', unique: true });
      return Promise.resolve();
    });
    await db.put('log', { text: 'one' });
    await db.put('log', { text: 'two' });
    expect(await db.query('log')).toEqual([
      { seq: 1, text: 'one' },
      { seq: 2, text: 'two' },
    ]);
    await db.put('tagged', { id: 1, slug: 'x', tags: ['ar', 'fr'] });
    await db.put('tagged', { id: 2, slug: 'y', tags: ['fr'] });
    expect(await db.query('tagged', { index: 'by_tag', range: { only: 'fr' } })).toHaveLength(2);
    expect(await rejection(db.put('tagged', { id: 3, slug: 'x', tags: [] }))).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB ConstraintError',
    });
  });

  it('is all or nothing: a failed upgrade keeps version 1, its data, and none of the new schema', async () => {
    const dbName = name('rollback');
    const first = await storage.open(dbName, 1, upgradeInSteps([v1]));
    await first.put<Item>('items', { id: 'a', kind: 'movie' });
    first.close();

    const refused = fail('UNKNOWN', 'start', { details: 'migration refused' });
    const broken: UpgradeStep = async (tx) => {
      tx.createStore('prefs', { keyPath: 'libraryKey' });
      await tx.put<Item>('items', { id: 'a', kind: 'changed' });
      throw refused;
    };
    await expect(storage.open(dbName, 2, upgradeInSteps([v1, broken]))).rejects.toBe(refused);
    expect(await storedVersion(dbName)).toBe(1);

    const db = await storage.open(dbName, 1, upgradeInSteps([v1]));
    expect(await db.get<Item>('items', 'a')).toEqual({ id: 'a', kind: 'movie' });
    expect(await rejection(db.get('prefs', 'x'))).toMatchObject({
      details: 'IndexedDB NotFoundError',
    });
  });

  it('maps a schema error in the upgrade to UNKNOWN, op start', async () => {
    const dbName = name('constraint');
    const twice: UpgradeFn = (tx) => {
      tx.createStore('items', { keyPath: 'id' });
      tx.createStore('items', { keyPath: 'id' });
      return Promise.resolve();
    };
    expect(await rejection(storage.open(dbName, 1, twice))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB ConstraintError',
    });
    expect(await storedVersion(dbName)).toBe(0);
  });

  it('maps an upgrade that throws before returning a promise', async () => {
    const dbName = name('sync-throw');
    const throwing: UpgradeFn = () => {
      throw new TypeError('not a promise');
    };
    expect(await rejection(storage.open(dbName, 1, throwing))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB TypeError',
    });
  });

  it('refuses an upgrade that awaited something other than the database', async () => {
    const dbName = name('outlived');
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const late: UpgradeFn = async (tx) => {
      await gate;
      tx.createStore('items', { keyPath: 'id' });
    };
    expect(await rejection(storage.open(dbName, 1, late))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB upgrade outlived its transaction',
    });
    // The version-change transaction committed without the store; the late schema call fails
    // quietly (no unhandled rejection).
    release();
    await nextTask();
    expect(await storedVersion(dbName)).toBe(1);
  });

  it('reports a failed call inside the upgrade with op start', async () => {
    const dbName = name('upgrade-call');
    const keyless: UpgradeFn = async (tx) => {
      tx.createStore('items', { keyPath: 'id' });
      await tx.put('items', { kind: 'movie' });
    };
    expect(await rejection(storage.open(dbName, 1, keyless))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB DataError',
    });
    expect(await storedVersion(dbName)).toBe(0);
  });

  it('an older version than the stored one (a rollback) opens it as it is, without an upgrade', async () => {
    const dbName = name('downgrade');
    const newer = await storage.open(dbName, 2, upgradeInSteps([v1, v2]));
    await newer.put('items', { id: 'a', kind: 'movie' });
    newer.close();
    const upgrade = vi.fn(upgradeInSteps([v1]));
    const older = await storage.open(dbName, 1, upgrade);
    expect(upgrade).not.toHaveBeenCalled();
    expect(await older.get('items', 'a')).toEqual({ id: 'a', kind: 'movie' });
    expect(await storedVersion(dbName)).toBe(2);
  });

  it('salon-cache refuses it: its owner builds it again', async () => {
    (await storage.open('salon-cache', 2, upgradeInSteps([v1, v2]))).close();
    expect(await rejection(storage.open('salon-cache', 1, upgradeInSteps([v1])))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB VersionError',
    });
    await storage.deleteDatabase('salon-cache');
  });

  it('never leaves an empty database where a newer one was deleted meanwhile', async () => {
    const dbName = name('downgrade-deleted');
    (await storage.open(dbName, 2, upgradeInSteps([v1, v2]))).close();
    const realOpen = indexedDB.open.bind(indexedDB);
    // "Reset app" in another tab, between the refusal and the second open.
    const open = vi.spyOn(indexedDB, 'open').mockImplementation((asked, version) => {
      if (version === undefined) indexedDB.deleteDatabase(asked);
      return version === undefined ? realOpen(asked) : realOpen(asked, version);
    });
    try {
      expect(await rejection(storage.open(dbName, 1, upgradeInSteps([v1])))).toEqual({
        code: 'UNKNOWN',
        op: 'start',
        details: 'IndexedDB AbortError',
      });
    } finally {
      open.mockRestore();
    }
    expect(await storedVersion(dbName)).toBe(0);
    // The caller's next try (storage-abort.ts) builds it whole.
    const again = await storage.open(dbName, 1, upgradeInSteps([v1]));
    expect(await again.query('items')).toEqual([]);
  });

  it('refuses version 0', async () => {
    expect(await rejection(storage.open(name('zero'), 0, upgradeInSteps([v1])))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB TypeError',
    });
  });

  it('rejects, without throwing, where IndexedDB is missing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    try {
      expect(await rejection(storage.open(name('missing'), 1, upgradeInSteps([v1])))).toEqual({
        code: 'UNKNOWN',
        op: 'start',
        details: 'IndexedDB TypeError',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('another connection holds the database (blocked, versionchange)', () => {
  it('waits for a stubborn connection, then gives up at the deadline: UNKNOWN, op start', async () => {
    const dbName = name('blocked');
    const stubborn = await openStubbornConnection(dbName, 1);
    const blocked = vi.fn<(name: DbName) => void>();
    const upgrade = vi.fn<UpgradeFn>(upgradeInSteps([v1, v2]));
    storage = createIdbStorage({ clock, onBlocked: blocked });

    const opening = storage.open(dbName, 2, upgrade);
    await vi.waitFor(() => {
      expect(blocked).toHaveBeenCalledWith(dbName);
    });
    expect(clock.pending()).toBe(1);
    clock.advance(BLOCKED_TIMEOUT_MS - 1);
    expect(upgrade).not.toHaveBeenCalled();
    clock.advance(1);
    expect(await rejection(opening)).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB blocked',
    });

    // The request can't be withdrawn: once the other tab lets go it upgrades, and the adapter
    // closes the connection nobody waits for any more.
    stubborn.close();
    await vi.waitFor(async () => {
      expect(await storedVersion(dbName)).toBe(2);
    });
    await nextTask();
    const deleted = storage.deleteDatabase(dbName);
    await expect(deleted).resolves.toBeUndefined();
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it('opens as soon as the other connection lets go, and cancels the deadline', async () => {
    const dbName = name('unblocked');
    const stubborn = await openStubbornConnection(dbName, 1);
    storage = createIdbStorage({
      clock,
      blockedTimeoutMs: 60_000,
      onBlocked: () => {
        stubborn.close();
      },
    });
    const db = await storage.open(dbName, 2, upgradeInSteps([v1, v2]));
    expect(clock.pending()).toBe(0);
    expect(await db.query('prefs')).toEqual([]);
  });

  it('stops the deadline when the upgrade starts: a slow upgrade after a block still opens', async () => {
    const dbName = name('slow-upgrade');
    const stubborn = await openStubbornConnection(dbName, 1);
    const blocked = vi.fn<(name: DbName) => void>(() => {
      stubborn.close();
    });
    storage = createIdbStorage({ clock, onBlocked: blocked });
    // A library migration on a slow TV: it ends long after the other tab let go.
    const slowV2: UpgradeStep = async (tx) => {
      await tx.query('items');
      clock.advance(BLOCKED_TIMEOUT_MS * 2);
      await v2(tx);
    };

    const db = await storage.open(dbName, 2, upgradeInSteps([v1, slowV2]));
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(clock.pending()).toBe(0);
    expect(await storedVersion(dbName)).toBe(2);
    expect(await db.query('prefs')).toEqual([]);
  });

  it('closes its connection when another one upgrades, and says so (versionchange)', async () => {
    const dbName = name('versionchange');
    const closed = vi.fn<(name: DbName, reason: string) => void>();
    storage = createIdbStorage({ clock, onClosed: closed });
    const older = await storage.open(dbName, 1, upgradeInSteps([v1]));

    const newerTab = createIdbStorage({ clock, onBlocked: () => expect.unreachable() });
    const newer = await newerTab.open(dbName, 2, upgradeInSteps([v1, v2]));
    expect(closed).toHaveBeenCalledWith(dbName, 'versionchange');
    expect(await rejection(older.get('items', 'a'))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB connection closed',
    });
    expect(await rejection(older.put('items', { id: 'a' }))).toMatchObject({ op: 'save-library' });
    expect(await newer.query('items')).toEqual([]);
    newerTab.closeAll();
  });

  it('says so when the browser closes the connection (site data cleared)', async () => {
    const dbName = name('terminated');
    const closed = vi.fn<(name: DbName, reason: string) => void>();
    storage = createIdbStorage({ clock, onClosed: closed });
    const db = await storage.open(dbName, 1, upgradeInSteps([v1]));
    await cdp().send('Storage.clearDataForOrigin', {
      origin: location.origin,
      storageTypes: 'indexeddb',
    });
    await vi.waitFor(() => {
      expect(closed).toHaveBeenCalledWith(dbName, 'terminated');
    });
    expect(await rejection(db.get('items', 'a'))).toMatchObject({
      details: 'IndexedDB connection closed',
    });
  });
});

describe('close and delete ("Reset app", US-53 AC2)', () => {
  it('closeAll closes every connection; later calls reject', async () => {
    const a = await storage.open(name('close-a'), 1, upgradeInSteps([v1]));
    const b = await storage.open(name('close-b'), 1, upgradeInSteps([v1]));
    storage.closeAll();
    for (const db of [a, b]) {
      expect(await rejection(db.query('items'))).toMatchObject({
        code: 'UNKNOWN',
        details: 'IndexedDB connection closed',
      });
    }
  });

  it('deletes a database it holds open; the next open starts from nothing', async () => {
    const dbName = name('delete');
    const db = await storage.open(dbName, 2, upgradeInSteps([v1, v2]));
    await db.put<Item>('items', { id: 'a', kind: 'movie' });
    await storage.deleteDatabase(dbName);
    expect(await storedVersion(dbName)).toBe(0);
    expect(await rejection(db.get('items', 'a'))).toMatchObject({
      details: 'IndexedDB connection closed',
    });

    const upgrade = vi.fn<UpgradeFn>(upgradeInSteps([v1]));
    const fresh = await storage.open(dbName, 1, upgrade);
    expect(upgrade.mock.calls[0]?.slice(1)).toEqual([0, 1]);
    expect(await fresh.get('items', 'a')).toBeUndefined();
  });

  it('a delete makes another tab close its connection instead of blocking', async () => {
    const dbName = name('delete-other');
    const closed = vi.fn<(name: DbName, reason: string) => void>();
    const otherTab = createIdbStorage({ clock, onClosed: closed });
    await otherTab.open(dbName, 1, upgradeInSteps([v1]));
    await storage.deleteDatabase(dbName);
    expect(closed).toHaveBeenCalledWith(dbName, 'versionchange');
    expect(await storedVersion(dbName)).toBe(0);
  });

  it('a delete that a stubborn connection blocks gives up at the deadline: op reset-app', async () => {
    const dbName = name('delete-blocked');
    const stubborn = await openStubbornConnection(dbName, 1);
    const blocked = vi.fn<(name: DbName) => void>();
    storage = createIdbStorage({ clock, onBlocked: blocked });
    const deleting = storage.deleteDatabase(dbName);
    await vi.waitFor(() => {
      expect(blocked).toHaveBeenCalledWith(dbName);
    });
    clock.advance(BLOCKED_TIMEOUT_MS);
    expect(await rejection(deleting)).toEqual({
      code: 'UNKNOWN',
      op: 'reset-app',
      details: 'IndexedDB blocked',
    });
    stubborn.close();
    await vi.waitFor(async () => {
      expect(await storedVersion(dbName)).toBe(0);
    });
  });

  it('deleteAll removes the three Salon databases, open or not', async () => {
    const opened: Db[] = [];
    for (const dbName of DB_NAMES) {
      const db = await storage.open(dbName, 1, upgradeInSteps([v1]));
      await db.put<Item>('items', { id: 'a', kind: 'movie' });
      opened.push(db);
    }
    const [library, cache] = opened;
    cache?.close();
    await storage.deleteAll();
    for (const dbName of DB_NAMES) expect(await storedVersion(dbName)).toBe(0);
    if (library === undefined) throw new Error('salon-library was not opened');
    expect(await rejection(library.get('items', 'a'))).toMatchObject({
      details: 'IndexedDB connection closed',
    });
  });

  it('an AppFailure is what every failure rejects with', async () => {
    const failure = await storage
      .open(name('kind'), 1, () => Promise.reject(new Error('plain')))
      .catch((caught: unknown) => caught);
    expect(failure).toBeInstanceOf(AppFailure);
  });
});

describe('the salon-diag schema of CORE-03 on this adapter', () => {
  it('opens salon-diag, and its log ring keeps the last 200 entries in order', async () => {
    const diag = await openDiagDb(storage);
    expect(await storedVersion('salon-diag')).toBe(SALON_DIAG_VERSION);
    const logs = createDiagRing<number>(diag, 'logs');
    const entries = Array.from({ length: 260 }, (_, index) => index);
    await logs.append(entries.slice(0, 150));
    await logs.append(entries.slice(150));
    expect(await logs.readAll()).toEqual(entries.slice(60));
    await storage.deleteDatabase('salon-diag');
  });
});
