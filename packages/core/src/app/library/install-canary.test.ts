// The eviction canary (CORE-08; ADR-0007 §7; 03 §6.5): salon.boot against meta.installId.
import { describe, expect, it } from 'vitest';
import { NOW, failureOf } from '../../data/catalogue.test-support.ts';
import { createMemoryStorage } from '../../data/memory-storage.test-support.ts';
import type { Db } from '../../ports/index.ts';
import {
  BOOT_MARKER_KEY,
  createInstallCanary,
  type BootStorage,
  type InstallCanary,
} from './install-canary.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { VERSION_1_ROWS, openTestLibrary } from './library.test-support.ts';

const ID_1 = '01010101010101010101010101010101';
const ID_2 = '02020202020202020202020202020202';
const ID_3 = '03030303030303030303030303030303';
const LOST = { code: 'STORAGE_LOST', op: 'start' };

/** localStorage in memory; `broken` makes every call throw (storage switched off). */
class MemoryBoot implements BootStorage {
  readonly items = new Map<string, string>();
  broken = false;
  getItem(key: string): string | null {
    if (this.broken) throw new Error('SecurityError');
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.broken) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    if (this.broken) throw new Error('SecurityError');
    this.items.delete(key);
  }
  marker(): unknown {
    const text = this.items.get(BOOT_MARKER_KEY);
    return text === undefined ? undefined : JSON.parse(text);
  }
  setMarker(value: unknown): void {
    this.items.set(BOOT_MARKER_KEY, JSON.stringify(value));
  }
}

/** 16 bytes 1, then 16 bytes 2, …: ID_1, ID_2, ID_3. */
function counterBytes(): () => number[] {
  let next = 0;
  return () => {
    next += 1;
    return new Array<number>(16).fill(next);
  };
}

async function setUp(): Promise<{
  canary: InstallCanary;
  boot: MemoryBoot;
  db: Db;
  log: Awaited<ReturnType<typeof openTestLibrary>>['log'];
  meta: () => Promise<unknown>;
}> {
  const { db, clock, log } = await openTestLibrary();
  const boot = new MemoryBoot();
  const canary = createInstallCanary({ db, boot, randomBytes: counterBytes(), clock, log });
  const meta = async () =>
    (await db.get<{ value: unknown }>(LIBRARY_STORES.meta, 'installId'))?.value;
  return { canary, boot, db, log, meta };
}

const addAccount = (db: Db) => db.put(LIBRARY_STORES.accounts, VERSION_1_ROWS.accounts?.[0]);

describe('createInstallCanary', () => {
  it('a new install writes both markers, the deviceId and createdAt, then is kept', async () => {
    const { canary, boot, db, log, meta } = await setUp();
    expect(await canary.check()).toEqual({ state: 'new', installId: ID_1 });
    expect(await meta()).toBe(ID_1);
    expect(await db.get(LIBRARY_STORES.meta, 'deviceId')).toEqual({ key: 'deviceId', value: ID_2 });
    expect(await db.get(LIBRARY_STORES.meta, 'createdAt')).toEqual({
      key: 'createdAt',
      value: NOW,
    });
    expect(boot.marker()).toEqual({ v: 1, installId: ID_1, accounts: false });
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
    expect(log.lines).toEqual([]);
  });

  it('IndexedDB evicted, salon.boot left: lost, library-missing', async () => {
    const { canary, boot, log, meta } = await setUp();
    boot.setMarker({ v: 1, installId: ID_3, uiMode: 'tv', accounts: true });
    expect(await canary.check()).toEqual({
      state: 'lost',
      installId: ID_1,
      reason: 'library-missing',
      error: LOST,
    });
    // Both markers agree again; uiMode is FE-1's and stays.
    expect(await meta()).toBe(ID_1);
    expect(boot.marker()).toEqual({ v: 1, installId: ID_1, uiMode: 'tv', accounts: false });
    expect(log.lines).toEqual([
      {
        level: 'warn',
        message: 'install canary: stored data went missing',
        fields: { reason: 'library-missing' },
      },
    ]);
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
  });

  it('localStorage cleared, the library left: lost, marker-missing; the library’s ID is kept', async () => {
    const { canary, boot, db, meta } = await setUp();
    await db.put(LIBRARY_STORES.meta, { key: 'installId', value: ID_3 });
    expect(await canary.check()).toEqual({
      state: 'lost',
      installId: ID_3,
      reason: 'marker-missing',
      error: LOST,
    });
    expect(await meta()).toBe(ID_3);
    expect(boot.marker()).toEqual({ v: 1, installId: ID_3, accounts: false });
    // An existing deviceId and createdAt are never replaced.
    expect(await db.get(LIBRARY_STORES.meta, 'deviceId')).toBeUndefined();
  });

  it('both present and different: lost, mismatch', async () => {
    const { canary, boot, db } = await setUp();
    await db.put(LIBRARY_STORES.meta, { key: 'installId', value: ID_3 });
    boot.setMarker({ v: 1, installId: ID_2 });
    expect(await canary.check()).toMatchObject({
      state: 'lost',
      reason: 'mismatch',
      installId: ID_3,
    });
    expect(boot.marker()).toEqual({ v: 1, installId: ID_3, accounts: false });
  });

  it('accounts salon.boot says existed are gone: lost, accounts-missing', async () => {
    const { canary, boot, db } = await setUp();
    await canary.check();
    await addAccount(db);
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
    expect(boot.marker()).toEqual({ v: 1, installId: ID_1, accounts: true });
    await db.clear(LIBRARY_STORES.accounts);
    expect(await canary.check()).toMatchObject({ state: 'lost', reason: 'accounts-missing' });
    // Repaired: the marker now says none.
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
  });

  it('noteAccounts keeps the flag true to life between starts (CORE-11a)', async () => {
    const { canary, boot, db } = await setUp();
    // Before the first check there is no marker to update.
    canary.noteAccounts(true);
    expect(boot.marker()).toBeUndefined();
    await canary.check();
    await addAccount(db);
    canary.noteAccounts(true);
    expect(boot.marker()).toEqual({ v: 1, installId: ID_1, accounts: true });
    // "Remove all accounts from this device".
    await db.clear(LIBRARY_STORES.accounts);
    canary.noteAccounts(false);
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
  });

  it('a damaged salon.boot counts as missing', async () => {
    for (const text of ['{', '"x"', '{"v":2,"installId":"x"}', '{"v":1,"installId":""}', 'null']) {
      const { canary, boot, db } = await setUp();
      await db.put(LIBRARY_STORES.meta, { key: 'installId', value: ID_3 });
      boot.items.set(BOOT_MARKER_KEY, text);
      expect(await canary.check()).toMatchObject({ state: 'lost', reason: 'marker-missing' });
    }
    const { canary, boot } = await setUp();
    boot.setMarker({ v: 1, installId: ID_3, uiMode: 3, accounts: 'yes' });
    await canary.check();
    expect(boot.marker()).toEqual({ v: 1, installId: ID_1, accounts: false });
  });

  it('a damaged meta.installId counts as missing', async () => {
    const { canary, db, meta } = await setUp();
    await db.put(LIBRARY_STORES.meta, { key: 'installId', value: 42 });
    expect(await canary.check()).toEqual({ state: 'new', installId: ID_1 });
    expect(await meta()).toBe(ID_1);
  });

  it('without a usable localStorage, the library alone decides', async () => {
    const { canary, boot, log } = await setUp();
    boot.broken = true;
    expect(await canary.check()).toEqual({ state: 'new', installId: ID_1 });
    expect(await canary.check()).toEqual({ state: 'kept', installId: ID_1 });
    canary.noteAccounts(true);
    canary.forget();
    expect(log.lines.map((line) => line.message)).toEqual([
      'install canary: localStorage unreadable',
      'install canary: localStorage unreadable',
      'install canary: localStorage unreadable',
      'install canary: localStorage unwritable',
    ]);
  });

  it('a marker that can’t be written is logged and the check still answers', async () => {
    const { db, clock, log } = await openTestLibrary();
    const boot = new MemoryBoot();
    boot.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const canary = createInstallCanary({ db, boot, randomBytes: counterBytes(), clock, log });
    expect(await canary.check()).toEqual({ state: 'new', installId: ID_1 });
    expect(log.find('unwritable')).toHaveLength(1);
  });

  it('forget removes salon.boot: after "Reset app" the next start is new (US-53 AC2)', async () => {
    const { canary, boot } = await setUp();
    await canary.check();
    canary.forget();
    expect(boot.marker()).toBeUndefined();
    // The databases were deleted too: a fresh library.
    const fresh = await openTestLibrary(undefined, createMemoryStorage());
    const next = createInstallCanary({
      db: fresh.db,
      boot,
      randomBytes: counterBytes(),
      clock: fresh.clock,
      log: fresh.log,
    });
    expect(await next.check()).toEqual({ state: 'new', installId: ID_1 });
  });

  it('a library that can’t be read rejects for op start', async () => {
    const { canary, db } = await setUp();
    db.close();
    expect(await failureOf(canary.check())).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB connection closed',
    });
  });
});
