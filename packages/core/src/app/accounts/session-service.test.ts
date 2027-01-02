// The SessionService (CORE-11a; 03 §4.1, §4.9; US-07, US-09; OD-08): start-up, switching, the
// paced status refresh and its timer, the countdown, and CORE-10's CatalogueService following
// `active`. The real salon-library and SecretStore, a fake DataClient and playback, the test
// clock. Placeholders only (AGENTS.md rule 2).
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import {
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type AccountStatus,
} from '../../domain/index.ts';
import { createCatalogueService } from '../catalogue-service.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import {
  ACTIVE,
  CAPABILITIES,
  DAY,
  HOUR,
  MINUTE,
  NOW,
  OTHER_SERVER,
  STREAMING,
  deferred,
  failingWrites,
  lastOf,
  saveAccount,
  setupAccounts,
  type TestAccounts,
} from './accounts.test-support.ts';
import {
  STATUS_MIN_INTERVAL_MS,
  STATUS_REFRESH_MS,
  createAccountServices,
  type AccountView,
} from './index.ts';

/** The stored account records, as IndexedDB holds them. */
function stored(t: TestAccounts): Record<string, unknown>[] {
  return t.storage.rows('salon-library', LIBRARY_STORES.accounts) as Record<string, unknown>[];
}

function viewOf(t: TestAccounts, id: AccountId): AccountView {
  const view = t.session.accounts.get().find((v) => v.id === id);
  if (view === undefined) throw new Error('no such account');
  return view;
}

/** Two saved accounts, A then B; B was saved last, so it is active. Events cleared. */
async function twoAccounts(t: TestAccounts): Promise<{ a: AccountId; b: AccountId }> {
  const a = await saveAccount(t, 'Trial Monday');
  const b = await saveAccount(t, 'Backup', OTHER_SERVER);
  await flush();
  t.events.length = 0;
  return { a, b };
}

describe('SessionService.start (03 §4.1)', () => {
  it('has nothing to open without an account', async () => {
    const t = await setupAccounts();
    await expect(t.session.start()).resolves.toBeNull();
    expect(t.session.accounts.get()).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('opens the account marked active with its stored secrets, then checks it behind', async () => {
    const first = await setupAccounts();
    const { a, b } = await twoAccounts(first);
    first.session.dispose();
    first.clock.advance(STATUS_MIN_INTERVAL_MS);

    // A reload: new services over the same library.
    const t = await setupAccounts(first);
    const active = await t.session.start();
    await flush();
    expect(t.events).toEqual([`open:${b}`, `check:${b}`]);
    expect(t.data.open.get(b)?.secrets).toEqual({ username: 'USER', password: 'PASS' });
    expect(active).toMatchObject({ id: b, nickname: 'Backup', isActive: true });
    expect(active?.capabilities).toBe(CAPABILITIES);
    expect(active?.libraryKey).toBe(
      libraryKeyOf(
        sourceKeyOf('xtream', { scheme: 'http', host: 'other.provider.example', port: 8080 }),
      ),
    );
    expect(t.session.accounts.get().map((v) => [v.id, v.isActive])).toEqual([
      [a, false],
      [b, true],
    ]);
    // The logger masks the saved credentials from the start (CORE-03).
    expect(lastOf(t.redacted)).toEqual(['USER', 'PASS']);
    // Once only.
    await expect(t.session.start()).resolves.toBe(t.session.active.get());
    expect(t.events.filter((e) => e.startsWith('open:'))).toHaveLength(1);
  });

  it('opens the first account in order when none is marked', async () => {
    const first = await setupAccounts();
    const { a } = await twoAccounts(first);
    first.session.dispose();
    for (const row of stored(first))
      await first.db.put(LIBRARY_STORES.accounts, { ...row, isActive: false });
    const t = await setupAccounts(first);
    await expect(t.session.start()).resolves.toMatchObject({ id: a });
    await flush();
    expect(stored(t).map((row) => row.isActive)).toEqual([true, false]);
  });

  it('skips a damaged record and says how many', async () => {
    const first = await setupAccounts();
    await twoAccounts(first);
    first.session.dispose();
    await first.db.put(LIBRARY_STORES.accounts, { id: 'f'.repeat(32), order: 9 });
    const t = await setupAccounts(first);
    await t.session.start();
    expect(t.session.accounts.get()).toHaveLength(2);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts: records skipped',
      fields: { count: 1 },
    });
  });

  it('rejects with op start when the accounts can’t be read', async () => {
    const t = await setupAccounts();
    t.storage.failReads = true;
    await expect(t.session.start()).rejects.toMatchObject({ error: { op: 'start' } });
  });

  it('opens the next account that has its secrets when the active one’s are gone, which says so (AND-03b)', async () => {
    const first = await setupAccounts();
    const { a, b } = await twoAccounts(first);
    first.session.dispose();
    const login = await first.secretStore.get(b);
    await first.secretStore.delete(b);
    const t = await setupAccounts(first);
    await expect(t.session.start()).resolves.toMatchObject({ id: a, isActive: true });
    await flush();
    // Nothing was sent for the other one.
    expect(t.events).toEqual([`open:${a}`, `check:${a}`]);
    expect(viewOf(t, a).checkError).toBeNull();
    expect(viewOf(t, b)).toMatchObject({
      isActive: false,
      checkError: { code: 'STORAGE_LOST', op: 'check-account' },
    });
    t.session.dispose();

    // It is still the one wanted, for when its login is back or typed again.
    await first.secretStore.set(b, login ?? {});
    const later = await setupAccounts(first);
    await expect(later.session.start()).resolves.toMatchObject({ id: b });
    later.session.dispose();
  });

  it('rejects STORAGE_LOST when no account has its secrets, and still lists them', async () => {
    const first = await setupAccounts();
    await twoAccounts(first);
    first.session.dispose();
    await first.secretStore.clear();
    const t = await setupAccounts(first);
    await expect(t.session.start()).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'start' },
    });
    expect(t.session.accounts.get()).toHaveLength(2);
    expect(t.session.active.get()).toBeNull();
  });

  it('rejects with op start when the session can’t open', async () => {
    const first = await setupAccounts();
    await twoAccounts(first);
    first.session.dispose();
    const t = await setupAccounts(first);
    t.data.openFailure = fail('UNKNOWN', 'start', { details: 'IndexedDB AbortError' });
    await expect(t.session.start()).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'start', details: 'IndexedDB AbortError' },
    });
    expect(t.session.active.get()).toBeNull();
  });
});

describe('SessionService.activate (US-07; 03 §4.9)', () => {
  it('stops playback, closes the old session, opens the new one, then checks it', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.playback.state.set(STREAMING);
    await t.session.activate(a);
    await flush();
    expect(t.events).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`, `check:${a}`]);
    expect(t.session.active.get()?.id).toBe(a);
    expect(stored(t).map((row) => [row.id, row.isActive])).toEqual([
      [a, true],
      [b, false],
    ]);
  });

  it('still switches to an expired or unreachable account (US-07 AC3)', async () => {
    const t = await setupAccounts();
    const { a } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.answer = () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'check-account'));
    await t.session.activate(a);
    await flush();
    expect(t.session.active.get()).toMatchObject({
      id: a,
      checkError: { code: 'PROVIDER_UNREACHABLE', op: 'check-account' },
      checking: false,
    });
  });

  it('does nothing for the account already active', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    await t.session.activate(b);
    expect(t.events).toEqual([]);
  });

  it('refuses an unknown account, and one whose secrets are gone, before stopping anything', async () => {
    const t = await setupAccounts();
    const { a } = await twoAccounts(t);
    await expect(t.session.activate('0'.repeat(32) as AccountId)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'switch-account' },
    });
    await t.secretStore.delete(a);
    await expect(t.session.activate(a)).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'switch-account' },
    });
    expect(t.events).toEqual([]);
  });

  it('leaves no account active when the new session can’t open', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    t.data.openFailure = fail('UNKNOWN', 'start');
    await expect(t.session.activate(a)).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'switch-account' },
    });
    expect(t.session.active.get()).toBeNull();
    expect(t.data.open.size).toBe(0);
    expect(t.events.slice(0, 3)).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`]);
  });

  it('keeps the switch when the active flags can’t be stored', async () => {
    const t = await setupAccounts();
    const { a } = await twoAccounts(t);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await other.session.activate(a);
    expect(other.session.active.get()?.id).toBe(a);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts: active account not stored',
      fields: { code: 'STORAGE_FULL' },
    });
    other.session.dispose();
  });

  it('checks the old account through its secrets while the switch has its session closed', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const gate = deferred<void>();
    t.data.openGate = gate.promise;
    const switching = t.session.activate(a);
    await flush();
    expect(t.events).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`]);
    await t.session.refreshStatus(b, 'user');
    expect(lastOf(t.events)).toBe('check:draft');
    expect(viewOf(t, b).checkError).toBeNull();
    t.data.openGate = null;
    gate.resolve();
    await switching;
    expect(t.session.active.get()?.id).toBe(a);
  });

  it('runs one change at a time, in call order', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    await Promise.all([t.session.activate(a), t.session.activate(b), t.session.activate(a)]);
    expect(t.events.filter((e) => e.startsWith('open:'))).toEqual([
      `open:${a}`,
      `open:${b}`,
      `open:${a}`,
    ]);
    expect(t.session.active.get()?.id).toBe(a);
  });
});

describe('CatalogueService over SessionService.active (CORE-10)', () => {
  it('goes to the account active when each call is made', async () => {
    const t = await setupAccounts();
    const catalogue = createCatalogueService({
      data: t.data,
      active: t.session.active,
      log: t.log,
    });
    await expect(catalogue.categories('live')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'load-categories' },
    });
    const { a, b } = await twoAccounts(t);
    expect((await catalogue.categories('live')).data[0]?.name).toBe(b);
    await t.session.activate(a);
    expect((await catalogue.categories('live')).data[0]?.name).toBe(a);
  });
});

describe('SessionService.refreshStatus (US-06 AC4, US-09 AC5; OD-08)', () => {
  it('checks the active account through its session, another through its stored secrets', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    await t.session.refreshStatus(b, 'user');
    await t.session.refreshStatus(a, 'user');
    expect(t.events).toEqual([`check:${b}`, 'check:draft']);
    expect(lastOf(t.data.checks)).toMatchObject({
      config: { baseUrl: 'http://provider.example:8080' },
      secrets: { username: 'USER', password: 'PASS' },
    });
  });

  it('paces checks to one per 30 s per account', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    // The check card's answer counts: saving made no second check.
    expect(t.data.checks).toHaveLength(2);
    await t.session.refreshStatus(b, 'user');
    expect(t.events).toEqual([]);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    await t.session.refreshStatus(b, 'user');
    await t.session.refreshStatus(b, 'start');
    expect(t.events).toEqual([`check:${b}`]);
  });

  it('stores each answer with the account and shows it', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const expired: AccountStatus = { ...ACTIVE, state: 'expired', expiresAt: NOW - DAY };
    t.data.answer = () => Promise.resolve(expired);
    await expect(t.session.refreshStatus(b, 'user')).resolves.toEqual(expired);
    await flush();
    expect(stored(t).find((row) => row.id === b)?.status).toEqual(expired);
    expect(viewOf(t, b)).toMatchObject({ status: expired, countdown: { band: 'expired' } });
  });

  it('shows "Checking…" while a check runs, then its failure (UX §4.4, US-07 AC3)', async () => {
    const t = await setupAccounts();
    const { a } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const held = t.data.hold();
    const check = t.session.refreshStatus(a, 'user');
    await flush();
    const before = viewOf(t, a);
    expect(before.checking).toBe(true);
    held.reject(fail('AUTH_REFUSED', 'check-account', { httpStatus: 401 }));
    await expect(check).rejects.toMatchObject({ error: { code: 'AUTH_REFUSED' } });
    await flush();
    expect(viewOf(t, a)).toMatchObject({
      checking: false,
      checkError: { code: 'AUTH_REFUSED', op: 'check-account' },
      status: before.status,
    });
  });

  it('rejects UNKNOWN for an account it doesn’t know', async () => {
    const t = await setupAccounts();
    await expect(
      t.session.refreshStatus('0'.repeat(32) as AccountId, 'user'),
    ).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'check-account' } });
  });

  it('rejects STORAGE_LOST for an account that isn’t active and has no secrets', async () => {
    const t = await setupAccounts();
    const { a } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    await t.secretStore.delete(a);
    await expect(t.session.refreshStatus(a, 'user')).rejects.toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'check-account' },
    });
  });

  it('rejects UNKNOWN for an answer that isn’t a status', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.answer = () => Promise.resolve({ state: 'gone' } as unknown as AccountStatus);
    await expect(t.session.refreshStatus(b, 'user')).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'check-account' },
    });
  });

  it('logs and keeps the status in memory when it can’t be stored', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.session.dispose();
    const other = createAccountServices({ ...t.deps, db: failingWrites(t.db, 'accounts') });
    await other.session.start();
    await flush();
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    const expired: AccountStatus = { ...ACTIVE, state: 'expired' };
    t.data.answer = () => Promise.resolve(expired);
    await other.session.refreshStatus(b, 'user');
    await flush();
    expect(other.session.active.get()?.status).toEqual(expired);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts: status not stored',
      fields: { code: 'STORAGE_FULL' },
    });
    other.session.dispose();
  });

  it('checks the active account every 30 min, counted from the last check sent', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_REFRESH_MS - 1);
    expect(t.events).toEqual([]);
    t.clock.advance(1);
    await flush();
    expect(t.events).toEqual([`check:${b}`]);
    // A check asked for meanwhile moves the next one.
    t.clock.advance(10 * MINUTE);
    await t.session.refreshStatus(b, 'user');
    await flush();
    t.clock.advance(STATUS_REFRESH_MS - 1);
    await flush();
    expect(t.events).toHaveLength(2);
    t.clock.advance(1);
    await flush();
    expect(t.events).toHaveLength(3);
  });

  it('sends no timer check while a stream plays, and runs it once playback stops (OD-08)', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.playback.state.set(STREAMING);
    t.clock.advance(STATUS_REFRESH_MS);
    await flush();
    expect(t.events).toEqual([]);
    // Asked for by hand while playing: the stored status, nothing sent.
    await expect(t.session.refreshStatus(b, 'timer')).resolves.toBe(viewOf(t, b).status);
    expect(t.events).toEqual([]);
    // The classifier's and the user's checks still go.
    await t.session.refreshStatus(b, 'play-refused');
    expect(t.events).toEqual([`check:${b}`]);
    t.events.length = 0;
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.playback.state.set({ s: 'idle' });
    await flush();
    expect(t.events).toEqual([`check:${b}`]);
    // Nothing is due any more.
    t.playback.state.set(STREAMING);
    t.playback.state.set({ s: 'idle' });
    await flush();
    expect(t.events).toHaveLength(1);
  });

  it('stops the timer after a refused login; a check that answers starts it again', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.answer = () => Promise.reject(fail('AUTH_REFUSED', 'check-account'));
    await t.session.refreshStatus(b, 'user').catch(() => undefined);
    await flush();
    t.clock.advance(2 * STATUS_REFRESH_MS);
    await flush();
    expect(t.events).toEqual([`check:${b}`]);
    t.data.answer = () => Promise.resolve(ACTIVE);
    await t.session.refreshStatus(b, 'user');
    await flush();
    t.clock.advance(STATUS_REFRESH_MS);
    await flush();
    expect(t.events).toEqual([`check:${b}`, `check:${b}`, `check:${b}`]);
  });

  it('stops every timer and check at dispose', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    t.data.hold();
    const running = t.session.refreshStatus(b, 'user');
    t.session.dispose();
    expect(lastOf(t.data.checks)?.signal?.aborted).toBe(true);
    await expect(running).rejects.toMatchObject({ error: { code: 'UNKNOWN' } });
    await expect(t.session.refreshStatus(b, 'user')).rejects.toMatchObject({
      error: { code: 'UNKNOWN' },
    });
    t.events.length = 0;
    const views = t.session.accounts.get();
    t.clock.advance(2 * STATUS_REFRESH_MS);
    await flush();
    expect(t.events).toEqual([]);
    // No countdown tick either: the views stay as they were.
    expect(t.session.accounts.get()).toBe(views);
  });
});

describe('the countdown (US-09 AC1, AC3)', () => {
  it('counts by the provider’s clock and moves as minutes pass', async () => {
    const t = await setupAccounts();
    const { b } = await twoAccounts(t);
    t.clock.advance(STATUS_MIN_INTERVAL_MS);
    // The device is 10 minutes behind the provider; 6 h 10 min 30 s left by the device's clock.
    const at = t.clock.now();
    t.data.answer = () =>
      Promise.resolve({
        ...ACTIVE,
        expiresAt: at + 6 * HOUR + 10 * MINUTE + 30_000,
        checkedAt: at,
        clockOffsetMs: 10 * MINUTE,
      });
    await t.session.refreshStatus(b, 'user');
    await flush();
    const seen: unknown[] = [];
    t.session.active.subscribe((active) => seen.push(active?.countdown));
    expect(t.session.active.get()?.countdown).toEqual({ band: 'week', minutesLeft: 360 });
    // 6 h exactly is still "6 h 0 min"; 1 ms later it is under 6 h.
    t.clock.advance(30_000);
    expect(seen).toEqual([]);
    t.clock.advance(1);
    expect(seen).toEqual([{ band: 'warning', minutesLeft: 359 }]);
    t.clock.advance(MINUTE);
    expect(lastOf(seen)).toEqual({ band: 'warning', minutesLeft: 358 });
  });

  it('uses the stored offset for a status read back, until a check answers', async () => {
    const first = await setupAccounts();
    const { b } = await twoAccounts(first);
    first.session.dispose();
    const row = stored(first).find((r) => r.id === b) ?? {};
    await first.db.put(LIBRARY_STORES.accounts, {
      ...row,
      status: { ...ACTIVE, expiresAt: NOW + 2 * HOUR, clockOffsetMs: HOUR },
    });
    const t = await setupAccounts(first);
    t.data.hold();
    await t.session.start();
    expect(t.session.active.get()?.countdown).toEqual({ band: 'warning', minutesLeft: 60 });
  });

  it('keeps every other view, and the active one, when one account changes', async () => {
    const t = await setupAccounts();
    const { a, b } = await twoAccounts(t);
    const active = t.session.active.get();
    const other = viewOf(t, b);
    let calls = 0;
    t.session.active.subscribe(() => {
      calls += 1;
    });
    await t.accounts.rename(a, 'Old trial');
    expect(viewOf(t, a).nickname).toBe('Old trial');
    expect(viewOf(t, b)).toBe(other);
    expect(t.session.active.get()).toBe(active);
    expect(calls).toBe(0);
  });
});
