// The account form's sessions (WSK-01, WSK-02, US-02, US-04) and the Accounts manager's saved accounts
// (US-06). The saved session over CORE-11a's real services on the in-memory `salon-library` and a
// stand-in DataClient: the check (which saves nothing), the card's Save account and Save anyway, the
// refusals, every login kept (OD-11), switch, rename and delete, replace in place (US-08), the
// masked nicknames, Remove all accounts and the hosts Diagnostics masks (US-10), the redactor, and
// a storage inspection. The page session (no storage) over a stand-in DataClient. Placeholders only:
// provider.example, second.example, USER / PASS.
import { BOOT_MARKER_KEY } from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import { UNCHECKED } from '@salon/core/app';
import { AppFailure, accountIdFromBytes, appError, type AccountStatus } from '@salon/core/domain';
import type { CheckResult } from '@salon/ui';
import { describe, expect, it, vi } from 'vitest';
import {
  DAY,
  FIELDS,
  NOW,
  SERVER,
  device,
  libraryRows,
  savedSession,
  signIn,
  startOn,
  type Device,
} from './accounts.test-support.ts';
import { createPageSession } from './page-session.ts';
import { createRedactor, createSavedSession, nicknameOf } from './session.ts';

const signal = () => new AbortController().signal;
const accountIdOf = (n: number) => accountIdFromBytes(new Uint8Array(16).fill(n));

/** The account a check offers to save: the card's Save account, or its Save anyway. */
function toSave(result: CheckResult) {
  const account = result.kind === 'checked' ? result.account : undefined;
  const unchecked = result.kind === 'failed' ? result.unchecked : undefined;
  const offered = account ?? unchecked;
  if (offered === undefined) throw new Error(`nothing to save: ${result.kind}`);
  return offered;
}

async function saved(on: Device = device()) {
  const started = await startOn(on);
  return { on, started, session: savedSession(started, on.clock) };
}

/** No user name, password or stream path anywhere in a record (US-08 AC5, M1-4). */
const CREDENTIALS = /USER|PASS|\/(live|movie|series)\//;

/** A second provider account (OD-11: every login stays saved). */
const SECOND = { ...FIELDS, server: 'http://second.example:8080' } as const;

describe('the saved session (WSK-02)', () => {
  it('checks the account and saves nothing; the card’s Save account saves it, its secrets apart, and makes it active', async () => {
    const { on, started, session } = await saved();
    expect(session.keeping).toBe('device');
    expect(session.active.get()).toBeNull();
    const checked = await session.check(FIELDS, signal());
    // What the card shows (US-04 AC1): the status, the host as every screen hides it, the nickname.
    expect(checked).toMatchObject({
      kind: 'checked',
      status: { state: 'active', expiresAt: null },
      account: { host: 'http://pro•••:8080', nickname: 'pro••• 2026-12-10' },
    });
    expect(JSON.stringify(checked)).not.toMatch(CREDENTIALS);
    expect(started.events).toEqual(['check:draft']);
    expect(libraryRows(on.memory)).toMatchObject({ accounts: [], secrets: [] });
    expect(session.active.get()).toBeNull();

    // The nickname is the card's, as the person left it.
    expect(await toSave(checked).save('Living room')).toEqual({ kind: 'saved' });
    const active = session.active.get();
    expect(active).toMatchObject({ libraryKey: 'xtream:http://provider.example:8080' });
    // The check, then the save's switch: playback stopped first (US-07 AC2), then the session.
    expect(started.events.slice(0, 3)).toEqual([
      'check:draft',
      'stop:account-switch',
      `open:${String(active?.id)}`,
    ]);
    const { accounts, secrets } = libraryRows(on.memory);
    expect(accounts).toMatchObject([
      { config: { baseUrl: SERVER }, nickname: 'Living room', isActive: true },
    ]);
    expect(secrets).toEqual([
      { accountId: active?.id, secrets: { username: 'USER', password: 'PASS' } },
    ]);
    expect(JSON.parse(on.boot.items.get(BOOT_MARKER_KEY) ?? '{}')).toMatchObject({
      accounts: true,
    });
    started.accounts?.dispose();
  });

  it('storage inspection: the credentials are in the SecretStore and nowhere else', async () => {
    const { on, started, session } = await saved();
    (await session.pasteReader())(`${SERVER}/get.php?username=USER&password=PASS`);
    await signIn(session, FIELDS, signal());
    const { secrets, ...library } = libraryRows(on.memory);
    expect(JSON.stringify(library)).not.toMatch(CREDENTIALS);
    expect(JSON.stringify(secrets)).toMatch(/USER/);
    expect(JSON.stringify([...on.boot.items])).not.toMatch(CREDENTIALS);
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS|provider\.example/);
    started.accounts?.dispose();
  });

  it('names refused fields and sends nothing', async () => {
    const { started, session } = await saved();
    expect(await session.check({ ...FIELDS, server: '', password: '' }, signal())).toEqual({
      kind: 'invalid',
      fields: [
        { field: 'baseUrl', code: 'required' },
        { field: 'password', code: 'required' },
      ],
    });
    expect(started.events).toEqual([]);
    started.accounts?.dispose();
  });

  it('an expired or disabled account: its status for the card, and nothing to save (US-04 AC3)', async () => {
    for (const [state, code] of [
      ['expired', 'ACCOUNT_EXPIRED'],
      ['banned', 'ACCOUNT_DISABLED'],
      ['disabled', 'ACCOUNT_DISABLED'],
    ] as const) {
      const { on, started, session } = await saved();
      const status = { state, checkedAt: NOW, expiresAt: NOW - DAY } satisfies AccountStatus;
      started.data.answer = status;
      const result = await session.check(FIELDS, signal());
      expect(result).toEqual({
        kind: 'failed',
        error: { code, op: 'check-account' },
        status: expect.objectContaining({ state, expiresAt: NOW - DAY }) as unknown,
      });
      expect('unchecked' in result).toBe(false);
      expect(libraryRows(on.memory)['accounts']).toEqual([]);
      started.accounts?.dispose();
    }
  });

  it('a check with no usable answer offers the account unchecked; Save anyway saves it so (US-04 AC4)', async () => {
    const { on, started, session } = await saved();
    started.data.answer = new AppFailure(appError('PROVIDER_UNREACHABLE', 'check-account'));
    const result = await session.check(FIELDS, signal());
    expect(result).toMatchObject({
      kind: 'failed',
      error: { code: 'PROVIDER_UNREACHABLE', op: 'check-account' },
      unchecked: { host: 'http://pro•••:8080', nickname: 'pro••• 2026-12-10' },
    });
    expect('status' in result).toBe(false);
    expect(libraryRows(on.memory)['accounts']).toEqual([]);
    expect(session.active.get()).toBeNull();

    expect(await toSave(result).save('pro••• 2026-12-10')).toEqual({ kind: 'saved' });
    // Its state unknown until its first use checks it again (CORE-11a's UNCHECKED).
    expect(libraryRows(on.memory)['accounts']).toMatchObject([
      { nickname: 'pro••• 2026-12-10', isActive: true },
    ]);
    expect(session.header.active.get()?.status).toMatchObject({ state: UNCHECKED.state });
    started.accounts?.dispose();
  });

  it('a refused login passes through, and nothing is saved', async () => {
    const { on, started, session } = await saved();
    started.data.answer = new AppFailure(appError('AUTH_REFUSED', 'check-account'));
    expect(await session.check(FIELDS, signal())).toMatchObject({
      kind: 'failed',
      error: { code: 'AUTH_REFUSED', op: 'check-account' },
    });
    expect(libraryRows(on.memory)['secrets']).toEqual([]);
    expect(session.active.get()).toBeNull();
    started.accounts?.dispose();
  });

  it('a check left behind (the screen closed) saves nothing', async () => {
    const { on, started, session } = await saved();
    const left = new AbortController();
    left.abort();
    expect((await session.check(FIELDS, left.signal)).kind).toBe('failed');
    expect(libraryRows(on.memory)['accounts']).toEqual([]);
    started.accounts?.dispose();
  });

  it('a session that doesn’t open: the save fails with op switch-account, and Save account can try again', async () => {
    const { on, started, session } = await saved();
    const checked = await session.check(FIELDS, signal());
    started.data.openFailure = new AppFailure(appError('UNKNOWN', 'start'));
    expect(await toSave(checked).save('Living room')).toEqual({
      kind: 'failed',
      error: { code: 'UNKNOWN', op: 'switch-account' },
    });
    expect(started.log.entries().map((entry) => entry.message)).toContain(
      'session: the account was not saved',
    );
    // The account written before its session failed is gone: Save account again saves it once.
    expect(libraryRows(on.memory)).toMatchObject({ accounts: [], secrets: [] });
    started.data.openFailure = null;
    expect(await toSave(checked).save('Living room')).toEqual({ kind: 'saved' });
    expect(session.active.get()).not.toBeNull();
    expect(libraryRows(on.memory)['accounts']).toHaveLength(1);
    started.accounts?.dispose();
  });

  it('a second login keeps the first (OD-11): both saved, the new one in use, and both there at the next start', async () => {
    const { on, started, session } = await saved();
    await signIn(session, FIELDS, signal());
    const first = session.active.get()?.id;
    expect(await signIn(session, SECOND, signal())).toEqual({ kind: 'signed-in' });
    const second = session.active.get()?.id;
    expect(second).not.toBe(first);
    expect(libraryRows(on.memory)['accounts']).toMatchObject([
      { id: first, config: { baseUrl: SERVER }, isActive: false },
      { id: second, config: { baseUrl: 'http://second.example:8080' }, isActive: true },
    ]);
    expect(libraryRows(on.memory)['secrets']).toHaveLength(2);

    // A third whose session doesn't open: nothing written, and the one in use before opens again.
    vi.spyOn(started.data, 'openSession').mockRejectedValueOnce(
      new AppFailure(appError('UNKNOWN', 'start')),
    );
    expect(await signIn(session, { ...FIELDS, server: 'http://third.example' }, signal())).toEqual({
      kind: 'failed',
      error: { code: 'UNKNOWN', op: 'switch-account' },
    });
    expect(session.active.get()?.id).toBe(second);
    expect(libraryRows(on.memory)['accounts']).toHaveLength(2);

    started.accounts?.dispose();
    const next = await startOn(on);
    expect(next.accounts?.services.session.accounts.get().map((view) => view.id)).toEqual([
      first,
      second,
    ]);
    expect(next.accounts?.services.session.active.get()?.id).toBe(second);
    next.accounts?.dispose();
  });

  it('gives the header the active account as CORE-11a shows it, and follows a switch (UI-07)', async () => {
    const { started, session } = await saved();
    expect(session.header.active.get()).toBeNull();
    await signIn(session, FIELDS, signal());
    const shown = session.header.active.get();
    expect(shown).toMatchObject({
      nickname: 'pro••• 2026-12-10',
      maskedHost: 'http://pro•••:8080',
      status: { state: 'active' },
      checking: false,
    });
    expect(JSON.stringify(shown)).not.toMatch(CREDENTIALS);
    await signIn(session, SECOND, signal());
    expect(session.header.active.get()).toMatchObject({
      nickname: 'sec••• 2026-12-10',
      maskedHost: 'http://sec•••:8080',
    });
    started.accounts?.dispose();
  });

  it('never shows the whole server address or a credential in the header: CORE-11a’s view masks the nickname (US-10)', async () => {
    const { on, started, session } = await saved();
    await signIn(session, FIELDS, signal());
    const accounts = started.accounts?.services.accounts;
    const id = session.active.get()?.id;
    if (accounts === undefined || id === undefined) throw new Error('no account');
    // The default nickname before CHORE-UI-8, as an account saved then keeps it: stored as it is,
    // shown with the host partly hidden by CORE-11a, which the header shows as it is.
    await accounts.rename(id, 'provider.example 2026-12-10');
    expect(libraryRows(on.memory)['accounts']).toMatchObject([
      { nickname: 'provider.example 2026-12-10' },
    ]);
    expect(started.accounts?.services.session.active.get()?.nickname).toBe('pro••• 2026-12-10');
    expect(session.header.active.get()?.nickname).toBe('pro••• 2026-12-10');
    // Whatever its case, wherever it is in the nickname; the account's own credentials too.
    await accounts.rename(id, 'Living room (Provider.Example) user PASS');
    expect(session.header.active.get()?.nickname).toBe('Living room (pro•••) ••• •••');
    // A nickname without them, unchanged; and nothing else of the session reaches the header.
    await accounts.rename(id, 'Living room');
    expect(session.header.active.get()).toEqual({
      nickname: 'Living room',
      maskedHost: 'http://pro•••:8080',
      status: expect.objectContaining({ state: 'active' }) as unknown,
      countdown: { band: 'never', minutesLeft: null },
      checking: false,
    });
    expect(JSON.stringify(session.header.active.get())).not.toContain('provider.example');
    started.accounts?.dispose();
  });

  it('hides the whole host only, never the same letters inside a word (a one-label LAN host)', async () => {
    const { started, session } = await saved();
    await signIn(session, { ...FIELDS, server: 'http://tv:8080' }, signal());
    const accounts = started.accounts?.services.accounts;
    const id = session.active.get()?.id;
    if (accounts === undefined || id === undefined) throw new Error('no account');
    expect(session.header.active.get()?.nickname).toBe('t••• 2026-12-10');
    await accounts.rename(id, 'Mytvbox, on TV. tv-room');
    expect(session.header.active.get()?.nickname).toBe('Mytvbox, on t•••. tv-room');
    started.accounts?.dispose();
  });

  it('every credential the login reads goes to the redactor with the saved ones', async () => {
    const { started, session } = await saved();
    await signIn(session, FIELDS, signal());
    (await session.pasteReader())(`${SERVER}/get.php?username=OTHERUSER&password=OTHERPASS`);
    session.cleanServer(`${SERVER}/get.php?username=THIRDUSER&password=THIRDPASS`);
    expect(started.secrets[started.secrets.length - 1]).toEqual([
      'USER',
      'PASS',
      'OTHERUSER',
      'OTHERPASS',
      'THIRDUSER',
      'THIRDPASS',
    ]);
    started.accounts?.dispose();
  });
});

describe('the Accounts manager’s saved accounts (US-06, over CORE-11a)', () => {
  /** Two saved accounts, the second in use, and the events so far forgotten. */
  async function twoAccounts() {
    const { on, started, session } = await saved();
    await signIn(session, FIELDS, signal());
    const first = session.active.get()?.id;
    await signIn(session, SECOND, signal());
    const second = session.active.get()?.id;
    const services = started.accounts?.services;
    if (first === undefined || second === undefined || services === undefined) {
      throw new Error('not signed in');
    }
    started.events.length = 0;
    return { on, started, services, session, first, second };
  }

  const messages = (started: { log: { entries(): readonly { message: string }[] } }) =>
    started.log.entries().map((entry) => entry.message);

  it('lists every saved account in the user’s order with what a row shows, the one in use marked; nothing secret, no whole host', async () => {
    const { started, services, session, first, second } = await twoAccounts();
    expect(session.saved.keeping).toBe('device');
    const list = session.saved.list.get();
    expect(list).toMatchObject([
      {
        id: first,
        nickname: 'pro••• 2026-12-10',
        maskedHost: 'http://pro•••:8080',
        status: { state: 'active' },
        countdown: { band: 'never', minutesLeft: null },
        isActive: false,
        checkError: null,
      },
      {
        id: second,
        nickname: 'sec••• 2026-12-10',
        maskedHost: 'http://sec•••:8080',
        isActive: true,
      },
    ]);
    expect(Object.keys(list[0] ?? {}).sort()).toEqual([
      'checkError',
      'checking',
      'countdown',
      'id',
      'isActive',
      'maskedHost',
      'nickname',
      'status',
    ]);
    expect(JSON.stringify(list)).not.toMatch(CREDENTIALS);
    expect(JSON.stringify(list)).not.toMatch(/provider\.example|second\.example/);

    // An older default nickname naming the whole host shows it partly hidden, in use or not (05 P8),
    // and the account's own credentials masked wherever the nickname holds them (US-10).
    await services.accounts.rename(first, 'provider.example 2026-12-09');
    await services.accounts.rename(second, 'Second.Example 2026-12-10 (USER, pass)');
    expect(session.saved.list.get().map((account) => account.nickname)).toEqual([
      'pro••• 2026-12-09',
      'sec••• 2026-12-10 (•••, •••)',
    ]);
    // So do the replace form and the card's Replace (US-08).
    expect((await session.target(second))?.nickname).toBe('sec••• 2026-12-10 (•••, •••)');
    // A short word that only starts as the host does, and any other nickname: as they are.
    await services.accounts.rename(first, 'Pro 2026-12-09');
    await services.accounts.rename(second, 'Living room');
    expect(session.saved.list.get().map((account) => account.nickname)).toEqual([
      'Pro 2026-12-09',
      'Living room',
    ]);
    started.accounts?.dispose();
  });

  it('Switch to this account stops playback first, closes the one in use and opens it', async () => {
    const { started, session, first, second } = await twoAccounts();
    expect(await session.saved.activate(first)).toEqual({ kind: 'done' });
    expect(started.events[0]).toBe('stop:account-switch');
    expect(started.events).toEqual(expect.arrayContaining([`close:${second}`, `open:${first}`]));
    expect(session.active.get()?.id).toBe(first);
    expect(session.saved.list.get().map((account) => account.isActive)).toEqual([true, false]);
    expect(session.header.active.get()?.maskedHost).toBe('http://pro•••:8080');
    started.accounts?.dispose();
  });

  it('an account that doesn’t open: the switch fails, logged by its code, and the one in use before opens again', async () => {
    const { started, session, first, second } = await twoAccounts();
    vi.spyOn(started.data, 'openSession').mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'start')),
    );
    expect(await session.saved.activate(first)).toMatchObject({
      kind: 'failed',
      error: { op: 'switch-account' },
    });
    expect(session.active.get()?.id).toBe(second);
    expect(started.events).toContain(`open:${second}`);
    expect(messages(started)).toContain('session: an account action failed');
    // A switch that didn't happen leaves the one in use before as it was (US-07).
    expect(session.saved.previous.get()).toBe(first);
    started.accounts?.dispose();
  });

  it('the account in use before (US-07): follows each switch, kept on the device for the next start; a deleted one stops being it', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    // The second login made the first the one in use before.
    expect(session.saved.previous.get()).toBe(first);
    await session.saved.activate(first);
    expect(session.saved.previous.get()).toBe(second);
    // A `Setting` record of the AccountId alone (03 §5.2).
    await vi.waitFor(() =>
      expect(libraryRows(on.memory)['settings']).toContainEqual({
        key: 'accounts.previous',
        value: second,
        updatedAt: expect.any(Number) as number,
      }),
    );

    started.accounts?.dispose();
    const next = await startOn(on);
    const again = savedSession(next, on.clock);
    await vi.waitFor(() => expect(again.saved.previous.get()).toBe(second));
    expect(await again.saved.remove(second)).toEqual({ kind: 'removed', left: 1 });
    expect(again.saved.previous.get()).toBeNull();
    next.accounts?.dispose();
  });

  it('the one in use deleted: the account opened in its place doesn’t make it the one before', async () => {
    const { started, session, second } = await twoAccounts();
    await session.saved.remove(second);
    expect(session.saved.previous.get()).toBeNull();
    started.accounts?.dispose();
  });

  it('Rename: the new nickname in the list and the header; an empty one is refused and changes nothing', async () => {
    const { started, session, first, second } = await twoAccounts();
    expect(await session.saved.rename(second, 'Kitchen')).toEqual({ kind: 'done' });
    expect(await session.saved.rename(first, 'Bedroom')).toEqual({ kind: 'done' });
    expect(session.saved.list.get().map((account) => account.nickname)).toEqual([
      'Bedroom',
      'Kitchen',
    ]);
    expect(session.header.active.get()?.nickname).toBe('Kitchen');
    expect(await session.saved.rename(first, '   ')).toEqual({
      kind: 'failed',
      error: { code: 'UNKNOWN', op: 'rename-account' },
    });
    expect(session.saved.list.get()[0]?.nickname).toBe('Bedroom');
    started.accounts?.dispose();
  });

  it('Delete an account not in use: it goes with its secrets; the one in use plays on', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    expect(await session.saved.remove(first)).toEqual({ kind: 'removed', left: 1 });
    expect(started.events).not.toContain('stop:account-switch');
    expect(session.active.get()?.id).toBe(second);
    expect(libraryRows(on.memory)['accounts']).toMatchObject([{ id: second }]);
    expect(libraryRows(on.memory)['secrets']).toMatchObject([{ accountId: second }]);
    started.accounts?.dispose();
  });

  it('Delete the one in use: playback stops and the first account left opens; the last one leaves none', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    expect(await session.saved.remove(second)).toEqual({ kind: 'removed', left: 1 });
    expect(started.events[0]).toBe('stop:account-switch');
    expect(started.events).toContain(`open:${first}`);
    expect(session.active.get()?.id).toBe(first);

    expect(await session.saved.remove(first)).toEqual({ kind: 'removed', left: 0 });
    expect(session.active.get()).toBeNull();
    expect(session.saved.list.get()).toEqual([]);
    expect(session.header.active.get()).toBeNull();
    expect(libraryRows(on.memory)).toMatchObject({ accounts: [], secrets: [] });
    expect(JSON.parse(on.boot.items.get(BOOT_MARKER_KEY) ?? '{}')).toMatchObject({
      accounts: false,
    });
    started.accounts?.dispose();
  });

  it('Delete the one in use when the next doesn’t open: deleted, none in use, and why', async () => {
    const { started, session, first, second } = await twoAccounts();
    vi.spyOn(started.data, 'openSession').mockRejectedValueOnce(
      new AppFailure(appError('PROVIDER_UNREACHABLE', 'start')),
    );
    expect(await session.saved.remove(second)).toMatchObject({
      kind: 'removed',
      left: 1,
      openFailed: { op: 'switch-account' },
    });
    expect(session.active.get()).toBeNull();
    expect(session.saved.list.get().map((account) => account.id)).toEqual([first]);
    started.accounts?.dispose();
  });

  it('a failed delete keeps the account, and is logged by its code, never thrown', async () => {
    const { started, services, session, first } = await twoAccounts();
    vi.spyOn(services.accounts, 'remove').mockRejectedValueOnce(new Error('disk gone'));
    expect(await session.saved.remove(first)).toMatchObject({
      kind: 'failed',
      error: { op: 'remove-account' },
    });
    expect(session.saved.list.get()).toHaveLength(2);
    expect(messages(started)).toContain('session: an account action failed');
    expect(JSON.stringify(started.log.entries())).not.toContain('disk gone');
    started.accounts?.dispose();
  });

  it('Remove all accounts (US-10): playback stops, the cache is cleared and the session closed, then every login and record goes; the library stays', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    expect(session.saved.previous.get()).toBe(first);
    expect(await session.saved.removeAll()).toEqual({ kind: 'done' });
    expect(started.events[0]).toBe('stop:account-switch');
    expect(started.events).toEqual(
      expect.arrayContaining([`clear:${second}:all`, `close:${second}`]),
    );
    expect(started.events).not.toContain(`open:${first}`);
    expect(session.active.get()).toBeNull();
    expect(session.header.active.get()).toBeNull();
    expect(session.saved.list.get()).toEqual([]);
    expect(session.saved.previous.get()).toBeNull();
    expect(libraryRows(on.memory)).toMatchObject({ accounts: [], secrets: [] });
    await vi.waitFor(() =>
      expect(libraryRows(on.memory)['settings']).toContainEqual(
        expect.objectContaining({ key: 'accounts.previous', value: null }),
      ),
    );
    expect(JSON.parse(on.boot.items.get(BOOT_MARKER_KEY) ?? '{}')).toMatchObject({
      accounts: false,
    });
    started.accounts?.dispose();
    // The next start opens nothing: Welcome.
    const next = await startOn(on);
    expect(next.accounts?.services.session.accounts.get()).toEqual([]);
    expect(next.accounts?.services.session.active.get()).toBeNull();
    next.accounts?.dispose();
  });

  it('Remove all accounts that fails: logged by its code and op, the accounts still there', async () => {
    const { started, services, session } = await twoAccounts();
    vi.spyOn(services.accounts, 'removeAll').mockRejectedValueOnce(new Error('disk gone'));
    expect(await session.saved.removeAll()).toMatchObject({
      kind: 'failed',
      error: { op: 'remove-all-accounts' },
    });
    expect(session.saved.list.get()).toHaveLength(2);
    expect(messages(started)).toContain('session: an account action failed');
    expect(JSON.stringify(started.log.entries())).not.toContain('disk gone');
    started.accounts?.dispose();
  });

  it('after the browser deleted Salon’s data, Remove all accounts clears Welcome’s notice about it', async () => {
    const on = device();
    const started = await startOn(on);
    if (started.accounts === undefined) throw new Error('no library');
    const session = createSavedSession({
      session: started.accounts.services.session,
      accounts: started.accounts.services.accounts,
      clock: on.clock,
      log: started.log,
      redactor: started.redactor,
      problem: 'storage-lost',
    });
    expect(session.problem.get()).toBe('storage-lost');
    expect(await session.saved.removeAll()).toEqual({ kind: 'done' });
    expect(session.problem.get()).toBeNull();
    started.accounts?.dispose();
  });

  it('the hosts Diagnostics masks (US-10): every saved account’s, a deleted one’s kept for the page', async () => {
    const { started, session, first } = await twoAccounts();
    await vi.waitFor(() =>
      expect([...session.hosts()].sort()).toEqual(['provider.example', 'second.example']),
    );
    await session.saved.remove(first);
    expect([...session.hosts()].sort()).toEqual(['provider.example', 'second.example']);
    started.accounts?.dispose();
  });

  it('refresh checks an account as the user’s check (paced), and never throws', async () => {
    const { on, started, services, session, first } = await twoAccounts();
    on.clock.advance(31_000);
    await session.saved.refresh(first);
    expect(started.events.some((event) => event.startsWith('check:'))).toBe(true);
    vi.spyOn(services.session, 'refreshStatus').mockRejectedValueOnce(new Error('gone'));
    await expect(session.saved.refresh(first)).resolves.toBeUndefined();
    started.accounts?.dispose();
  });

  it('the user name an account’s Status shows (US-50 AC2): read from the SecretStore, masked; none for an account not saved', async () => {
    const { started, session, first, second } = await twoAccounts();
    expect(await session.saved.maskedUser(first)).toBe('US•••');
    expect(await session.saved.maskedUser(second)).toBe('US•••');
    expect(await session.saved.maskedUser(accountIdOf(9))).toBeNull();
    // Never logged.
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER/);
    started.accounts?.dispose();
  });
});

describe('replace in place (US-08, over CORE-11a)', () => {
  /** New details for the same login (a provider that changed the password, say). */
  const NEW = { ...FIELDS, username: 'USER2', password: 'PASS2' } as const;

  /** Two saved accounts, the second in use, and the events so far forgotten. */
  async function twoAccounts() {
    const { on, started, session } = await saved();
    await signIn(session, FIELDS, signal());
    const first = session.active.get()?.id;
    await signIn(session, SECOND, signal());
    const second = session.active.get()?.id;
    if (first === undefined || second === undefined) throw new Error('not signed in');
    expect(await session.saved.rename(first, 'Trial Monday')).toEqual({ kind: 'done' });
    started.events.length = 0;
    return { on, started, session, first, second };
  }

  /** The card's Replace a check offers. */
  function replaceOf(result: CheckResult) {
    if (result.kind !== 'checked' || result.replace === undefined) {
      throw new Error(`no replace: ${result.kind}`);
    }
    return result.replace;
  }

  it('the replace form’s account: its nickname and the record’s server; an account not saved, none', async () => {
    const { started, session, first } = await twoAccounts();
    expect(await session.target(first)).toEqual({
      id: first,
      nickname: 'Trial Monday',
      server: SERVER,
    });
    expect(await session.target(accountIdOf(99))).toBeNull();
    // Read from the library only: nothing sent.
    expect(started.events).toEqual([]);
    started.accounts?.dispose();
  });

  it('the same server: Replace keeps its ID, nickname, place, library and whether it’s in use; the new secrets in; one check (AC1, AC2, AC5)', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    const checked = await session.check(NEW, signal(), first);
    const replace = replaceOf(checked);
    expect(replace).toMatchObject({ id: first, nickname: 'Trial Monday', from: null });
    // The check saved nothing yet (AC4).
    expect(libraryRows(on.memory)['secrets']).toContainEqual({
      accountId: first,
      secrets: { username: 'USER', password: 'PASS' },
    });
    expect(await replace.replace()).toEqual({ kind: 'saved' });
    // No second login: the check's answer is the one used (CORE-11a).
    expect(started.events).toEqual(['check:draft']);
    expect(session.active.get()?.id).toBe(second);
    const { accounts, secrets } = libraryRows(on.memory);
    expect(accounts).toMatchObject([
      {
        id: first,
        nickname: 'Trial Monday',
        isActive: false,
        libraryKey: 'xtream:http://provider.example:8080',
        config: { baseUrl: SERVER },
      },
      { id: second, isActive: true },
    ]);
    expect(secrets).toContainEqual({
      accountId: first,
      secrets: { username: 'USER2', password: 'PASS2' },
    });
    expect(secrets).toHaveLength(2);
    expect(JSON.stringify({ ...libraryRows(on.memory), secrets: [] })).not.toMatch(CREDENTIALS);
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS|provider\.example/);
    // The new user name is redacted too.
    expect(started.secrets[started.secrets.length - 1]).toEqual(
      expect.arrayContaining(['USER2', 'PASS2']),
    );
    started.accounts?.dispose();
  });

  it('the account in use: playback stops, its session opens again with the new details, still in use', async () => {
    const { started, session, second } = await twoAccounts();
    const replace = replaceOf(
      await session.check({ ...SECOND, password: 'PASS2' }, signal(), second),
    );
    expect(replace.from).toBeNull();
    expect(await replace.replace()).toEqual({ kind: 'saved' });
    expect(started.events).toEqual([
      'check:draft',
      'stop:account-switch',
      `close:${second}`,
      `open:${second}`,
    ]);
    expect(started.data.open.get(second)?.secrets).toEqual({
      username: 'USER',
      password: 'PASS2',
    });
    expect(session.active.get()?.id).toBe(second);
    started.accounts?.dispose();
  });

  it('another server: the card names the old one, hidden; Replace anyway moves the library and empties the cache (AC3)', async () => {
    const { on, started, session, second } = await twoAccounts();
    const replace = replaceOf(
      await session.check({ ...SECOND, server: 'http://third.example:8080' }, signal(), second),
    );
    expect(replace.from).toBe('http://sec•••:8080');
    expect(await replace.replace()).toEqual({ kind: 'saved' });
    expect(started.events).toContain(`clear:${second}:account`);
    expect(libraryRows(on.memory)['accounts']).toContainEqual(
      expect.objectContaining({
        id: second,
        libraryKey: 'xtream:http://third.example:8080',
        config: { baseUrl: 'http://third.example:8080' },
        isActive: true,
      }),
    );
    started.accounts?.dispose();
  });

  it('a refused or unanswered check offers no Replace, and the old details stay (AC4)', async () => {
    const { on, started, session, first } = await twoAccounts();
    for (const code of ['AUTH_REFUSED', 'PROVIDER_UNREACHABLE'] as const) {
      started.data.answer = new AppFailure(appError(code, 'check-account'));
      const result = await session.check(NEW, signal(), first);
      expect(result).toMatchObject({ kind: 'failed', error: { code } });
      expect('replace' in result).toBe(false);
    }
    expect(libraryRows(on.memory)['secrets']).toContainEqual({
      accountId: first,
      secrets: { username: 'USER', password: 'PASS' },
    });
    started.accounts?.dispose();
  });

  it('a replace that fails: logged by its code, the accounts as they were', async () => {
    const { on, started, session, second } = await twoAccounts();
    const replace = replaceOf(
      await session.check({ ...SECOND, password: 'PASS2' }, signal(), second),
    );
    started.data.openFailure = new AppFailure(appError('UNKNOWN', 'start'));
    const result = await replace.replace();
    expect(result).toMatchObject({ kind: 'failed', error: { op: 'replace-account' } });
    expect(started.log.entries().map((entry) => entry.message)).toContain(
      'session: the account was not replaced',
    );
    expect(libraryRows(on.memory)['accounts']).toHaveLength(2);
    started.accounts?.dispose();
  });

  it('the add form: one of that server whose login is lost is offered, and said to be so; a new account goes beside it (AND-03b)', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    await started.stored?.db.delete('secrets', first);
    // Its own user name or another: nobody can tell.
    for (const username of ['USER', 'OTHER']) {
      const maybe = replaceOf(await session.check({ ...FIELDS, username }, signal()));
      expect(maybe).toMatchObject({ id: first, nickname: 'Trial Monday', from: null, lost: true });
    }
    // On another server it is nobody's matter.
    expect(replaceOf(await session.check(SECOND, signal()))).toMatchObject({ id: second });
    expect(replaceOf(await session.check(SECOND, signal())).lost).toBeUndefined();

    const other = await session.check({ ...FIELDS, username: 'OTHER' }, signal());
    if (other.kind !== 'checked') throw new Error(other.kind);
    expect(await other.account.save('Another')).toEqual({ kind: 'saved' });
    expect(libraryRows(on.memory)['accounts']).toHaveLength(3);
    // Now that one is known by its user name, and it alone.
    const again = replaceOf(await session.check({ ...FIELDS, username: 'OTHER' }, signal()));
    expect(again).toMatchObject({ nickname: 'Another' });
    expect(again.lost).toBeUndefined();

    const mine = replaceOf(await session.check(FIELDS, signal()));
    expect(await mine.replace()).toEqual({ kind: 'saved' });
    expect(session.active.get()?.id).toBe(first);
    expect(libraryRows(on.memory)['accounts']).toHaveLength(3);
    started.accounts?.dispose();
  });

  it('the add form: the same server and user name the saved account, so the card offers its Replace; another user doesn’t', async () => {
    const { on, started, session, first, second } = await twoAccounts();
    const again = replaceOf(await session.check(FIELDS, signal()));
    expect(again).toMatchObject({ id: first, nickname: 'Trial Monday', from: null });
    expect(replaceOf(await session.check(SECOND, signal())).id).toBe(second);
    const other = await session.check({ ...FIELDS, username: 'OTHER' }, signal());
    expect(other.kind).toBe('checked');
    expect('replace' in other).toBe(false);
    // Replace from the add form makes it the one in use, as Save account would; no second copy.
    expect(await again.replace()).toEqual({ kind: 'saved' });
    expect(session.active.get()?.id).toBe(first);
    expect(libraryRows(on.memory)['accounts']).toHaveLength(2);
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS|OTHER/);
    started.accounts?.dispose();
  });
});

describe('the redactor', () => {
  it('merges the services’ list with what the login read, and tells only of a change', () => {
    const log = { setSecrets: vi.fn<(values: readonly string[]) => void>() };
    const redactor = createRedactor(log);
    redactor.typed('A', '', 'B');
    redactor.typed('A');
    redactor.accounts(['C', 'A']);
    expect(log.setSecrets.mock.calls).toEqual([[['A', 'B']], [['C', 'A', 'B']]]);
  });
});

describe('the nickname (US-04 AC1’s pre-fill)', () => {
  it('is the host, partly hidden as on every screen (05 P8), and today’s date, never a user name', () => {
    expect(nicknameOf('http://provider.example:8080', NOW)).toBe('pro••• 2026-12-10');
    expect(nicknameOf('provider.example/', NOW)).toBe('pro••• 2026-12-10');
    expect(nicknameOf('http://USER:PASS@Provider.Example', NOW)).toBe('pro••• 2026-12-10');
    expect(nicknameOf('http://192.0.2.10:8080', NOW)).toBe('192••• 2026-12-10');
    expect(nicknameOf('not an address', NOW)).toBe('2026-12-10');
  });
});

describe('the page session (no storage, 03 §6.4; WSK-01’s)', () => {
  function setup(status: Partial<AccountStatus> = {}) {
    const data = {
      checkDraft: vi.fn<DataClient['checkDraft']>(() =>
        Promise.resolve({ state: 'active', checkedAt: 0, ...status }),
      ),
      openSession: vi.fn<DataClient['openSession']>(() =>
        Promise.resolve({} as Awaited<ReturnType<DataClient['openSession']>>),
      ),
      closeSession: vi.fn<DataClient['closeSession']>(() => Promise.resolve()),
    };
    const log = { info: vi.fn(), warn: vi.fn() };
    const setSecrets = vi.fn<(values: readonly string[]) => void>();
    const { clock } = device();
    let n = 0;
    const session = createPageSession({
      data,
      clock,
      log,
      redactor: createRedactor({ setSecrets }),
      randomBytes: () => new Uint8Array(16).fill((n += 1)),
    });
    return { clock, data, log, setSecrets, session };
  }

  it('checks the account and opens nothing; Save account opens its session and makes it the active one', async () => {
    const { data, log, setSecrets, session } = setup();
    expect(session.keeping).toBe('page');
    expect(session.problem.get()).toBeNull();
    const checked = await session.check(FIELDS, signal());
    expect(checked).toMatchObject({
      kind: 'checked',
      status: { state: 'active' },
      account: { host: 'http://pro•••:8080', nickname: 'pro••• 2026-12-10' },
    });
    expect(data.openSession).not.toHaveBeenCalled();
    expect(await toSave(checked).save('Living room')).toEqual({ kind: 'saved' });
    expect(session.header.active.get()?.nickname).toBe('Living room');
    expect(data.checkDraft).toHaveBeenCalledWith(
      'xtream',
      { baseUrl: SERVER },
      { username: 'USER', password: 'PASS' },
      expect.any(AbortSignal),
    );
    const [request] = data.openSession.mock.calls[0] ?? [];
    expect(request).toMatchObject({
      sourceType: 'xtream',
      libraryKey: 'xtream:http://provider.example:8080',
      config: { baseUrl: SERVER },
      secrets: { username: 'USER', password: 'PASS' },
    });
    expect(session.active.get()).toEqual({
      id: request?.accountId,
      libraryKey: request?.libraryKey,
    });
    // The credentials went to the redactor before anything was sent.
    expect(setSecrets).toHaveBeenCalledWith(['USER', 'PASS']);
    expect(JSON.stringify([log.info.mock.calls, log.warn.mock.calls])).not.toMatch(/USER|PASS/);
  });

  it('a second login closes the first session', async () => {
    const { data, session } = setup();
    await signIn(session, FIELDS, signal());
    const first = session.active.get();
    await signIn(session, FIELDS, signal());
    expect(data.closeSession).toHaveBeenCalledWith(first?.id);
    expect(session.active.get()?.id).not.toBe(first?.id);
  });

  it('names refused fields and sends nothing', async () => {
    const { data, session } = setup();
    expect((await session.check({ ...FIELDS, server: '' }, signal())).kind).toBe('invalid');
    expect(data.checkDraft).not.toHaveBeenCalled();
  });

  it('an expired account is refused with its status; the check’s own failure passes through', async () => {
    const expired = setup({ state: 'expired' });
    expect(await expired.session.check(FIELDS, signal())).toEqual({
      kind: 'failed',
      error: { code: 'ACCOUNT_EXPIRED', op: 'check-account' },
      status: { state: 'expired', checkedAt: 0 },
    });
    expect(expired.data.openSession).not.toHaveBeenCalled();
    const { data, session } = setup();
    data.checkDraft.mockRejectedValue(new AppFailure(appError('AUTH_REFUSED', 'check-account')));
    expect(await session.check(FIELDS, signal())).toMatchObject({
      kind: 'failed',
      error: { code: 'AUTH_REFUSED', op: 'check-account' },
    });
    expect(session.active.get()).toBeNull();
  });

  it('Save anyway after a check with no answer opens the session, its status unknown (US-04 AC4)', async () => {
    const { data, session } = setup();
    data.checkDraft.mockRejectedValue(new AppFailure(appError('PROVIDER_DOWN', 'check-account')));
    const result = await session.check(FIELDS, signal());
    expect(result).toMatchObject({ kind: 'failed', error: { code: 'PROVIDER_DOWN' } });
    expect(await toSave(result).save('pro••• 2026-12-10')).toEqual({ kind: 'saved' });
    expect(data.openSession).toHaveBeenCalledOnce();
    expect(session.header.active.get()?.status).toEqual(UNCHECKED);
  });

  it('a check left behind (the screen closed) opens nothing', async () => {
    const { data, session } = setup();
    const aborted = new AbortController();
    aborted.abort();
    await session.check(FIELDS, aborted.signal);
    expect(data.openSession).not.toHaveBeenCalled();
  });

  it('a session that doesn’t open is a failed login', async () => {
    const { data, log, session } = setup();
    data.openSession.mockRejectedValue(new Error('gone'));
    expect(await signIn(session, FIELDS, signal())).toEqual({
      kind: 'failed',
      error: { code: 'UNKNOWN', op: 'save-account' },
    });
    expect(log.warn).toHaveBeenCalled();
    expect(session.active.get()).toBeNull();
  });

  it('replace in place (US-08): the page’s account, under its ID and nickname; another server named', async () => {
    const { data, session } = setup();
    expect(await session.target(accountIdOf(1))).toBeNull();
    await signIn(session, FIELDS, signal());
    const id = session.active.get()?.id;
    if (id === undefined) throw new Error('not signed in');
    expect(await session.saved.rename(id, 'Trial Monday')).toEqual({ kind: 'done' });
    expect(await session.target(id)).toEqual({ id, nickname: 'Trial Monday', server: SERVER });
    expect(await session.target(accountIdOf(9))).toBeNull();
    // The add form: a new account takes the page's one's place anyway, so nothing to repeat.
    expect('replace' in (await session.check(FIELDS, signal()))).toBe(false);

    const checked = await session.check({ ...FIELDS, password: 'PASS2' }, signal(), id);
    const replace = checked.kind === 'checked' ? checked.replace : undefined;
    expect(replace).toMatchObject({ id, nickname: 'Trial Monday', from: null });
    expect(await replace?.replace()).toEqual({ kind: 'saved' });
    expect(data.closeSession).toHaveBeenCalledWith(id);
    expect(data.openSession.mock.lastCall?.[0]).toMatchObject({
      accountId: id,
      secrets: { username: 'USER', password: 'PASS2' },
    });
    expect(session.active.get()?.id).toBe(id);
    expect(session.header.active.get()?.nickname).toBe('Trial Monday');

    const moved = await session.check(SECOND, signal(), id);
    expect(moved.kind === 'checked' ? moved.replace?.from : undefined).toBe('http://pro•••:8080');
    data.openSession.mockRejectedValueOnce(new Error('worker gone'));
    expect(await (moved.kind === 'checked' ? moved.replace?.replace() : undefined)).toMatchObject({
      kind: 'failed',
      error: { op: 'replace-account' },
    });
  });

  it('the Accounts manager (US-06): the page’s one account, in use; Rename for the page’s life; Delete closes it', async () => {
    const { data, session } = setup();
    expect(session.saved.keeping).toBe('page');
    // One account: none in use before it (US-07).
    expect(session.saved.previous.get()).toBeNull();
    expect(session.saved.list.get()).toEqual([]);
    expect(await session.saved.remove(accountIdOf(1))).toEqual({ kind: 'removed', left: 0 });
    expect(data.closeSession).not.toHaveBeenCalled();

    await signIn(session, FIELDS, signal());
    const id = session.active.get()?.id;
    if (id === undefined) throw new Error('not signed in');
    expect(session.saved.list.get()).toEqual([
      {
        id,
        nickname: 'pro••• 2026-12-10',
        maskedHost: 'http://pro•••:8080',
        status: expect.objectContaining({ state: 'active' }) as unknown,
        countdown: { band: 'unknown', minutesLeft: null },
        isActive: true,
        checking: false,
        checkError: null,
      },
    ]);
    // Nothing to switch to and nothing to check here; both answer at once.
    expect(await session.saved.activate(id)).toEqual({ kind: 'done' });
    await expect(session.saved.refresh(id)).resolves.toBeUndefined();
    // Its Status's user name, masked (US-50 AC2); none for another ID.
    expect(await session.saved.maskedUser(id)).toBe('US•••');
    expect(await session.saved.maskedUser(accountIdOf(9))).toBeNull();

    expect(await session.saved.rename(id, '  Living\nroom  ')).toEqual({ kind: 'done' });
    expect(session.saved.list.get()[0]?.nickname).toBe('Living room');
    expect(session.header.active.get()?.nickname).toBe('Living room');
    expect(await session.saved.rename(id, ' ')).toEqual({
      kind: 'failed',
      error: { code: 'UNKNOWN', op: 'rename-account' },
    });
    expect(await session.saved.rename(accountIdOf(9), 'Other')).toMatchObject({ kind: 'failed' });

    data.closeSession.mockRejectedValue(new Error('worker gone'));
    expect(await session.saved.remove(id)).toEqual({ kind: 'removed', left: 0 });
    expect(data.closeSession).toHaveBeenCalledWith(id);
    expect(session.active.get()).toBeNull();
    expect(session.saved.list.get()).toEqual([]);
    expect(await session.saved.maskedUser(id)).toBeNull();
  });

  it('masks the nickname as CORE-11a does, names its host for Diagnostics, and Remove all accounts closes it (US-10)', async () => {
    const { data, session } = setup();
    expect(session.hosts()).toEqual([]);
    await signIn(session, FIELDS, signal());
    const id = session.active.get()?.id;
    if (id === undefined) throw new Error('not signed in');
    expect(session.hosts()).toEqual(['provider.example']);
    expect(await session.saved.rename(id, 'Provider.Example USER (pass)')).toEqual({
      kind: 'done',
    });
    expect(session.saved.list.get()[0]?.nickname).toBe('pro••• ••• (•••)');
    expect(session.header.active.get()?.nickname).toBe('pro••• ••• (•••)');
    expect(await session.saved.removeAll()).toEqual({ kind: 'done' });
    expect(data.closeSession).toHaveBeenCalledWith(id);
    expect(session.active.get()).toBeNull();
    expect(session.saved.list.get()).toEqual([]);
    // Lines the account left may still be in the logs: its host stays masked.
    expect(session.hosts()).toEqual(['provider.example']);
  });

  it('gives the header the account: its nickname, masked host, status and a countdown renewed each minute (UI-07)', async () => {
    const HOUR = 3_600_000;
    const { clock, session } = setup({ expiresAt: NOW + 2 * HOUR, clockOffsetMs: 0 });
    expect(session.header.active.get()).toBeNull();
    await signIn(session, FIELDS, signal());
    expect(session.header.active.get()).toEqual({
      nickname: 'pro••• 2026-12-10',
      maskedHost: 'http://pro•••:8080',
      status: expect.objectContaining({ state: 'active' }) as unknown,
      countdown: { band: 'warning', minutesLeft: 120 },
      checking: false,
    });
    clock.advance(61 * 60_000);
    expect(session.header.active.get()?.countdown).toEqual({ band: 'danger', minutesLeft: 59 });
    await session.saved.remove(session.active.get()?.id ?? accountIdOf(1));
    expect(session.header.active.get()).toBeNull();
    expect(session.active.get()).toBeNull();
    // Nothing counts any more.
    clock.advance(10 * 60_000);
    expect(session.header.active.get()).toBeNull();
  });

  it('a provider that gives no expiry: no countdown to renew', async () => {
    const { session } = setup({ expiresAt: null });
    await signIn(session, FIELDS, signal());
    expect(session.header.active.get()?.countdown).toEqual({ band: 'never', minutesLeft: null });
  });

  it('cleans the server address and finds the credentials a link carries', () => {
    const { session, setSecrets } = setup();
    expect(session.cleanServer(` ${SERVER}/get.php?username=USER&password=PASS `)).toEqual({
      ok: true,
      server: SERVER,
      changes: ['trimmed', 'credentials-removed', 'path-removed'],
      https: false,
      username: 'USER',
      password: 'PASS',
    });
    expect(setSecrets).toHaveBeenCalledWith(['USER', 'PASS']);
    expect(session.cleanServer(SERVER)).toEqual({
      ok: true,
      server: SERVER,
      changes: [],
      https: false,
    });
    // What the form's hint words (05 §4.2: "Added http:// and removed the trailing /").
    expect(session.cleanServer(' provider.example:8080/ ')).toMatchObject({
      ok: true,
      server: SERVER,
      changes: ['trimmed', 'scheme-added', 'trailing-slash-removed'],
    });
    expect(session.cleanServer('https://provider.example')).toMatchObject({
      ok: true,
      https: true,
    });
    expect(session.cleanServer('')).toEqual({ ok: false, error: 'required' });
  });

  it('smart paste: a provider link fills all three fields, and its credentials go to the redactor', async () => {
    const { session, setSecrets } = setup();
    const read = await session.pasteReader();
    expect(read(`${SERVER}/get.php?username=USER&password=PASS&type=m3u`)).toEqual(FIELDS);
    expect(setSecrets).toHaveBeenCalledWith(['USER', 'PASS']);
    expect(read('nothing to see')).toBeNull();
  });
});
