// The account chooser's view (CORE-19e; ADR-0020 §1.5, §9.1, §9.3, §9.6, §9.7, §10.4; OD-15; PRD
// US-69): the device setting `accounts.view` (V), who takes part (T), when the screens show the
// accounts together (G), what each choice does (C, over the real account services: playback stops
// before a switch), the account a library record plays from (L) and the expiry facts across the
// taking-part accounts (E). Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { flush, RecordingLogger } from '../../data/catalogue.test-support.ts';
import { AppFailure, type AccountId, type LibraryKey } from '../../domain/index.ts';
import type { Db, DbKey } from '../../ports/index.ts';
import {
  DAY,
  failingWrites,
  HOUR,
  MINUTE,
  OTHER_SERVER,
  saveAccount,
  setupAccounts,
  STREAMING,
  deferred,
  type Deferred,
  type TestAccounts,
} from '../accounts/accounts.test-support.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary, type TestLibrary } from '../library/library.test-support.ts';
import { createAccountsView } from './accounts-view.ts';
import {
  BANNED,
  DISABLED,
  EXPIRED,
  fakeSession,
  LATER,
  logged,
  nameOf,
  NO_EXPIRY,
  RAN_OUT,
  recordOf,
  statusIn,
  UNKNOWN_STATUS,
  type FakeSession,
  type Saved,
} from './accounts-view.test-support.ts';
import { ACCOUNTS_VIEW_SETTING, DEFAULT_ACCOUNTS_VIEW } from './limits.ts';
import {
  ACCOUNTS_VIEWS,
  type AccountsExpiry,
  type AccountsViewHandle,
  type ExpiryBannerFact,
  type ExpiryChipFact,
} from './types.ts';

interface Setup {
  readonly view: AccountsViewHandle;
  readonly session: FakeSession;
  readonly lib: TestLibrary;
  readonly log: RecordingLogger;
  /** Account `n`'s id. */
  id(n: number): AccountId;
  /** Account `n`'s library. */
  library(n: number): LibraryKey;
}

/** The view over a fake session and a fresh salon-library; `db` replaces the library's. */
async function setup(saved: readonly Saved[], inUse?: number | null, db?: Db): Promise<Setup> {
  const lib = await openTestLibrary();
  const session = fakeSession();
  session.save(saved, inUse);
  const log = new RecordingLogger();
  const view = createAccountsView({
    session,
    account: (id) => session.records.get(id),
    db: db ?? lib.db,
    clock: lib.clock,
    log,
  });
  return {
    view,
    session,
    lib,
    log,
    id: (n) => session.id(n),
    library: (n) => {
      const account = session.records.get(session.id(n));
      if (account === undefined) throw new Error(`account ${String(n)} is not saved`);
      return account.libraryKey;
    },
  };
}

/** The stored `Setting` records, as IndexedDB holds them. */
const settings = (lib: TestLibrary): unknown[] =>
  lib.storage.rows('salon-library', LIBRARY_STORES.settings);

/**
 * `db` whose reads read at once, then hold their answer back until `answer` (or fail with it);
 * writes as they are.
 */
function answersAfter(db: Db, answer: () => Promise<void>): Db {
  return {
    async get<T>(store: string, key: DbKey) {
      const value = await db.get<T>(store, key);
      await answer();
      return value;
    },
    query: (store, query) => db.query(store, query),
    put: (store, value) => db.put(store, value),
    delete: (store, key) => db.delete(store, key),
    clear: (store) => db.clear(store),
    tx: (stores, mode, fn) => db.tx(stores, mode, fn),
    close: () => db.close(),
  };
}

describe('the view: the device Setting accounts.view (ADR-0020 §9.1; US-69 AC4)', () => {
  it("V1: is 'all' or 'one', 'all' until one is stored, under the key accounts.view", async () => {
    expect(ACCOUNTS_VIEWS).toEqual(['all', 'one']);
    expect(DEFAULT_ACCOUNTS_VIEW).toBe('all');
    expect(ACCOUNTS_VIEW_SETTING).toBe('accounts.view');
    const t = await setup([{ n: 1 }, { n: 2 }]);
    expect(t.view.view.get()).toBe('all');
    await t.view.load();
    expect(t.view.view.get()).toBe('all');
  });

  it('V2: setView applies at once, stores one record holding no AccountId, and a reload reads it back', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }]);
    const seen: string[] = [];
    t.view.view.subscribe((v) => seen.push(v));
    const stored = t.view.setView('one');
    // At once: before the write answers.
    expect(t.view.view.get()).toBe('one');
    await stored;
    expect(seen).toEqual(['one']);
    expect(settings(t.lib)).toEqual([
      { key: 'accounts.view', value: 'one', updatedAt: t.lib.clock.now() },
    ]);
    expect(JSON.stringify(settings(t.lib))).not.toContain(t.id(1));

    // A reload: a new view over the same library.
    const again = createAccountsView({
      session: t.session,
      account: (id) => t.session.records.get(id),
      db: t.lib.db,
      clock: t.lib.clock,
      log: new RecordingLogger(),
    });
    expect(again.view.get()).toBe('all');
    await again.load();
    expect(again.view.get()).toBe('one');
  });

  it('V3: load ignores a stored value that is not a view, and a setView made while it reads wins', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }]);
    await t.lib.db.put(LIBRARY_STORES.settings, {
      key: 'accounts.view',
      value: 'acc-1',
      updatedAt: 0,
    });
    await t.view.load();
    expect(t.view.view.get()).toBe('all');

    await t.lib.db.put(LIBRARY_STORES.settings, {
      key: 'accounts.view',
      value: 'one',
      updatedAt: 0,
    });
    // The stored `one` is read first and answers after the choice: it is stale by then.
    const gate = deferred<void>();
    let read = false;
    const u = await setup(
      [{ n: 1 }, { n: 2 }],
      1,
      answersAfter(t.lib.db, () => {
        read = true;
        return gate.promise;
      }),
    );
    const loading = u.view.load();
    await flush();
    expect(read).toBe(true);
    await u.view.setView('all');
    gate.resolve();
    await loading;
    expect(u.view.view.get()).toBe('all');
    // With no choice made meanwhile, the same answer applies.
    const v = await setup(
      [{ n: 1 }, { n: 2 }],
      1,
      answersAfter(t.lib.db, () => Promise.resolve()),
    );
    await t.lib.db.put(LIBRARY_STORES.settings, {
      key: 'accounts.view',
      value: 'one',
      updatedAt: 0,
    });
    await v.view.load();
    expect(v.view.view.get()).toBe('one');
  });

  it('V4: a failed read logs its code and keeps the view; a failed write puts the stored view back and rejects, op save-settings', async () => {
    const lib = await openTestLibrary();
    const broken = answersAfter(lib.db, () =>
      Promise.reject(new AppFailure({ code: 'STORAGE_LOST', op: 'load-library' })),
    );
    const t = await setup([{ n: 1 }, { n: 2 }], 1, broken);
    await expect(t.view.load()).resolves.toBeUndefined();
    expect(t.view.view.get()).toBe('all');
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts view: the view was not read',
      fields: { code: 'STORAGE_LOST' },
    });

    const u = await setup([{ n: 1 }, { n: 2 }], 1, failingWrites(lib.db, LIBRARY_STORES.settings));
    const seen: string[] = [];
    u.view.view.subscribe((v) => seen.push(v));
    const failure = await u.view.setView('one').catch((caught: unknown) => caught);
    expect(failure).toBeInstanceOf(AppFailure);
    expect((failure as AppFailure).error).toEqual({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(u.view.view.get()).toBe('all');
    expect(seen).toEqual(['one', 'all']);
    expect(u.log.lines).toContainEqual({
      level: 'warn',
      message: 'accounts view: the view was not saved',
      fields: { code: 'STORAGE_FULL' },
    });
  });

  it('V5: a write that fails after a newer choice leaves that choice; when that one fails too, the stored view comes back', async () => {
    const lib = await openTestLibrary();
    /** One per write, in order: the test lets it through or fails it. */
    const gates: Deferred<void>[] = [];
    const held: Db = {
      ...answersAfter(lib.db, () => Promise.resolve()),
      async put(store, value) {
        const gate = deferred<void>();
        gates.push(gate);
        await gate.promise;
        return lib.db.put(store, value);
      },
    };
    const full = new AppFailure({ code: 'STORAGE_FULL', op: 'save-library' });
    const codeOf = (caught: unknown) => (caught as AppFailure).error.code;
    const t = await setup([{ n: 1 }, { n: 2 }], 1, held);
    const first = t.view.setView('one').catch(codeOf);
    const others = [t.view.setView('all'), t.view.setView('one')];
    // The first write fails while the newer ones still wait.
    gates[0]?.reject(full);
    expect(await first).toBe('STORAGE_FULL');
    expect(t.view.view.get()).toBe('one');
    gates[1]?.resolve();
    gates[2]?.resolve();
    await Promise.all(others);
    expect(t.view.view.get()).toBe('one');
    expect(settings(t.lib)).toEqual([]);
    expect(settings(lib)).toMatchObject([{ value: 'one' }]);

    // Two choices, neither stored: back to the stored one, not to the first.
    const both = [t.view.setView('all').catch(codeOf), t.view.setView('one').catch(codeOf)];
    gates[3]?.reject(full);
    gates[4]?.reject(full);
    expect(await Promise.all(both)).toEqual(['STORAGE_FULL', 'STORAGE_FULL']);
    expect(t.view.view.get()).toBe('one');
  });
});

describe('taking part (ADR-0020 §1.5; OD-15 item 3)', () => {
  it('T1: every saved account but an expired, banned, disabled or run-out one takes part; `unknown` takes part; the account in use first, then saved order', async () => {
    const t = await setup(
      [
        { n: 1, status: EXPIRED },
        { n: 2, status: UNKNOWN_STATUS },
        { n: 3, status: BANNED },
        { n: 4 },
        { n: 5, status: DISABLED },
        { n: 6, status: RAN_OUT },
        { n: 7, status: NO_EXPIRY },
      ],
      4,
    );
    expect(t.view.takingPart.get().map(nameOf)).toEqual(['4', '2', '7']);
  });

  it('T2: an account in use that is out is not listed; with none in use, the saved order', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }, { n: 3, status: RAN_OUT }], 3);
    expect(t.view.takingPart.get().map(nameOf)).toEqual(['1', '2']);
    t.session.save([{ n: 1 }, { n: 2 }], null);
    expect(t.view.takingPart.get().map(nameOf)).toEqual(['1', '2']);
  });

  it('T3: follows the statuses as checks answer, and notifies only when the list changes', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }, { n: 3 }]);
    const seen: string[][] = [];
    t.view.takingPart.subscribe((ids) => seen.push(ids.map(nameOf)));
    t.session.answer(2, EXPIRED);
    // Another status that keeps the same accounts in: no notification.
    t.session.answer(3, statusIn(10 * DAY));
    t.session.answer(2, LATER);
    expect(seen).toEqual([
      ['1', '3'],
      ['1', '2', '3'],
    ]);
  });
});

describe('together: the screens show every taking-part account (§4.1, §9.7, §10.1; US-69 AC8)', () => {
  it('G1: one saved account: never, whatever the stored view', async () => {
    const t = await setup([{ n: 1 }]);
    expect(t.view.view.get()).toBe('all');
    expect(t.view.together.get()).toBe(false);
  });

  it('G2: two saved accounts of which only one takes part: the account in use’s screens', async () => {
    const t = await setup([{ n: 1 }, { n: 2, status: EXPIRED }]);
    expect(t.view.together.get()).toBe(false);
  });

  it('G2b: the one that takes part isn’t the one in use, which has ended: its screens, as with two left; not under one, nor with nobody left', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }, { n: 3, status: BANNED }], 2);
    const seen: boolean[] = [];
    t.view.together.subscribe((v) => seen.push(v));
    t.session.answer(2, EXPIRED);
    expect(t.view.takingPart.get().map(nameOf)).toEqual(['1']);
    expect(t.view.together.get()).toBe(true);
    // Renewed: nothing changes for the screens either.
    t.session.answer(2, LATER);
    expect(seen).toEqual([]);
    t.session.answer(2, EXPIRED);
    await t.view.setView('one');
    expect(t.view.together.get()).toBe(false);
    await t.view.setView('all');
    t.session.answer(1, EXPIRED);
    expect(t.view.together.get()).toBe(false);
  });

  it('G2c: nobody in use for a moment, during a switch: one alone isn’t together for it', async () => {
    const t = await setup([{ n: 1 }, { n: 2, status: EXPIRED }]);
    t.session.save([{ n: 1 }, { n: 2, status: EXPIRED }], null);
    expect(t.view.takingPart.get().map(nameOf)).toEqual(['1']);
    expect(t.view.together.get()).toBe(false);
  });

  it('G2d: a record of the one that is left plays from it; one of the ended account’s own server plays from nobody', async () => {
    const t = await setup([{ n: 1 }, { n: 2, status: EXPIRED }], 2);
    expect(t.view.playsFrom(t.library(1))).toBe(t.id(1));
    expect(t.view.playsFrom(t.library(2))).toBeNull();
  });

  it("G3: two or more taking part: together under 'all', not under 'one'; it follows the view and the statuses", async () => {
    const t = await setup([{ n: 1 }, { n: 2 }]);
    const seen: boolean[] = [];
    t.view.together.subscribe((v) => seen.push(v));
    expect(t.view.together.get()).toBe(true);
    await t.view.setView('one');
    await t.view.setView('all');
    t.session.answer(2, EXPIRED);
    // Acts again when a second account takes part (§9.7).
    t.session.answer(2, LATER);
    expect(seen).toEqual([false, true, false, true]);
  });
});

/** Two saved accounts, A then B on another server; B was saved last, so it is in use. */
async function twoAccounts(): Promise<{
  t: TestAccounts;
  view: AccountsViewHandle;
  log: RecordingLogger;
  a: AccountId;
  b: AccountId;
}> {
  const t = await setupAccounts();
  const a = await saveAccount(t, 'Trial Monday');
  const b = await saveAccount(t, 'Backup', OTHER_SERVER);
  await flush();
  t.events.length = 0;
  const log = new RecordingLogger();
  const view = createAccountsView({
    session: t.session,
    account: t.account,
    db: t.db,
    clock: t.clock,
    log,
  });
  return { t, view, log, a, b };
}

describe('the choices in the chooser (§9.3; US-69 AC2), over the real account services', () => {
  it('C1: choosing another account: US-07’s switch first (playback stops before its session opens), then the view one', async () => {
    const { t, view, a, b } = await twoAccounts();
    expect(t.session.active.get()?.id).toBe(b);
    const gate = deferred<void>();
    t.data.openGate = gate.promise;
    const choosing = view.chooseAccount(a);
    await flush();
    // The switch runs: playback stopped first, the view still All accounts.
    expect(t.events).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`]);
    expect(view.view.get()).toBe('all');
    t.data.openGate = null;
    gate.resolve();
    await choosing;
    expect(t.session.active.get()?.id).toBe(a);
    expect(view.view.get()).toBe('one');
    expect(view.together.get()).toBe(false);
  });

  it('C2: choosing the account in use: nothing switches and playback goes on; only the view changes', async () => {
    const { t, view, b } = await twoAccounts();
    t.playback.state.set(STREAMING);
    await view.chooseAccount(b);
    expect(t.events).toEqual([]);
    expect(t.playback.state.get()).toBe(STREAMING);
    expect(t.session.active.get()?.id).toBe(b);
    expect(view.view.get()).toBe('one');
  });

  it('C3: choosing All accounts: the view all at once; the account in use stays, nothing stops, no session closes', async () => {
    const { t, view, b } = await twoAccounts();
    await view.setView('one');
    t.playback.state.set(STREAMING);
    const choosing = view.chooseAll();
    expect(view.view.get()).toBe('all');
    await choosing;
    expect(t.events).toEqual([]);
    expect(t.playback.state.get()).toBe(STREAMING);
    expect(t.session.active.get()?.id).toBe(b);
    expect(t.pool.open.get()).toEqual([b]);
  });

  it('C4: the Accounts manager’s Use this account switches and keeps the view, all or one', async () => {
    const { t, view, a, b } = await twoAccounts();
    await view.use(a);
    expect(t.events).toEqual(['stop:account-switch', `close:${b}`, `open:${a}`]);
    expect(t.session.active.get()?.id).toBe(a);
    expect(view.view.get()).toBe('all');
    // Under All accounts the account in use comes first.
    expect(view.takingPart.get()).toEqual([a, b]);

    await view.setView('one');
    await view.use(b);
    expect(t.session.active.get()?.id).toBe(b);
    expect(view.view.get()).toBe('one');
  });

  it('C5: a switch that fails (its secrets gone) rejects, op switch-account, and keeps the view', async () => {
    const { t, view, a, b } = await twoAccounts();
    await t.secretStore.delete(a);
    const failure = await view.chooseAccount(a).catch((caught: unknown) => caught);
    expect((failure as AppFailure).error).toMatchObject({
      code: 'STORAGE_LOST',
      op: 'switch-account',
    });
    expect(view.view.get()).toBe('all');
    expect(t.session.active.get()?.id).toBe(b);
    expect(t.events).toEqual([]);
  });

  it('C6: All accounts chosen while a switch still runs wins: the switch ends, the view stays all', async () => {
    const { t, view, a } = await twoAccounts();
    await view.setView('one');
    const gate = deferred<void>();
    t.data.openGate = gate.promise;
    const account = view.chooseAccount(a);
    await flush();
    await view.chooseAll();
    expect(view.view.get()).toBe('all');
    const seen: string[] = [];
    view.view.subscribe((v) => seen.push(v));
    t.data.openGate = null;
    gate.resolve();
    await account;
    expect(t.session.active.get()?.id).toBe(a);
    expect(view.view.get()).toBe('all');
    expect(seen).toEqual([]);
    expect(await t.db.get('settings', 'accounts.view')).toMatchObject({ value: 'all' });
  });

  it('C7: the account in use chosen again while a switch away from it still runs wins: it ends alone on screen, in use', async () => {
    const { t, view, a, b } = await twoAccounts();
    const gate = deferred<void>();
    t.data.openGate = gate.promise;
    const first = view.chooseAccount(a);
    await flush();
    // The switch to A runs: SessionService still publishes B as the account in use.
    expect(t.session.accounts.get().find((v) => v.isActive)?.id).toBe(b);
    const last = view.chooseAccount(b);
    await flush();
    // Queued behind the switch: no view yet.
    expect(view.view.get()).toBe('all');
    t.data.openGate = null;
    gate.resolve();
    await Promise.all([first, last]);
    expect(t.session.active.get()?.id).toBe(b);
    expect(view.view.get()).toBe('one');
    expect(t.data.open.has(a)).toBe(false);
  });

  it('C8: a first choice whose switch ends before the last one’s changes no view on its own', async () => {
    const { t, view, a, b } = await twoAccounts();
    const c = await saveAccount(t, 'Third', 'http://third.provider.example:8080');
    await t.session.activate(b);
    const inUseAtView: (AccountId | undefined)[] = [];
    view.view.subscribe(() => inUseAtView.push(t.session.active.get()?.id));
    await Promise.all([view.chooseAccount(a), view.chooseAccount(c)]);
    // The view changed once, with the last choice in use: A alone never showed.
    expect(inUseAtView).toEqual([c]);
    expect(view.view.get()).toBe('one');
  });
});

describe('the account a library record plays from (§10.4; 05 §4.5)', () => {
  it('L1: together: the account in use when its library is the record’s; else the first taking-part account in saved order on it', async () => {
    const t = await setup([{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4, host: 3 }], 2);
    expect(t.view.together.get()).toBe(true);
    expect(t.view.playsFrom(t.library(2))).toBe(t.id(2));
    expect(t.view.playsFrom(t.library(1))).toBe(t.id(1));
    // Accounts 3 and 4 share a server, so a library: the first in saved order.
    expect(t.view.playsFrom(t.library(4))).toBe(t.id(3));
  });

  it('L2: two subscriptions on one server: the account in use when it is one of them, when it takes part, else the first that takes part', async () => {
    const t = await setup([{ n: 1, host: 9 }, { n: 2, host: 9 }, { n: 3, host: 9 }, { n: 4 }], 2);
    expect(t.view.playsFrom(t.library(1))).toBe(t.id(2));
    t.session.save(
      [{ n: 1, host: 9, status: EXPIRED }, { n: 2, host: 9 }, { n: 3, host: 9 }, { n: 4 }],
      4,
    );
    expect(t.view.playsFrom(t.library(1))).toBe(t.id(2));
    // The account in use is one of them but out: the first that takes part, not the one in use.
    t.session.save(
      [{ n: 1, host: 9 }, { n: 2, host: 9, status: EXPIRED }, { n: 3, host: 9 }, { n: 4 }],
      2,
    );
    expect(t.view.together.get()).toBe(true);
    expect(t.view.playsFrom(t.library(2))).toBe(t.id(1));
  });

  it('L3: a library whose every account is out gives none (no card); so does a library no account is on', async () => {
    const t = await setup(
      [{ n: 1 }, { n: 2 }, { n: 3, host: 5, status: EXPIRED }, { n: 4, host: 5, status: DISABLED }],
      1,
    );
    expect(t.view.playsFrom(t.library(3))).toBeNull();
    expect(t.view.playsFrom(recordOf(9).libraryKey)).toBeNull();
    // The account in use out, alone on its server: its records give no card under All accounts.
    t.session.save([{ n: 1, status: RAN_OUT }, { n: 2 }, { n: 3 }], 1);
    expect(t.view.together.get()).toBe(true);
    expect(t.view.playsFrom(t.library(1))).toBeNull();
  });

  it('L4: not together (the view one, or one saved account): the account in use for its own library, whatever its status, as before ADR-0020; none for another', async () => {
    const t = await setup([{ n: 1, status: EXPIRED }, { n: 2 }], 1);
    await t.view.setView('one');
    expect(t.view.playsFrom(t.library(1))).toBe(t.id(1));
    expect(t.view.playsFrom(t.library(2))).toBeNull();

    const one = await setup([{ n: 1, status: RAN_OUT }]);
    expect(one.view.playsFrom(one.library(1))).toBe(one.id(1));
    expect(one.view.playsFrom(recordOf(2).libraryKey)).toBeNull();

    const none = await setup([{ n: 1 }, { n: 2 }], null);
    await none.view.setView('one');
    expect(none.view.playsFrom(none.library(1))).toBeNull();
  });
});

const chipOf = (id: AccountId, band: ExpiryChipFact['countdown']['band'], minutesLeft: number) => ({
  accountId: id,
  countdown: { band, minutesLeft },
});

describe('the expiry facts across the taking-part accounts (§9.6; US-69 AC6; 05 §4.4, §4.5)', () => {
  it('E1: the chip: the taking-part account with the fewest minutes left within 7 days; none when none expires within 7 days', async () => {
    const t = await setup(
      [
        { n: 1, status: statusIn(3 * DAY) },
        { n: 2, status: statusIn(2 * DAY) },
        { n: 3, status: statusIn(5 * DAY) },
      ],
      1,
    );
    expect(t.view.expiry.get()).toEqual({
      chip: chipOf(t.id(2), 'week', (2 * DAY) / MINUTE),
      banners: [],
    });
    const u = await setup(
      [
        { n: 1, status: LATER },
        { n: 2, status: NO_EXPIRY },
        { n: 3, status: UNKNOWN_STATUS },
      ],
      1,
    );
    expect(u.view.expiry.get()).toEqual({ chip: null, banners: [] });
  });

  it('E2: an account that is out never gives the chip, even sooner; a tie keeps the account in use first, then saved order', async () => {
    const t = await setup(
      [
        { n: 1, status: statusIn(3 * DAY) },
        { n: 2, status: { ...statusIn(HOUR), state: 'banned' } },
        { n: 3, status: { ...statusIn(2 * HOUR), state: 'expired' } },
      ],
      1,
    );
    expect(t.view.expiry.get().chip).toEqual(chipOf(t.id(1), 'week', (3 * DAY) / MINUTE));
    const u = await setup(
      [
        { n: 1, status: statusIn(DAY) },
        { n: 2, status: statusIn(DAY) },
        { n: 3, status: statusIn(DAY) },
      ],
      3,
    );
    expect(u.view.expiry.get().chip?.accountId).toBe(u.id(3));
    u.session.save(
      [
        { n: 1, status: statusIn(DAY) },
        { n: 2, status: statusIn(DAY) },
      ],
      null,
    );
    expect(u.view.expiry.get().chip?.accountId).toBe(u.id(1));
  });

  it('E3: the banners, most urgent first: the account in use’s when it has expired, then the soonest taking-part account under 6 h; at most two', async () => {
    const t = await setup(
      [
        { n: 1, status: EXPIRED },
        { n: 2, status: statusIn(5 * HOUR) },
        { n: 3, status: statusIn(30 * MINUTE) },
        { n: 4, status: statusIn(4 * HOUR) },
      ],
      1,
    );
    const banners: ExpiryBannerFact[] = [
      { kind: 'expired', accountId: t.id(1) },
      { kind: 'expiring', accountId: t.id(3), countdown: { band: 'danger', minutesLeft: 30 } },
    ];
    expect(t.view.expiry.get()).toEqual({
      chip: chipOf(t.id(3), 'danger', 30),
      banners,
    });
    // Run out before any check said so: expired too (US-09 AC5).
    t.session.save(
      [
        { n: 1, status: RAN_OUT },
        { n: 2, status: statusIn(5 * HOUR) },
      ],
      1,
    );
    expect(t.view.expiry.get().banners).toEqual([
      { kind: 'expired', accountId: t.id(1) },
      { kind: 'expiring', accountId: t.id(2), countdown: { band: 'warning', minutesLeft: 300 } },
    ]);
  });

  it('E4: an expired account that is not in use gives no banner (it leaves All accounts); the account in use under 6 h is the expiring one; nothing to say, none', async () => {
    const t = await setup([{ n: 1 }, { n: 2, status: EXPIRED }, { n: 3, status: RAN_OUT }], 1);
    expect(t.view.expiry.get()).toEqual({ chip: null, banners: [] });
    t.session.save(
      [
        { n: 1, status: statusIn(2 * HOUR) },
        { n: 2, status: statusIn(3 * HOUR) },
      ],
      1,
    );
    expect(t.view.expiry.get().banners).toEqual([
      { kind: 'expiring', accountId: t.id(1), countdown: { band: 'warning', minutesLeft: 120 } },
    ]);
  });

  it('E5: follows the countdowns as SessionService republishes them, and notifies only when a fact on screen changes', async () => {
    const t = await setup([{ n: 1, status: statusIn(7 * HOUR) }, { n: 2 }], 1);
    const seen: AccountsExpiry[] = [];
    t.view.expiry.subscribe((facts) => seen.push(facts));
    // The same countdowns published again (another account's check): nothing new.
    t.session.answer(2, LATER);
    expect(seen).toEqual([]);
    t.session.answer(1, statusIn(5 * HOUR));
    expect(seen).toEqual([
      {
        chip: chipOf(t.id(1), 'warning', 300),
        banners: [
          {
            kind: 'expiring',
            accountId: t.id(1),
            countdown: { band: 'warning', minutesLeft: 300 },
          },
        ],
      },
    ]);
  });
});

/** The fields no shape of the view may have (ADR-0020 §1.3; AGENTS.md rules 2 and 12). */
type Forbidden = 'url' | 'username' | 'password' | 'secrets' | 'nickname' | 'host' | 'baseUrl';
type HoldsNone<T> = [Extract<keyof T, Forbidden>] extends [never] ? true : false;

describe('privacy (ADR-0020 §1.3)', () => {
  it('P1: the facts hold no secret, URL, host or nickname, and logs carry the view and codes only', async () => {
    expectTypeOf<HoldsNone<AccountsExpiry>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<ExpiryChipFact>>().toEqualTypeOf<true>();
    expectTypeOf<
      HoldsNone<Extract<ExpiryBannerFact, { kind: 'expiring' }>>
    >().toEqualTypeOf<true>();
    const { view, log, a, b } = await twoAccounts();
    await view.chooseAccount(a);
    await view.chooseAll();
    const lines = logged(log);
    expect(lines).toContain('accounts view: changed');
    for (const forbidden of [a, b, 'Trial Monday', 'Backup', 'provider.example', 'USER', 'PASS']) {
      expect(lines).not.toContain(forbidden);
    }
  });
});
