// The web SecretStore over salon-library/secrets (CORE-08; ADR-0007 §6; US-10).
import { describe, expect, it } from 'vitest';
import { failureOf } from '../../data/catalogue.test-support.ts';
import { fail, parseAccountId, type AccountId } from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { ACCOUNT, openTestLibrary } from './library.test-support.ts';
import { createLibrarySecretStore } from './secret-store.ts';

const OTHER = parseAccountId('fedcba9876543210fedcba9876543210') as AccountId;

describe('createLibrarySecretStore', () => {
  it('is origin storage, and keeps one record per account in the secrets store only', async () => {
    const { db, storage } = await openTestLibrary();
    const secrets = createLibrarySecretStore({ db });
    expect(secrets.protection).toBe('origin-storage');
    expect(await secrets.get(ACCOUNT)).toBeUndefined();
    await secrets.set(ACCOUNT, { username: 'USER', password: 'PASS' });
    await secrets.set(OTHER, { username: 'USER2', password: 'PASS2' });
    expect(await secrets.get(ACCOUNT)).toEqual({ username: 'USER', password: 'PASS' });
    expect(storage.rows('salon-library', LIBRARY_STORES.secrets)).toEqual([
      { accountId: ACCOUNT, secrets: { username: 'USER', password: 'PASS' } },
      { accountId: OTHER, secrets: { username: 'USER2', password: 'PASS2' } },
    ]);
    // Replace in place overwrites them (ACC-03).
    await secrets.set(ACCOUNT, { username: 'USER3', password: 'PASS3' });
    expect(await secrets.get(ACCOUNT)).toEqual({ username: 'USER3', password: 'PASS3' });
  });

  it('copies only the four known fields, as strings', async () => {
    const { db, storage } = await openTestLibrary();
    const secrets = createLibrarySecretStore({ db });
    await secrets.set(ACCOUNT, {
      username: 'USER',
      password: 7,
      mac: '00:1A:79:00:00:00',
      token: 'TOKEN',
      baseUrl: 'http://provider.example:8080',
    } as never);
    expect(storage.rows('salon-library', LIBRARY_STORES.secrets)).toEqual([
      {
        accountId: ACCOUNT,
        secrets: { username: 'USER', mac: '00:1A:79:00:00:00', token: 'TOKEN' },
      },
    ]);
    // A damaged record reads as what is left of it.
    await db.put(LIBRARY_STORES.secrets, { accountId: OTHER, secrets: 'USER:PASS' });
    expect(await secrets.get(OTHER)).toEqual({});
    await db.put(LIBRARY_STORES.secrets, { accountId: OTHER, secrets: { username: ['USER'] } });
    expect(await secrets.get(OTHER)).toEqual({});
  });

  it('deletes one account’s secrets, or all of them (US-10 AC3)', async () => {
    const { db } = await openTestLibrary();
    const secrets = createLibrarySecretStore({ db });
    await secrets.set(ACCOUNT, { username: 'USER', password: 'PASS' });
    await secrets.set(OTHER, { username: 'USER2', password: 'PASS2' });
    await secrets.delete(ACCOUNT);
    expect(await secrets.get(ACCOUNT)).toBeUndefined();
    expect(await secrets.get(OTHER)).toBeDefined();
    await secrets.delete(ACCOUNT);
    await secrets.clear();
    expect(await secrets.get(OTHER)).toBeUndefined();
  });

  it('waits for the library to open, and rejects as the open did', async () => {
    const { db } = await openTestLibrary();
    let open: (db: Db) => void = () => undefined;
    const secrets = createLibrarySecretStore({
      db: new Promise<Db>((resolve) => {
        open = resolve;
      }),
    });
    const setting = secrets.set(ACCOUNT, { username: 'USER', password: 'PASS' });
    open(db);
    await setting;
    expect(await secrets.get(ACCOUNT)).toEqual({ username: 'USER', password: 'PASS' });

    const broken = createLibrarySecretStore({
      db: Promise.reject(fail('UNKNOWN', 'start', { details: 'IndexedDB VersionError' })),
    });
    expect(await failureOf(broken.get(ACCOUNT))).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'IndexedDB VersionError',
    });
    expect(await failureOf(broken.clear())).toMatchObject({ op: 'start' });
  });

  it('passes the Db’s failures on as they are', async () => {
    const { db, storage } = await openTestLibrary();
    const secrets = createLibrarySecretStore({ db });
    storage.quotaBytes = 1;
    expect(await failureOf(secrets.set(ACCOUNT, { username: 'USER' }))).toEqual({
      code: 'STORAGE_FULL',
      op: 'save-library',
      details: 'IndexedDB QuotaExceededError',
    });
    storage.failReads = true;
    expect(await failureOf(secrets.get(ACCOUNT))).toMatchObject({ op: 'load-library' });
  });
});
