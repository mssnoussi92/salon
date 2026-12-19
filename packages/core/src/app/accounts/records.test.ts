// The `accounts` store (CORE-11a; 03 §5.2; US-08 AC5): clean copies in, clean copies out, damaged
// records skipped. Placeholders only.
import { describe, expect, it } from 'vitest';
import {
  libraryKeyOf,
  parseAccountId,
  parseIndexId,
  sourceKeyOf,
  type Account,
  type AccountId,
} from '../../domain/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import { ACTIVE, NOW, SERVER } from './accounts.test-support.ts';
import { UNCHECKED } from './index.ts';
import { cleanAccount, cleanStatus, createAccountRecords } from './records.ts';
import { ACCOUNT_SOURCES } from './sources.ts';

function idOf(hex: string): AccountId {
  const id = parseAccountId(hex.repeat(32 / hex.length));
  if (id === null) throw new Error('bad placeholder');
  return id;
}

const KEY = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 });

function account(id: AccountId, order: number, extra: Partial<Account> = {}): Account {
  return {
    id,
    sourceType: 'xtream',
    nickname: `Example ${order}`,
    config: { baseUrl: SERVER },
    sourceKey: KEY,
    libraryKey: libraryKeyOf(KEY),
    order,
    isActive: false,
    status: ACTIVE,
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}

describe('cleanStatus', () => {
  it('copies the known fields only', () => {
    const status = cleanStatus({
      ...ACTIVE,
      rawState: 'Active',
      activeConnections: 0,
      createdAt: 1,
      serverTimezone: 'Europe/Paris',
      message: 'Welcome',
      allowedFormats: ['m3u8', 7],
      username: 'USER',
      password: 'PASS',
    });
    expect(status).toEqual({
      ...ACTIVE,
      rawState: 'Active',
      activeConnections: 0,
      createdAt: 1,
      serverTimezone: 'Europe/Paris',
      message: 'Welcome',
      allowedFormats: ['m3u8'],
    });
  });

  it('keeps "no expiry" and drops what isn’t a status', () => {
    expect(cleanStatus({ state: 'expired', expiresAt: null, checkedAt: 1 })).toEqual({
      state: 'expired',
      expiresAt: null,
      checkedAt: 1,
    });
    expect(cleanStatus({ state: 'suspended', checkedAt: 1 })).toBeNull();
    expect(cleanStatus({ state: 'active' })).toBeNull();
    expect(cleanStatus('active')).toBeNull();
  });
});

describe('cleanAccount', () => {
  const id = idOf('a1');

  it('copies the known fields, parses the config and computes the source key again', () => {
    const indexId = parseIndexId('0123456789abcdef0123456789abcdef');
    const clean = cleanAccount(
      {
        ...account(id, 2),
        config: { baseUrl: 'HTTP://Provider.Example:8080/player_api.php', username: 'USER' },
        sourceKey: 'xtream:http://elsewhere.example:80',
        secrets: { password: 'PASS' },
        indexRef: { indexId, builtAt: 5 },
      },
      ACCOUNT_SOURCES,
    );
    expect(clean).toEqual({ ...account(id, 2), indexRef: { indexId, builtAt: 5 } });
    expect(JSON.stringify(clean)).not.toMatch(/USER|PASS/);
  });

  it('gives defaults to what can be rebuilt', () => {
    // No library key, no times; a flag, a status and an index reference that aren't ones.
    const clean = cleanAccount(
      {
        id,
        sourceType: 'xtream',
        nickname: 'Example 0',
        config: { baseUrl: SERVER },
        order: 0,
        isActive: 'yes',
        status: { state: 'gone' },
        indexRef: { indexId: 'x' },
      },
      ACCOUNT_SOURCES,
    );
    expect(clean).toEqual({
      ...account(id, 0),
      isActive: false,
      status: UNCHECKED,
      createdAt: 0,
      updatedAt: 0,
    });
  });

  it.each([
    ['not an object', 'account'],
    ['a bad id', { ...account(id, 0), id: 'USER' }],
    ['an unknown source type', { ...account(id, 0), sourceType: 'ftp' }],
    ['a source type with no reader', { ...account(id, 0), sourceType: 'm3u' }],
    ['a bad config', { ...account(id, 0), config: { baseUrl: 'not an address' } }],
    ['no nickname', { ...account(id, 0), nickname: 7 }],
    ['no order', { ...account(id, 0), order: 'first' }],
  ])('refuses %s', (_name, value) => {
    expect(cleanAccount(value, ACCOUNT_SOURCES)).toBeNull();
  });
});

describe('createAccountRecords', () => {
  it('lists the accounts in order and skips damaged records', async () => {
    const { db } = await openTestLibrary();
    const records = createAccountRecords(db, ACCOUNT_SOURCES);
    await records.put(account(idOf('b2'), 2), account(idOf('a1'), 1));
    await db.put(LIBRARY_STORES.accounts, { id: idOf('c3'), order: 0 });
    const { accounts, skipped } = await records.list();
    expect(accounts.map((a) => a.order)).toEqual([1, 2]);
    expect(skipped).toBe(1);
  });

  it('writes clean copies, deletes one, clears all', async () => {
    const { db, storage } = await openTestLibrary();
    const records = createAccountRecords(db, ACCOUNT_SOURCES);
    const dirty = { ...account(idOf('a1'), 0), secrets: { username: 'USER', password: 'PASS' } };
    await records.put(dirty, account(idOf('b2'), 1));
    expect(JSON.stringify(storage.rows('salon-library', LIBRARY_STORES.accounts))).not.toMatch(
      /USER|PASS/,
    );
    await records.delete(idOf('a1'));
    expect((await records.list()).accounts.map((a) => a.id)).toEqual([idOf('b2')]);
    await records.clear();
    expect((await records.list()).accounts).toEqual([]);
  });

  it('refuses to write what isn’t an account', async () => {
    const { db } = await openTestLibrary();
    const records = createAccountRecords(db, ACCOUNT_SOURCES);
    await expect(records.put({ ...account(idOf('a1'), 0), nickname: 7 } as never)).rejects.toThrow(
      TypeError,
    );
  });
});
