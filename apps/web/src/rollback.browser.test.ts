// Going back to an older build, and forward again, over real databases in Chromium (AND-03; ADR-0021
// §7.4): the household's accounts and logins must be there after each step.
// - The databases are the ones that the builds of December 2026 left on the household's devices:
//   `salon-library` 1, written out below by hand and never edited, `salon-diag` 2, `salon-cache` 1.
// - "Older" is this build's own code. "Newer" is an invented next version, under the rules of
//   library-db.ts: it adds a store, an index and a field that can be worked out again.
import {
  LIBRARY_MIGRATIONS,
  LIBRARY_STORES,
  createDiagRing,
  openDiagDb,
  type BootStorage,
} from '@salon/core/app';
import { openCatalogueCache, upgradeInSteps, type UpgradeStep } from '@salon/core/data';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
} from '@salon/core/domain';
import type { Db, DbName, Logger } from '@salon/core/ports';
import { createIdbStorage, createWebClock } from '@salon/platform-web';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openAccountStorage, type AccountStorage } from './accounts.ts';

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };
const clock = createWebClock();
const idb = createIdbStorage({ clock });
const NAMES: readonly DbName[] = ['salon-library', 'salon-diag', 'salon-cache'];

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const idOf = (byte: number): AccountId => accountIdFromBytes(new Uint8Array(16).fill(byte));
const accountRow = (byte: number, more: object = {}) => ({
  id: idOf(byte),
  sourceType: 'xtream',
  nickname: `Example ${String(byte)}`,
  config: { baseUrl: 'http://provider.example:8080' },
  sourceKey: LIBRARY,
  libraryKey: LIBRARY,
  order: byte,
  isActive: byte === 1,
  createdAt: byte,
  updatedAt: byte,
  ...more,
});
const login = (byte: number) => ({ username: `USER${String(byte)}`, password: 'PASS' });
const film = (id: string) => ({
  itemKey: itemKeyOf(LIBRARY, 'movie', id),
  libraryKey: LIBRARY,
  kind: 'movie' as const,
  snapshot: { title: `Example ${id}` },
});

/**
 * `salon-library` as a household's device has it today: version 1, with IndexedDB's own calls and no
 * code of ours, so that a change to a released step shows here.
 */
function releasedLibrary(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('salon-library', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const add = (name: string, keyPath: string | string[], row?: object) => {
        const store = db.createObjectStore(name, { keyPath });
        if (row !== undefined) store.put(row);
        return store;
      };
      add('meta', 'key', { key: 'schemaVersion', value: 1 }).put({
        key: 'installId',
        value: '00112233445566778899aabbccddeeff',
      });
      const accounts = add('accounts', 'id', accountRow(1));
      accounts.put(accountRow(2));
      accounts.createIndex('by_order', 'order');
      const secrets = add('secrets', 'accountId', { accountId: idOf(1), secrets: login(1) });
      secrets.put({ accountId: idOf(2), secrets: login(2) });
      const favourites = add('favourites', 'itemKey', { ...film('1'), addedAt: 1, updatedAt: 1 });
      favourites.createIndex('by_lib_kind_added', ['libraryKey', 'kind', 'addedAt']);
      favourites.createIndex('by_updated', 'updatedAt');
      const progress = add('progress', 'itemKey', {
        ...film('2'),
        positionSec: 120,
        durationSec: 1000,
        watched: false,
        updatedAt: 2,
      });
      progress.createIndex('by_lib_updated', ['libraryKey', 'updatedAt']);
      progress.createIndex('by_series', ['libraryKey', 'seriesId']);
      progress.createIndex('by_updated', 'updatedAt');
      add('categoryPrefs', ['libraryKey', 'kind', 'categoryId']).createIndex(
        'by_lib',
        'libraryKey',
      );
      add('sourcePrefs', 'libraryKey');
      add('itemPrefs', 'itemKey');
      add('settings', 'key', { key: 'playback.autoplayNext', value: true, updatedAt: 3 });
      add('capabilityMemo', ['profileId', 'container', 'video', 'audio', 'engine']);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error ?? new Error('not made'));
  });
}

/** The invented version 2: a store, an index on a new optional field, which it fills in. */
let migrated = 0;
const toVersion2: UpgradeStep = async (tx) => {
  migrated += 1;
  tx.createStore('profiles', { keyPath: 'id' });
  tx.createIndex(LIBRARY_STORES.accounts, 'by_colour', { keyPath: 'colour' });
  for (const account of await tx.query<object>(LIBRARY_STORES.accounts)) {
    await tx.put(LIBRARY_STORES.accounts, { ...account, colour: 'plum' });
  }
};
const openNewer = (): Promise<Db> =>
  idb.open('salon-library', 2, upgradeInSteps([...LIBRARY_MIGRATIONS, toVersion2]));

const kept = new Map<string, string>();
const boot: BootStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, value),
  removeItem: (key) => void kept.delete(key),
};
/** The older build's start, as app.ts runs it. */
async function startOlder(): Promise<AccountStorage> {
  const stored = await openAccountStorage({
    storage: idb,
    boot,
    clock,
    log: silent,
    randomBytes: () => new Uint8Array(16).fill(7),
  });
  if (stored === undefined) throw new Error('the library did not open: no account shows');
  return stored;
}
const versionOf = async (name: DbName): Promise<number | undefined> =>
  (await indexedDB.databases()).find((one) => one.name === name)?.version;
const idsIn = async (db: Db): Promise<string[]> =>
  (await db.query<{ id: string }>(LIBRARY_STORES.accounts, { index: 'by_order' })).map(
    ({ id }) => id,
  );

const clean = async (): Promise<void> => {
  for (const name of NAMES) await idb.deleteDatabase(name);
  kept.clear();
  migrated = 0;
};
beforeEach(clean);
afterEach(clean);

describe('salon-library', () => {
  it('today’s database opens in this build with its accounts, logins and library', async () => {
    await releasedLibrary();
    const { db, secrets, library } = await startOlder();
    expect(await idsIn(db)).toEqual([idOf(1), idOf(2)]);
    expect(await secrets.get(idOf(2))).toEqual(login(2));
    expect(await library.favourites(LIBRARY)).toMatchObject([film('1')]);
    expect(await versionOf('salon-library')).toBe(1);
  });

  it('newer, older, newer, older, newer: every account and login is there at each step', async () => {
    await releasedLibrary();
    const expected = [idOf(1), idOf(2)];
    for (const round of [3, 4]) {
      const newer = await openNewer();
      expect(await idsIn(newer)).toEqual(expected);
      await newer.put('profiles', { id: `newer-${String(round)}` });
      await newer.put(LIBRARY_STORES.settings, { key: `newer.${String(round)}`, value: 1 });
      newer.close();

      const older = await startOlder();
      expect(await versionOf('salon-library')).toBe(2);
      expect(await idsIn(older.db)).toEqual(expected);
      for (const id of expected) expect(await older.secrets.get(id)).toBeDefined();
      // It adds an account, as version 1 writes it, and changes one that the step had touched.
      await older.db.put(LIBRARY_STORES.accounts, accountRow(round));
      await older.secrets.set(idOf(round), login(round));
      await older.db.put(LIBRARY_STORES.accounts, accountRow(1, { nickname: 'Renamed' }));
      await older.library.setFavourite(film(String(round * 10)), true);
      expected.push(idOf(round));
      older.db.close();
    }
    const newer = await openNewer();
    // The step ran once, for the version it brought: the older build's records came after it.
    expect(migrated).toBe(1);
    expect(await idsIn(newer)).toEqual(expected);
    for (const byte of [1, 2, 3, 4]) {
      expect(await newer.get(LIBRARY_STORES.secrets, idOf(byte))).toMatchObject({
        secrets: login(byte),
      });
    }
    // Why a reader never takes a new index for the whole list.
    expect(await newer.query(LIBRARY_STORES.accounts, { index: 'by_colour' })).toHaveLength(1);
    expect(await newer.query('profiles')).toHaveLength(2);
    expect(await newer.query(LIBRARY_STORES.favourites)).toHaveLength(3);
    expect(await newer.query(LIBRARY_STORES.progress)).toHaveLength(1);
    newer.close();
  });

  it('an older build erases a field it does not know, and leaves a new store alone', async () => {
    await releasedLibrary();
    const { secrets, favourites } = LIBRARY_STORES;
    const added = async (tx: Parameters<UpgradeStep>[0]): Promise<void> => {
      tx.createStore('loginNotes', { keyPath: 'accountId' });
      for (const store of [secrets, favourites]) {
        for (const row of await tx.query<object>(store)) await tx.put(store, { ...row, note: 1 });
      }
      await tx.put('loginNotes', { accountId: idOf(1), note: 1 });
    };
    (await idb.open('salon-library', 2, upgradeInSteps([...LIBRARY_MIGRATIONS, added]))).close();
    // Through the older build's own code: a new password, a favourite taken out and put back.
    const older = await startOlder();
    await older.secrets.set(idOf(1), { username: 'USER1', password: 'PASS2' });
    for (const on of [false, true]) await older.library.setFavourite(film('1'), on);
    older.db.close();
    const newer = await openNewer();
    expect(await newer.get(secrets, idOf(1))).not.toHaveProperty('note');
    expect(await newer.get(secrets, idOf(2))).toHaveProperty('note', 1);
    expect(await newer.get(favourites, film('1').itemKey)).not.toHaveProperty('note');
    // The rule of library-db.ts: what can't be lost goes in a store of its own.
    expect(await newer.get('loginNotes', idOf(1))).toEqual({ accountId: idOf(1), note: 1 });
    newer.close();
  });

  it('an older build that finds a newer database without one of its stores leaves it as it is', async () => {
    const other = await idb.open('salon-library', 2, (tx) => {
      tx.createStore('accounts', { keyPath: 'id' });
      return tx.put('accounts', accountRow(1));
    });
    other.close();
    await expect(startOlder()).rejects.toThrow('did not open');
    const again = await idb.open('salon-library', 2, () => Promise.resolve());
    expect(await again.get('accounts', idOf(1))).toEqual(accountRow(1));
    again.close();
  });
});

it('salon-diag: the older build goes on writing in the newer one’s rings', async () => {
  const today = await openDiagDb(idb);
  await createDiagRing(today, 'logs').append(['today']);
  today.close();
  const newer = await idb.open('salon-diag', 3, (tx) => {
    tx.createStore('extra', { keyPath: 'key' });
    return Promise.resolve();
  });
  await createDiagRing(newer, 'logs').append(['newer']);
  newer.close();
  const older = await openDiagDb(idb);
  await createDiagRing(older, 'logs').append(['older']);
  expect(await createDiagRing(older, 'logs').readAll()).toEqual(['today', 'newer', 'older']);
  expect(await versionOf('salon-diag')).toBe(3);
  older.close();
});

it('salon-cache: the older build builds its own again, and touches nothing else', async () => {
  await releasedLibrary();
  const newer = await idb.open('salon-cache', 2, (tx) => {
    tx.createStore('other', { keyPath: 'key' });
    return Promise.resolve();
  });
  newer.close();
  const older = await openCatalogueCache({
    storage: idb,
    deleteDatabase: (name) => idb.deleteDatabase(name),
    log: silent,
  });
  expect(await older.query('items')).toEqual([]);
  older.close();
  expect(await versionOf('salon-cache')).toBe(1);
  const { db } = await startOlder();
  expect(await idsIn(db)).toEqual([idOf(1), idOf(2)]);
});
