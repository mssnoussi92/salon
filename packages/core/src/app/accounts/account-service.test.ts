// The AccountService (CORE-11a; 03 §4.2; US-04, US-06, US-08, US-10): drafts, the check, save,
// replace in place and the host-change rule, rename, remove, remove all. The real salon-library
// and SecretStore, a fake DataClient and playback, the test clock. Placeholders only (rule 2).
import { describe, expect, it, vi } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import {
  accountIdFromBytes,
  fail,
  itemKeyOf,
  libraryKeyOf,
  parseIndexId,
  sourceKeyOf,
  type Account,
  type AccountId,
  type AccountStatus,
  type IndexId,
  type LibraryKey,
} from '../../domain/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { createLibraryRepository } from '../library/library-repository.ts';
import { createLibrarySecretStore } from '../library/secret-store.ts';
import {
  ACTIVE,
  DAY,
  NOW,
  OTHER_SERVER,
  SERVER,
  draftOf,
  failingWrites,
  lastOf,
  form,
  saveAccount,
  setupAccounts,
  type TestAccounts,
} from './accounts.test-support.ts';
import {
  STATUS_MIN_INTERVAL_MS,
  UNCHECKED,
  createAccountServices,
  type AccountDraft,
  type JoinedAccount,
} from './index.ts';

const INDEX = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const keyOf = (host: string): LibraryKey =>
  libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 }));
const LIBRARY = keyOf('provider.example');
const OTHER_LIBRARY = keyOf('other.provider.example');

function rows(t: TestAccounts, store: string): Record<string, unknown>[] {
  return t.storage.rows('salon-library', store) as Record<string, unknown>[];
}

function record(t: TestAccounts, id: AccountId): Record<string, unknown> {
  const found = rows(t, LIBRARY_STORES.accounts).find((row) => row.id === id);
  if (found === undefined) throw new Error('no such record');
  return found;
}

/** Saved without the session opening it: a second account, kept out of the way. */
async function savedAndBack(t: TestAccounts): Promise<{ a: AccountId; b: AccountId }> {
  const a = await saveAccount(t, 'Trial Monday');
  const b = await saveAccount(t, 'Backup', OTHER_SERVER);
  await t.session.activate(a);
  await flush();
  t.events.length = 0;
  return { a, b };
}

describe('AccountService.draft (ONB-02, US-02 AC4)', () => {
  it('splits the form into a credential-free config and the secrets, and masks them in logs', async () => {
    const t = await setupAccounts();
    const made = t.accounts.draft('xtream', form('http://Provider.Example:8080/get.php'));
    expect(made).toEqual({
      ok: true,
      value: {
        sourceType: 'xtream',
        config: { baseUrl: SERVER },
        secrets: { username: 'USER', password: 'PASS' },
      },
    });
    expect(lastOf(t.redacted)).toEqual(['USER', 'PASS']);
  });

  it('names every refused field, in form order, and sends nothing', async () => {
    const t = await setupAccounts();
    expect(t.accounts.draft('xtream', { baseUrl: '', username: 'USER' })).toEqual({
      ok: false,
      error: [
        { field: 'baseUrl', code: 'required' },
        { field: 'password', code: 'required' },
      ],
    });
    expect(t.accounts.draft('m3u', form())).toEqual({
      ok: false,
      error: [{ field: 'sourceType', code: 'invalid' }],
    });
    expect(t.events).toEqual([]);
  });
});

describe('AccountService.validate (ONB-06, US-04)', () => {
  it('checks the draft with its config, secrets and signal, and stores nothing', async () => {
    const t = await setupAccounts();
    const signal = new AbortController().signal;
    await expect(t.accounts.validate(draftOf(t.accounts), signal)).resolves.toEqual(ACTIVE);
    expect(t.data.checks).toEqual([
      { config: { baseUrl: SERVER }, secrets: { username: 'USER', password: 'PASS' }, signal },
    ]);
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual([]);
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([]);
  });

  it('answers an expired account (the card says so) and rejects a refused one', async () => {
    const t = await setupAccounts();
    const expired: AccountStatus = { ...ACTIVE, state: 'expired' };
    t.data.answer = () => Promise.resolve(expired);
    await expect(t.accounts.validate(draftOf(t.accounts))).resolves.toEqual(expired);
    t.data.answer = () =>
      Promise.reject(fail('AUTH_REFUSED', 'check-account', { httpStatus: 401 }));
    await expect(t.accounts.validate(draftOf(t.accounts))).rejects.toMatchObject({
      error: { code: 'AUTH_REFUSED', op: 'check-account', httpStatus: 401 },
    });
    t.data.answer = () => Promise.resolve({ state: 'gone' } as unknown as AccountStatus);
    await expect(t.accounts.validate(draftOf(t.accounts))).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'check-account' },
    });
  });

  it('refuses a draft whose config isn’t one, before sending anything', async () => {
    const t = await setupAccounts();
    const draft: AccountDraft = { sourceType: 'xtream', config: {}, secrets: {} };
    await expect(t.accounts.validate(draft)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'check-account' },
    });
    expect(t.data.checks).toEqual([]);
  });
});

describe('AccountService.save (US-04, US-06, US-10; 03 §4.2)', () => {
  it('stores the record and its secrets apart, then makes it active', async () => {
    const t = await setupAccounts();
    const id = await saveAccount(t, '  Trial\tMonday \n');
    await flush();
    expect(record(t, id)).toMatchObject({
      id,
      sourceType: 'xtream',
      nickname: 'Trial Monday',
      config: { baseUrl: SERVER },
      sourceKey: LIBRARY,
      libraryKey: LIBRARY,
      order: 0,
      isActive: true,
      status: ACTIVE,
    });
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([
      { accountId: id, secrets: { username: 'USER', password: 'PASS' } },
    ]);
    expect(t.events).toEqual(['check:draft', 'stop:account-switch', `open:${id}`]);
    expect(t.session.active.get()).toMatchObject({ id, maskedHost: 'http://pro•••:8080' });
    expect(t.noted).toEqual([true]);
  });

  it('keeps the credentials out of every record and every log line (US-08 AC5, US-10 AC1)', async () => {
    const t = await setupAccounts();
    await saveAccount(t, 'Example');
    await saveAccount(t, 'Other', OTHER_SERVER);
    for (const store of Object.values(LIBRARY_STORES)) {
      if (store === LIBRARY_STORES.secrets) continue;
      expect(JSON.stringify(rows(t, store))).not.toMatch(/USER|PASS/);
    }
    expect(JSON.stringify(t.log.lines)).not.toMatch(/USER|PASS|provider\.example|Example/);
  });

  it('puts each new account last and cleans the nickname', async () => {
    const t = await setupAccounts();
    await saveAccount(t, 'One');
    const long = 'é'.repeat(70);
    const id = await saveAccount(t, `${long}\u0000`, OTHER_SERVER);
    expect(record(t, id)).toMatchObject({ order: 1, nickname: 'é'.repeat(60) });
  });

  it.each([
    ['expired', 'ACCOUNT_EXPIRED'],
    ['banned', 'ACCOUNT_DISABLED'],
    ['disabled', 'ACCOUNT_DISABLED'],
  ] as const)('never saves a %s account (US-04 AC3)', async (state, code) => {
    const t = await setupAccounts();
    const draft = draftOf(t.accounts);
    await expect(t.accounts.save(draft, { ...ACTIVE, state }, 'Example')).rejects.toMatchObject({
      error: { code, op: 'save-account' },
    });
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual([]);
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([]);
  });

  it('refuses an empty nickname or a status that isn’t one', async () => {
    const t = await setupAccounts();
    const draft = draftOf(t.accounts);
    await expect(t.accounts.save(draft, ACTIVE, ' \t ')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'save-account' },
    });
    await expect(
      t.accounts.save(draft, { state: 'active' } as AccountStatus, 'Example'),
    ).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'save-account' } });
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual([]);
  });

  it('checks a "Save anyway" account at once, and a checked one not again (US-04 AC4)', async () => {
    const t = await setupAccounts();
    const anyway = await t.accounts.save(draftOf(t.accounts), UNCHECKED, 'Anyway');
    await flush();
    expect(t.events).toEqual(['stop:account-switch', `open:${anyway}`, `check:${anyway}`]);
    t.events.length = 0;
    const checked = await saveAccount(t, 'Checked', OTHER_SERVER);
    await flush();
    expect(t.events).toEqual([
      'check:draft',
      'stop:account-switch',
      `close:${anyway}`,
      `open:${checked}`,
    ]);
  });

  it('deletes the new secrets when the record can’t be written', async () => {
    const t = await setupAccounts();
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    const draft = draftOf(other.accounts);
    await expect(other.accounts.save(draft, ACTIVE, 'Example')).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'save-account' },
    });
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([]);
    expect(other.session.accounts.get()).toEqual([]);
    other.session.dispose();
  });

  it('stores nothing when the secrets can’t be written', async () => {
    const t = await setupAccounts();
    t.session.dispose();
    const secrets = createLibrarySecretStore({ db: failingWrites(t.db, 'secrets') });
    const other = createAccountServices({ ...t.deps, secrets });
    await expect(
      other.accounts.save(draftOf(other.accounts), ACTIVE, 'Example'),
    ).rejects.toMatchObject({ error: { code: 'STORAGE_FULL', op: 'save-account' } });
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual([]);
    other.session.dispose();
  });

  it('keeps the account when only the switch fails, and says so with its op', async () => {
    const t = await setupAccounts();
    t.data.openFailure = fail('UNKNOWN', 'start');
    await expect(saveAccount(t)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'switch-account' },
    });
    expect(t.session.accounts.get()).toHaveLength(1);
    expect(t.session.active.get()).toBeNull();
  });
});

describe('AccountService.replace (ACC-03, US-08; 03 §4.2)', () => {
  it('replaces the active account’s secrets and status on the same host, keeping the rest', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const before = record(t, a);
    const draft = draftOf(t.accounts, SERVER, 'PASS2');
    const fresh: AccountStatus = { ...ACTIVE, expiresAt: NOW + 30 * DAY };
    t.data.answer = () => Promise.resolve(fresh);
    await t.accounts.validate(draft);
    t.clock.advance(1_000);
    const since = t.clock.monotonic();
    await t.accounts.replace(a, draft, { keepLibrary: false });
    await flush();
    // Another password alone: its lists are the same.
    expect(t.replacedSince(a, since)).toBe(false);
    // One check (the card's), then the stream released and the session opened again.
    expect(t.events).toEqual(['check:draft', 'stop:account-switch', `close:${a}`, `open:${a}`]);
    expect(t.data.open.get(a)?.secrets).toEqual({ username: 'USER', password: 'PASS2' });
    expect(record(t, a)).toEqual({
      ...before,
      status: fresh,
      updatedAt: (before.updatedAt as number) + 1_000,
    });
    expect((await t.secretStore.get(a))?.password).toBe('PASS2');
    expect(t.session.active.get()).toMatchObject({ id: a, libraryKey: LIBRARY, status: fresh });
    expect(t.session.accounts.get().map((v) => v.id)).toEqual([a, b]);
    // That check counts: no second one within 30 s.
    await t.session.refreshStatus(a, 'start');
    expect(t.events.filter((e) => e.startsWith('check:'))).toHaveLength(1);
  });

  it('drops a check of the old credentials still running: it never writes them back', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    const draft = draftOf(t.accounts, OTHER_SERVER, 'PASS2');
    await t.accounts.validate(draft);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const held = t.data.hold();
    const old = t.session.refreshStatus(a, 'user');
    await flush();
    await t.accounts.replace(a, draft, { keepLibrary: false });
    await expect(old).rejects.toMatchObject({ error: { code: 'UNKNOWN' } });
    held.resolve({ ...ACTIVE, state: 'disabled' });
    await flush();
    expect(record(t, a)).toMatchObject({ config: { baseUrl: OTHER_SERVER }, status: ACTIVE });
    expect(t.session.active.get()?.status).toEqual(ACTIVE);
  });

  it('checks a draft that wasn’t checked yet', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await t.accounts.replace(b, draftOf(t.accounts, OTHER_SERVER, 'PASS2'), { keepLibrary: false });
    expect(t.events).toEqual(['check:draft']);
    expect((await t.secretStore.get(b))?.password).toBe('PASS2');
  });

  it('changes nothing when the new credentials fail the check (US-08 AC4)', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    const before = record(t, a);
    t.data.answer = () => Promise.reject(fail('AUTH_REFUSED', 'check-account'));
    await expect(
      t.accounts.replace(a, draftOf(t.accounts, SERVER, 'PASS2'), { keepLibrary: false }),
    ).rejects.toMatchObject({ error: { code: 'AUTH_REFUSED', op: 'replace-account' } });
    t.data.answer = () => Promise.resolve({ ...ACTIVE, state: 'banned' });
    await expect(
      t.accounts.replace(a, draftOf(t.accounts, SERVER, 'PASS3'), { keepLibrary: false }),
    ).rejects.toMatchObject({ error: { code: 'ACCOUNT_DISABLED', op: 'replace-account' } });
    expect(record(t, a)).toEqual(before);
    expect((await t.secretStore.get(a))?.password).toBe('PASS');
    expect(t.events).toEqual(['check:draft', 'check:draft']);
  });

  it('moves the library to the new host and clears the cache: "Replace anyway" (US-08 AC3)', async () => {
    const first = await setupAccounts();
    const { a } = await savedAndBack(first);
    first.session.dispose();
    // The companion's index (v0.2) was built for the old server.
    await first.db.put(LIBRARY_STORES.accounts, {
      ...record(first, a),
      indexRef: { indexId: INDEX, builtAt: 1 },
    });
    const t = await setupAccounts(first);
    await t.session.start();
    await flush();
    t.events.length = 0;
    const since = t.clock.monotonic();
    await t.accounts.replace(a, draftOf(t.accounts, OTHER_SERVER), { keepLibrary: false });
    await flush();
    expect(t.replacedSince(a, since)).toBe(true);
    expect(t.replacedSince(a, t.clock.monotonic() + 1)).toBe(false);
    expect(t.events).toEqual([
      'check:draft',
      'stop:account-switch',
      `close:${a}`,
      `open:${a}`,
      `clear:${a}:account`,
    ]);
    expect(record(t, a)).toMatchObject({ sourceKey: OTHER_LIBRARY, libraryKey: OTHER_LIBRARY });
    expect(record(t, a)).not.toHaveProperty('indexRef');
    expect(t.session.active.get()?.libraryKey).toBe(OTHER_LIBRARY);
  });

  it('I13 replacing the login drops `indexRef` when the host or the user name changes', async () => {
    const indexRef = { indexId: INDEX, builtAt: 1 };
    const after = async (server: string, username: string, password: string) => {
      const t = await setupAccounts();
      const { a } = await savedAndBack(t);
      await t.keepIndexRef(a, indexRef, t.clock.monotonic());
      expect(record(t, a)).toMatchObject({ indexRef });
      const draft = t.accounts.draft('xtream', form(server, username, password));
      if (!draft.ok) throw new Error('bad placeholder form');
      await t.accounts.replace(a, draft.value, { keepLibrary: true });
      expect(t.account(a)).toEqual(record(t, a));
      return record(t, a).indexRef;
    };
    // Only the password: the companion's ID is the same (ADR-0011 §1).
    expect(await after(SERVER, 'USER', 'PASS2')).toEqual(indexRef);
    expect(await after(SERVER, 'USER2', 'PASS')).toBeUndefined();
    expect(await after(OTHER_SERVER, 'USER', 'PASS')).toBeUndefined();
  });

  it('keeps the library on another host when asked (03 A5)', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    await t.accounts.replace(a, draftOf(t.accounts, OTHER_SERVER), { keepLibrary: true });
    expect(record(t, a)).toMatchObject({ sourceKey: OTHER_LIBRARY, libraryKey: LIBRARY });
  });

  it('clears an inactive account’s cache through a short session with the new secrets', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await t.accounts.replace(b, draftOf(t.accounts, SERVER, 'PASS2'), { keepLibrary: false });
    await flush();
    expect(t.events).toEqual(['check:draft', `open:${b}`, `clear:${b}:account`, `close:${b}`]);
    expect(t.data.open.has(b)).toBe(false);
    expect(record(t, b)).toMatchObject({ libraryKey: LIBRARY });
  });

  it('puts the old secrets back when the record can’t be written (03 §4.2)', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await expect(
      other.accounts.replace(a, draftOf(other.accounts, SERVER, 'PASS2'), { keepLibrary: false }),
    ).rejects.toMatchObject({ error: { code: 'STORAGE_FULL', op: 'replace-account' } });
    expect((await t.secretStore.get(a))?.password).toBe('PASS');
    other.session.dispose();
  });

  it('takes the place of a login that can’t be read (a lost Keystore key, AND-03b)', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    t.session.dispose();
    let lost = true;
    const secrets: typeof t.secretStore = {
      ...t.secretStore,
      get: (id) =>
        lost && id === a
          ? Promise.reject(fail('STORAGE_LOST', 'load-library'))
          : t.secretStore.get(id),
      set: (id, login) => {
        lost = false;
        return t.secretStore.set(id, login);
      },
    };
    const other = createAccountServices({ ...t.deps, secrets });
    await expect(other.session.start()).resolves.toMatchObject({ id: b });
    const error = () => other.session.accounts.get().find(({ id }) => id === a)?.checkError;
    expect(error()).toMatchObject({ code: 'STORAGE_LOST' });
    await other.accounts.replace(a, draftOf(other.accounts, SERVER, 'PASS2'), {
      keepLibrary: false,
    });
    expect((await secrets.get(a))?.password).toBe('PASS2');
    expect(error()).toBeNull();
    await other.session.activate(a);
    expect(other.session.active.get()).toMatchObject({ id: a });
    other.session.dispose();
  });

  it('leaves no account active when the session can’t open again', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.data.openFailure = fail('UNKNOWN', 'start');
    await expect(
      t.accounts.replace(a, draftOf(t.accounts, SERVER, 'PASS2'), { keepLibrary: false }),
    ).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'replace-account' } });
    expect(t.session.active.get()).toBeNull();
    expect((await t.secretStore.get(a))?.password).toBe('PASS2');
  });

  it('refuses an unknown account or a draft that isn’t one', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    await expect(
      t.accounts.replace('0'.repeat(32) as AccountId, draftOf(t.accounts), { keepLibrary: false }),
    ).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'replace-account' } });
    await expect(
      t.accounts.replace(
        a,
        { sourceType: 'xtream', config: 7, secrets: {} },
        { keepLibrary: false },
      ),
    ).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'replace-account' } });
    expect(t.events).toEqual([]);
  });
});

describe('keepIndexRef: what the companion said of an account’s index (CORE-16)', () => {
  const indexRef = { indexId: INDEX, builtAt: 1 };

  it('writes it in the record, and takes it away; the rest and the other accounts stay', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const before = [record(t, a), record(t, b)];
    await t.keepIndexRef(a, indexRef, t.clock.monotonic());
    expect([record(t, a), record(t, b)]).toEqual([{ ...before[0], indexRef }, before[1]]);
    expect(t.account(a)?.indexRef).toEqual(indexRef);
    // Its next status check writes the record again, with it.
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    await t.session.refreshStatus(a, 'user');
    await flush();
    expect(record(t, a)).toMatchObject({ indexRef });
    await t.keepIndexRef(a, null, t.clock.monotonic());
    expect(record(t, a)).not.toHaveProperty('indexRef');
    expect(t.account(a)).not.toHaveProperty('indexRef');
  });

  it('waits for the change that runs: a removed account is left alone', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const removed = t.accounts.remove(b);
    await Promise.all([removed, t.keepIndexRef(b, indexRef, t.clock.monotonic())]);
    expect(rows(t, LIBRARY_STORES.accounts).map(({ id }) => id)).toEqual([a]);
    expect(t.account(b)).toBeUndefined();
  });

  it('writes no index of the login before: asked with it, answered after the replace', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    const asked = t.clock.monotonic();
    t.clock.advance(1_000);
    const draft = t.accounts.draft('xtream', form(SERVER, 'USER2', 'PASS2'));
    if (!draft.ok) throw new Error('bad placeholder form');
    const replaced = t.accounts.replace(a, draft.value, { keepLibrary: false });
    await Promise.all([replaced, t.keepIndexRef(a, indexRef, asked)]);
    expect(record(t, a)).not.toHaveProperty('indexRef');
    // The new login's own is written.
    t.clock.advance(1_000);
    await t.keepIndexRef(a, indexRef, t.clock.monotonic());
    expect(record(t, a)).toMatchObject({ indexRef });
    // A new password alone is the same account's: an answer from before it counts.
    const before = t.clock.monotonic();
    t.clock.advance(1_000);
    const again = t.accounts.draft('xtream', form(SERVER, 'USER2', 'PASS3'));
    if (!again.ok) throw new Error('bad placeholder form');
    await t.accounts.replace(a, again.value, { keepLibrary: false });
    await t.keepIndexRef(a, { ...indexRef, builtAt: 2 }, before);
    expect(record(t, a)).toMatchObject({ indexRef: { builtAt: 2 } });
  });

  it('a full disk: never rejects, says so without the ID, and the index is kept in this page', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await other.keepIndexRef(a, indexRef, t.clock.monotonic());
    expect(other.account(a)?.indexRef).toEqual(indexRef);
    expect(record(t, a)).not.toHaveProperty('indexRef');
    expect(t.log.find('index not kept')).toEqual([
      { level: 'warn', message: 'accounts: index not kept', fields: { code: 'STORAGE_FULL' } },
    ]);
    other.session.dispose();
  });
});

describe('AccountService.join (US-41: an import writes its accounts itself)', () => {
  /** What an import hands over once `n`'s secrets and record are stored. */
  async function written(t: TestAccounts, n: number): Promise<JoinedAccount> {
    const id = accountIdFromBytes(new Uint8Array(16).fill(0xa0 + n));
    const secrets = { username: `USER${String(n)}`, password: 'PASS' };
    const account: Account = {
      id,
      sourceType: 'xtream',
      nickname: `Trial ${String(n)}`,
      config: { baseUrl: OTHER_SERVER },
      sourceKey: sourceKeyOf('xtream', {
        scheme: 'http',
        host: 'other.provider.example',
        port: 8080,
      }),
      libraryKey: OTHER_LIBRARY,
      order: 10 + n,
      isActive: false,
      status: UNCHECKED,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await t.secretStore.set(id, secrets);
    await t.db.put(LIBRARY_STORES.accounts, account);
    return { account, secrets };
  }

  it('lists them after the others and leaves the one in use alone', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const done = await t.accounts.join(async () => {
      const added = [await written(t, 1), await written(t, 2)];
      // The list moves once the write is done, not before.
      expect(t.session.accounts.get()).toHaveLength(2);
      return { added, result: 'the counts' };
    });
    await flush();
    expect(done).toEqual({ result: 'the counts', opened: null, openError: null });
    expect(
      t.session.accounts
        .get()
        .map(({ nickname }) => nickname)
        .slice(2),
    ).toEqual(['Trial 1', 'Trial 2']);
    expect(
      t.session.accounts
        .get()
        .slice(0, 2)
        .map(({ id }) => id),
    ).toEqual([a, b]);
    expect(t.session.active.get()?.id).toBe(a);
    expect(t.events).toEqual([]);
    // US-10: the logger masks them from now on.
    expect(lastOf(t.redacted)).toContain('USER2');
  });

  it('with none in use, the first is opened and its account checked', async () => {
    const t = await setupAccounts();
    const done = await t.accounts.join(async () => ({
      added: [await written(t, 1), await written(t, 2)],
      result: null,
    }));
    await flush();
    const [first] = t.session.accounts.get();
    expect(done).toEqual({ result: null, opened: first?.id, openError: null });
    expect(t.session.active.get()).toMatchObject({
      nickname: 'Trial 1',
      libraryKey: OTHER_LIBRARY,
    });
    expect(t.events).toContain(`check:${String(first?.id)}`);
    expect(lastOf(t.noted)).toBe(true);
  });

  it('one that doesn’t open is kept, and says why', async () => {
    const t = await setupAccounts();
    t.data.openFailure = fail('STORAGE_LOST', 'switch-account');
    const done = await t.accounts.join(async () => ({
      added: [await written(t, 1)],
      result: null,
    }));
    expect(done).toMatchObject({ opened: null, openError: { code: 'STORAGE_LOST' } });
    expect(t.session.accounts.get()).toHaveLength(1);
  });

  it('nothing added publishes nothing; a write that fails rejects, the list as it was', async () => {
    const t = await setupAccounts();
    await savedAndBack(t);
    const seen = vi.fn();
    t.session.accounts.subscribe(seen);
    const nothing = await t.accounts.join(() => Promise.resolve({ added: [], result: 1 }));
    expect(nothing).toEqual({ result: 1, opened: null, openError: null });
    const full = fail('STORAGE_FULL', 'import');
    await expect(t.accounts.join(() => Promise.reject(full))).rejects.toBe(full);
    expect(seen).not.toHaveBeenCalled();
    // The queue goes on.
    await t.accounts.rename(t.session.accounts.get()[1]?.id as AccountId, 'Sister');
    expect(t.session.accounts.get()[1]?.nickname).toBe('Sister');
  });
});

describe('AccountService.keepAll (CORE-17; ADR-0012 §8, US-05 AC11)', () => {
  /** A checked draft of `username`, as the handoff's rows hold them. */
  async function checked(
    t: TestAccounts,
    username: string,
    { server = SERVER, status = ACTIVE }: { server?: string; status?: AccountStatus } = {},
  ): Promise<{ draft: AccountDraft; status: AccountStatus; nickname: string }> {
    const made = t.accounts.draft('xtream', form(server, username, `PASS-${username}`));
    if (!made.ok) throw new Error('bad placeholder form');
    t.data.answer = () => Promise.resolve(status);
    const answer = await t.accounts.validate(made.value);
    t.events.length = 0;
    return { draft: made.value, status: answer, nickname: `Trial ${username.slice(4)}` };
  }
  const nicknames = (t: TestAccounts) => t.session.accounts.get().map((view) => view.nickname);

  it('saves new accounts after the others, in order, and leaves the one in use alone', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const one = await checked(t, 'USER1');
    const two = await checked(t, 'USER2', { server: OTHER_SERVER });
    const done = await t.accounts.keepAll([one, two]);
    await flush();
    const ids = done.kept.map((each) => (each.ok ? each.value : null));
    expect(t.session.accounts.get().map((view) => view.id)).toEqual([a, b, ...ids]);
    expect(nicknames(t).slice(2)).toEqual(['Trial 1', 'Trial 2']);
    expect(record(t, ids[0] as AccountId)).toMatchObject({ order: 2, isActive: false });
    expect((await t.secretStore.get(ids[1] as AccountId))?.password).toBe('PASS-USER2');
    // Nothing opened, nothing stopped, nobody asked again.
    expect(t.events).toEqual([]);
    expect(done).toMatchObject({ opened: null, openError: null });
    expect(t.session.active.get()?.id).toBe(a);
  });

  it('updates a saved account in place, and it stays the one in use though it was out', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.data.answer = () => Promise.resolve({ ...ACTIVE, state: 'expired' });
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    await t.session.refreshStatus(a, 'user');
    const other = await checked(t, 'USER1');
    const same = await checked(t, 'USER');
    const before = record(t, a);
    const done = await t.accounts.keepAll([other, { ...same, into: a }]);
    await flush();
    expect(done.kept[1]).toEqual({ ok: true, value: a });
    expect(done.opened).toBeNull();
    // US-08 AC1: its name, place and library stay; its session opens again with the new login.
    expect(record(t, a)).toMatchObject({
      nickname: before.nickname,
      order: before.order,
      libraryKey: before.libraryKey,
      status: ACTIVE,
    });
    expect(t.data.open.get(a)?.secrets).toEqual({ username: 'USER', password: 'PASS-USER' });
    expect(t.session.active.get()).toMatchObject({ id: a, status: ACTIVE });
  });

  it('opens the first one kept as Active when none is in use', async () => {
    const t = await setupAccounts();
    const anyway = { ...(await checked(t, 'USER1')), status: UNCHECKED };
    const two = await checked(t, 'USER2');
    const three = await checked(t, 'USER3');
    const done = await t.accounts.keepAll([anyway, two, three]);
    await flush();
    const [, second] = done.kept;
    expect(second).toEqual({ ok: true, value: done.opened });
    expect(t.session.active.get()?.nickname).toBe('Trial 2');
    // The check just made counts: opening it doesn't ask again.
    expect(t.events).toEqual(['stop:account-switch', `open:${String(done.opened)}`]);
    expect(t.noted).toContain(true);
  });

  it('opens an unchecked one only when none is in use and none is Active', async () => {
    const t = await setupAccounts();
    const anyway = { ...(await checked(t, 'USER1')), status: UNCHECKED };
    const first = await t.accounts.keepAll([anyway]);
    expect(first.opened).not.toBeNull();
    const { opened } = await t.accounts.keepAll([
      { ...(await checked(t, 'USER2')), status: UNCHECKED },
    ]);
    expect(opened).toBeNull();
    expect(t.session.active.get()?.id).toBe(first.opened);
  });

  it.each([
    ['expired', () => Promise.resolve<AccountStatus>({ ...ACTIVE, state: 'expired' })],
    ['disabled', () => Promise.resolve<AccountStatus>({ ...ACTIVE, state: 'banned' })],
    ['refused', () => Promise.reject(fail('AUTH_REFUSED', 'check-account'))],
  ] as const)('leaves an account in use that is still %s for an Active one', async (_, answer) => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.answer = answer;
    await t.session.refreshStatus(a, 'user').catch(() => undefined);
    const done = await t.accounts.keepAll([await checked(t, 'USER1')]);
    await flush();
    expect(done.kept).toEqual([{ ok: true, value: done.opened }]);
    expect(t.session.active.get()?.id).toBe(done.opened);
    // Kept, not removed: only the one in use changed (OD-16 item 2).
    expect(t.session.accounts.get().map((view) => view.id)).toContain(a);
  });

  it('keeps the others when one can’t be written, and says which', async () => {
    const t = await setupAccounts();
    const one = await checked(t, 'USER1');
    const two = await checked(t, 'USER2');
    const three = await checked(t, 'USER3', { status: { ...ACTIVE, state: 'expired' } });
    const set = t.secretStore.set.bind(t.secretStore);
    vi.spyOn(t.secretStore, 'set').mockImplementation((id, secrets) =>
      secrets.username === 'USER1'
        ? Promise.reject(fail('STORAGE_FULL', 'save-library'))
        : set(id, secrets),
    );
    const gone = '0'.repeat(32) as AccountId;
    const done = await t.accounts.keepAll([one, two, three, { ...one, into: gone }]);
    expect(done.kept).toMatchObject([
      { ok: false, error: { code: 'STORAGE_FULL', op: 'save-account' } },
      { ok: true },
      { ok: false, error: { code: 'ACCOUNT_EXPIRED', op: 'save-account' } },
      { ok: false, error: { code: 'UNKNOWN', op: 'replace-account' } },
    ]);
    expect(nicknames(t)).toEqual(['Trial 2']);
    expect(JSON.stringify(t.log.lines)).not.toMatch(/PASS|Trial|provider\.example/);
  });

  it('brings the account in use back when the new one doesn’t open', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.answer = () => Promise.resolve({ ...ACTIVE, state: 'expired' });
    await t.session.refreshStatus(a, 'user');
    const one = await checked(t, 'USER1');
    const open = t.data.openSession.bind(t.data);
    vi.spyOn(t.data, 'openSession').mockImplementation((request) =>
      request.accountId === a ? open(request) : Promise.reject(fail('UNKNOWN', 'start')),
    );
    const done = await t.accounts.keepAll([one]);
    expect(done).toMatchObject({
      kept: [{ ok: true }],
      opened: null,
      openError: { code: 'UNKNOWN', op: 'switch-account' },
    });
    expect(t.session.active.get()?.id).toBe(a);
  });

  it('counts an update as made when only its session doesn’t open again', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    const same = await checked(t, 'USER');
    t.data.openFailure = fail('UNKNOWN', 'start');
    const done = await t.accounts.keepAll([{ ...same, into: a }]);
    expect(done).toMatchObject({ kept: [{ ok: true, value: a }], opened: null });
    expect(done.openError).not.toBeNull();
    expect((await t.secretStore.get(a))?.password).toBe('PASS-USER');
  });
});

describe('AccountService.hostChange (US-08 AC3)', () => {
  it('names both hosts, partly hidden, only when the server changes', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    expect(t.accounts.hostChange(a, draftOf(t.accounts, OTHER_SERVER))).toEqual({
      from: 'http://pro•••:8080',
      to: 'http://oth•••:8080',
    });
    expect(t.accounts.hostChange(a, draftOf(t.accounts, SERVER))).toBeNull();
    expect(t.accounts.hostChange('0'.repeat(32) as AccountId, draftOf(t.accounts))).toBeNull();
    expect(t.accounts.hostChange(a, { sourceType: 'xtream', config: 7, secrets: {} })).toBeNull();
  });
});

describe('AccountService.rename (US-06 AC3)', () => {
  it('renames the record and the view', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await t.accounts.rename(b, '  Spare ');
    expect(record(t, b).nickname).toBe('Spare');
    expect(t.session.accounts.get().find((v) => v.id === b)?.nickname).toBe('Spare');
    const updated = record(t, b).updatedAt;
    t.clock.advance(1_000);
    await t.accounts.rename(b, 'Spare');
    expect(record(t, b).updatedAt).toBe(updated);
  });

  it('every view shows the nickname masked, in use or not; the record keeps it as typed (US-10)', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    // The old default (the whole host), and the account's own credentials typed into it.
    await t.accounts.rename(a, 'provider.example 2026-12-10');
    await t.accounts.rename(b, 'Other.Provider.Example user PASS');
    expect(record(t, a).nickname).toBe('provider.example 2026-12-10');
    const shown = t.session.accounts.get().map((view) => view.nickname);
    expect(shown).toEqual(['pro••• 2026-12-10', 'oth••• ••• •••']);
    expect(t.session.active.get()?.nickname).toBe('pro••• 2026-12-10');
    // Another server's name is not this account's host: it stays.
    await t.accounts.rename(a, 'Spare second.example');
    expect(t.session.active.get()?.nickname).toBe('Spare second.example');
    // New credentials (replace in place): the old ones are just words now, the new ones masked.
    await t.accounts.replace(a, draftOf(t.accounts, SERVER, 'NEWPASS'), { keepLibrary: false });
    await t.accounts.rename(a, 'PASS NEWPASS');
    expect(t.session.active.get()?.nickname).toBe('PASS •••');
  });

  it('refuses an empty name or an unknown account, and says when it can’t store it', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await expect(t.accounts.rename(b, '')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'rename-account' },
    });
    await expect(t.accounts.rename('0'.repeat(32) as AccountId, 'Spare')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'rename-account' },
    });
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await expect(other.accounts.rename(b, 'Spare')).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'rename-account' },
    });
    other.session.dispose();
  });
});

describe('AccountService.remove (US-06 AC3)', () => {
  it('removes an inactive account, its secrets and its cache, and keeps its library', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const library = createLibraryRepository({ db: t.db, clock: t.clock, log: t.log });
    const snapshot = { title: 'Example 1' };
    await library.setFavourite(
      {
        itemKey: itemKeyOf(OTHER_LIBRARY, 'live', '1'),
        libraryKey: OTHER_LIBRARY,
        kind: 'live',
        snapshot,
      },
      true,
    );
    await t.accounts.remove(b);
    // CORE-07c clears only through an open session: a short one, with the stored secrets.
    expect(t.events).toEqual([`open:${b}`, `clear:${b}:account`, `close:${b}`]);
    expect(t.data.open.get(b)).toBeUndefined();
    expect(rows(t, LIBRARY_STORES.accounts).map((row) => row.id)).toEqual([a]);
    expect(await t.secretStore.get(b)).toBeUndefined();
    expect(await library.favourites(OTHER_LIBRARY)).toHaveLength(1);
    expect(t.session.active.get()?.id).toBe(a);
    expect(lastOf(t.noted)).toBe(true);
  });

  it('removes the active account after stopping playback: no account is active then', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    await t.accounts.remove(a);
    expect(t.events).toEqual(['stop:account-switch', `clear:${a}:account`, `close:${a}`]);
    expect(t.session.active.get()).toBeNull();
    expect(t.session.accounts.get().map((v) => v.id)).toEqual([b]);
    await t.accounts.remove(b);
    expect(lastOf(t.noted)).toBe(false);
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([]);
  });

  it('removes the account all the same when its cache can’t be cleared', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    t.data.clearFailure = fail('UNKNOWN', 'clear-cache');
    await t.accounts.remove(b);
    expect(t.session.accounts.get()).toHaveLength(1);
    expect(t.data.open.has(b)).toBe(false);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts: cache not cleared',
      fields: { code: 'UNKNOWN' },
    });
  });

  it('leaves the cache to its budget when the secrets are gone', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await t.secretStore.delete(b);
    await t.accounts.remove(b);
    expect(t.events).toEqual([]);
    expect(t.session.accounts.get()).toHaveLength(1);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts: cache left to its budget',
      fields: { scope: 'account' },
    });
  });

  it('does nothing for an unknown account, and says when it can’t delete one', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    await t.accounts.remove('0'.repeat(32) as AccountId);
    expect(t.events).toEqual([]);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await expect(other.accounts.remove(b)).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'remove-account' },
    });
    other.session.dispose();
  });

  it('refuses a lookup while the account goes, so its session never opens again (ADR-0020 §1.4)', async () => {
    const t = await setupAccounts();
    const { b } = await savedAndBack(t);
    // The finder asks for the account between its session's close and its secrets' deletion.
    let lookup: Promise<unknown> | undefined;
    const deleted = t.secretStore.delete.bind(t.secretStore);
    vi.spyOn(t.secretStore, 'delete').mockImplementationOnce(async (id) => {
      lookup = t.pool.hold(id, 'lookup', 'load-categories').catch((caught: unknown) => caught);
      await flush();
      await deleted(id);
    });
    await t.accounts.remove(b);
    expect(await lookup).toMatchObject({ error: { code: 'UNKNOWN', op: 'load-categories' } });
    expect(t.events).toEqual([`open:${b}`, `clear:${b}:account`, `close:${b}`]);
    expect(t.data.open.has(b)).toBe(false);
  });

  it('lets an account it couldn’t remove be held again', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const refuse = () => Promise.reject(fail('STORAGE_FULL', 'save-library'));
    vi.spyOn(t.secretStore, 'delete').mockImplementationOnce(refuse);
    await expect(t.accounts.remove(b)).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'remove-account' },
    });
    (await t.pool.hold(b, 'lookup', 'load-categories')).release();
    expect(t.data.open.has(b)).toBe(true);

    vi.spyOn(t.secretStore, 'clear').mockImplementationOnce(refuse);
    await expect(t.accounts.removeAll()).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'remove-all-accounts' },
    });
    expect(t.data.open.size).toBe(0);
    await t.session.activate(a);
    expect(t.session.active.get()?.id).toBe(a);
  });
});

describe('AccountService.removeAll (US-10 AC3)', () => {
  it('stops playback and removes every account, secret and cache entry', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    await t.accounts.removeAll();
    expect(t.events).toEqual(['stop:account-switch', `clear:${a}:all`, `close:${a}`]);
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual([]);
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual([]);
    expect(t.session.accounts.get()).toEqual([]);
    expect(t.session.active.get()).toBeNull();
    expect(lastOf(t.noted)).toBe(false);
  });

  it('clears the cache through a short session when no account is active', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    await t.accounts.remove(a);
    t.events.length = 0;
    await t.accounts.removeAll();
    expect(t.events).toEqual(['stop:account-switch', `open:${b}`, `clear:${b}:all`, `close:${b}`]);
    expect(t.session.accounts.get()).toEqual([]);
  });

  it('says when it can’t empty the stores', async () => {
    const t = await setupAccounts();
    await savedAndBack(t);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await expect(other.accounts.removeAll()).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'remove-all-accounts' },
    });
    other.session.dispose();
  });

  it('runs a change asked for meanwhile after it', async () => {
    const t = await setupAccounts();
    await savedAndBack(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const [removed, saved] = await Promise.all([t.accounts.removeAll(), saveAccount(t, 'New')]);
    expect(removed).toBeUndefined();
    expect(t.session.active.get()?.id).toBe(saved);
  });
});

describe('AccountService.clearCache (US-53 "Clear catalogue cache")', () => {
  it('clears every account’s cache through the active session, and keeps the rest', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    const library = createLibraryRepository({ db: t.db, clock: t.clock, log: t.log });
    const film = itemKeyOf(LIBRARY, 'movie', '7');
    await library.setFavourite(
      { itemKey: film, libraryKey: LIBRARY, kind: 'movie', snapshot: { title: 'Example 7' } },
      true,
    );
    await library.saveProgress({
      itemKey: film,
      libraryKey: LIBRARY,
      kind: 'movie',
      positionSec: 120,
      durationSec: 1000,
      snapshot: { title: 'Example 7' },
    });
    const before = {
      accounts: rows(t, LIBRARY_STORES.accounts),
      secrets: rows(t, LIBRARY_STORES.secrets),
    };
    await t.accounts.clearCache();
    // One clear of every account's entries ('all'), no stop, no switch, no second session.
    expect(t.events).toEqual([`clear:${a}:all`]);
    expect(rows(t, LIBRARY_STORES.accounts)).toEqual(before.accounts);
    expect(rows(t, LIBRARY_STORES.secrets)).toEqual(before.secrets);
    expect(await library.favourites(LIBRARY)).toHaveLength(1);
    expect(await library.progress(LIBRARY)).toHaveLength(1);
    expect(t.session.active.get()?.id).toBe(a);
    expect(t.session.accounts.get().map((view) => view.id)).toEqual([a, b]);
  });

  it('opens a short session when no account is active, and does nothing with none to open', async () => {
    const t = await setupAccounts();
    const { a, b } = await savedAndBack(t);
    await t.accounts.remove(a);
    t.events.length = 0;
    await t.accounts.clearCache();
    expect(t.events).toEqual([`open:${b}`, `clear:${b}:all`, `close:${b}`]);
    expect(t.session.active.get()).toBeNull();
    await t.accounts.removeAll();
    t.events.length = 0;
    await t.accounts.clearCache();
    expect(t.events).toEqual([]);
  });

  it('says when the cache couldn’t be cleared, op clear-cache', async () => {
    const t = await setupAccounts();
    const { a } = await savedAndBack(t);
    t.data.clearFailure = fail('UNKNOWN', 'clear-cache', { details: 'IndexedDB AbortError' });
    await expect(t.accounts.clearCache()).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'clear-cache' },
    });
    // The account in use stays in use.
    expect(t.session.active.get()?.id).toBe(a);
    t.data.clearFailure = null;
    await t.accounts.remove(a);
    // The short session of the account left can't open.
    t.data.openFailure = fail('PROVIDER_UNREACHABLE', 'start');
    await expect(t.accounts.clearCache()).rejects.toMatchObject({
      error: { code: 'PROVIDER_UNREACHABLE', op: 'clear-cache' },
    });
  });
});
