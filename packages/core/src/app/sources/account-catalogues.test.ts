// AccountCatalogues (CORE-19e; ADR-0020 §1.1, §12.1): any saved account's catalogue reader. The
// calls (A): the account in use's through CatalogueService, another's under a `lookup` hold of
// CORE-19a's real pool; the revalidations (R): that account's own, held while it isn't in use,
// across a real switch too. Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { flush, RecordingLogger } from '../../data/catalogue.test-support.ts';
import type { Revalidated } from '../../data/index.ts';
import { AppFailure, fail, type AccountId, type OperationId } from '../../domain/index.ts';
import { writable, type WritableStore } from '../../ports/index.ts';
import {
  OTHER_SERVER,
  saveAccount,
  setupAccounts,
  type TestAccounts,
} from '../accounts/accounts.test-support.ts';
import type { AccountView } from '../accounts/types.ts';
import type { CatalogueService } from '../catalogue.ts';
import { createCatalogueService, type ActiveAccount } from '../catalogue-service.ts';
import { createAccountCatalogues } from './account-catalogues.ts';
import {
  CHANGED,
  FakeCatalogues,
  fakeService,
  LATER,
  logged,
  recordOf,
  viewOf,
} from './accounts-view.test-support.ts';
import { deferred, IDLE, nameOf, setupPool, type TestPool } from './sources.test-support.ts';
import type { AccountCatalogues, AccountCataloguesDeps, SessionHold } from './types.ts';

interface Setup {
  readonly catalogues: AccountCatalogues;
  readonly pool: TestPool;
  readonly data: FakeCatalogues;
  /** Sessions, calls, holds and releases, in order: `open:2`, `call:2:categories`, `hold:2`, `release:2`. */
  readonly events: string[];
  readonly activeId: WritableStore<AccountId | null>;
  readonly active: WritableStore<ActiveAccount | null>;
  readonly accounts: WritableStore<readonly AccountView[]>;
  readonly log: RecordingLogger;
  id(n: number): AccountId;
  /** Makes account `n` the account in use, as SessionService does at a switch. */
  use(n: number): Promise<void>;
}

/**
 * Accounts 1 to 3 saved, account 1 in use (its `active` hold open); the pool's holds of the
 * AccountCatalogues written as `hold:<n>` and `release:<n>`.
 */
async function setup(): Promise<Setup> {
  const pool = setupPool();
  const { events } = pool;
  const data = new FakeCatalogues(events, (id) => pool.data.open.has(id));
  const id = (n: number): AccountId => pool.id(n);
  let active = await pool.pool.hold(id(1), 'active', 'start');
  const activeId = writable<AccountId | null>(id(1));
  const activeStore = writable<ActiveAccount | null>({ id: id(1) });
  const accounts = writable<readonly AccountView[]>(
    [1, 2, 3].map((n) => viewOf(recordOf(n), LATER, n === 1)),
  );
  const log = new RecordingLogger();
  const watched: AccountCataloguesDeps['pool'] = {
    async hold(accountId, purpose, op) {
      events.push(`hold:${nameOf(accountId)}`);
      const held = await pool.pool.hold(accountId, purpose, op);
      return {
        ...held,
        release: () => {
          events.push(`release:${nameOf(accountId)}`);
          held.release();
        },
      };
    },
  };
  const catalogues = createAccountCatalogues({
    catalogue: fakeService(events),
    active: activeStore,
    activeId,
    pool: watched,
    data,
    accounts,
    log,
  });
  await flush();
  events.length = 0;
  return {
    catalogues,
    pool,
    data,
    events,
    activeId,
    active: activeStore,
    accounts,
    log,
    id,
    async use(n) {
      // SessionService: activeId first goes null, the old hold goes, the new one opens; then
      // activeId, and a little later SessionService.active (CORE-11a's publish).
      activeId.set(null);
      active.release();
      active = await pool.pool.hold(id(n), 'active', 'switch-account');
      activeId.set(id(n));
      activeStore.set({ id: id(n) });
    },
  };
}

const ops: readonly [string, OperationId, (c: CatalogueService) => Promise<unknown>][] = [
  ['categories', 'load-categories', (c) => c.categories('live')],
  ['items', 'load-category', (c) => c.items('live', '1')],
  ['movieDetail', 'load-detail', (c) => c.movieDetail('1')],
  ['seriesDetail', 'load-detail', (c) => c.seriesDetail('1')],
  ['nowNext', 'load-epg', (c) => c.nowNext([])],
];

describe('AccountCatalogues: the calls (ADR-0020 §12.1)', () => {
  it('A1: the account in use: each call is CatalogueService’s, with no hold and no other request (as before ADR-0020)', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(1));
    const list = await reader.categories('live');
    expect(list.data[0]?.name).toBe('in use');
    await reader.items('live', '1');
    await reader.nowNext([]);
    expect(t.events).toEqual(['service:categories', 'service:items', 'service:nowNext']);
  });

  it('A2: another account: each call under a lookup hold taken first and released when it settles; the session stays for the idle delay', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(2));
    const held = t.data.hold();
    const call = reader.categories('live');
    await flush();
    expect(t.events).toEqual(['hold:2', 'open:2', 'call:2:categories']);
    held.resolve();
    t.data.gate = null;
    const list = await call;
    expect(list.data[0]?.name).toBe('2');
    expect(t.events.slice(3)).toEqual(['release:2']);
    t.events.length = 0;

    // Within the idle delay the session is still open: no second open.
    t.pool.clock.advance(IDLE - 1);
    await reader.movieDetail('1');
    expect(t.events).toEqual(['hold:2', 'call:2:movieDetail', 'release:2']);
    t.events.length = 0;
    t.pool.clock.advance(IDLE);
    await flush();
    expect(t.events).toEqual(['close:2']);
  });

  it('A3: every method reaches that account’s repository; a failed call still releases its hold and keeps its AppFailure', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(3));
    for (const [method, , run] of ops) {
      t.events.length = 0;
      await run(reader);
      expect(t.events).toEqual([
        'hold:3',
        ...(method === 'categories' ? ['open:3'] : []),
        `call:3:${method}`,
        'release:3',
      ]);
    }
    t.events.length = 0;
    t.data.failure = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 13_000_000 });
    const failure = await reader.items('live', '1').catch((caught: unknown) => caught);
    expect((failure as AppFailure).error).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 13_000_000,
    });
    expect(t.events).toEqual(['hold:3', 'call:3:items', 'release:3']);
    // Anything that isn't an AppFailure: UNKNOWN with the method's op.
    t.data.failure = new Error('http://provider.example:8080/USER/PASS');
    const other = await reader.seriesDetail('1').catch((caught: unknown) => caught);
    expect((other as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
  });

  it('A4: a hold that fails rejects with its code and the method’s op: STORAGE_LOST (its secrets gone), UNKNOWN (no longer saved); nothing is called', async () => {
    const t = await setup();
    t.pool.secrets.delete(t.id(2));
    t.pool.accounts.delete(t.id(3));
    for (const [method, op, run] of ops) {
      const lost = await run(t.catalogues.of(t.id(2))).catch((caught: unknown) => caught);
      expect((lost as AppFailure).error, method).toEqual({ code: 'STORAGE_LOST', op });
      const gone = await run(t.catalogues.of(t.id(3))).catch((caught: unknown) => caught);
      expect((gone as AppFailure).error, method).toEqual({ code: 'UNKNOWN', op });
    }
    expect(t.events.filter((e) => e.startsWith('call:') || e.startsWith('open:'))).toEqual([]);
  });

  it('A5: an aborted call rejects at once with UNKNOWN and holds nothing', async () => {
    const t = await setup();
    const back = new AbortController();
    back.abort();
    const failure = await t.catalogues
      .of(t.id(2))
      .categories('live', { signal: back.signal })
      .catch((caught: unknown) => caught);
    expect((failure as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-categories' });
    expect(t.events).toEqual([]);
  });

  it('A6: one reader per account, kept across a switch: it reads its own account, never the account in use’s instead', async () => {
    const t = await setup();
    const one = t.catalogues.of(t.id(1));
    const two = t.catalogues.of(t.id(2));
    expect(t.catalogues.of(t.id(1))).toBe(one);

    await t.use(2);
    t.events.length = 0;
    expect((await one.categories('live')).data[0]?.name).toBe('1');
    expect((await two.categories('live')).data[0]?.name).toBe('in use');
    expect(t.events).toEqual([
      'hold:1',
      'open:1',
      'call:1:categories',
      'release:1',
      'service:categories',
    ]);
  });

  it('A7: while a switch runs (SessionService.active not yet the new account), a call for either account is a lookup, never CatalogueService’s', async () => {
    const t = await setup();
    t.activeId.set(t.id(2));
    // SessionService.active still names account 1: CatalogueService still follows it.
    await t.catalogues.of(t.id(2)).categories('live');
    await t.catalogues.of(t.id(1)).categories('live');
    expect(t.events.filter((e) => e.startsWith('service:'))).toEqual([]);
    expect(t.events.filter((e) => e.startsWith('call:'))).toEqual([
      'call:2:categories',
      'call:1:categories',
    ]);
  });
});

/** Records what a listener got. */
function listen(reader: CatalogueService): { seen: Revalidated[]; stop: () => void } {
  const seen: Revalidated[] = [];
  const stop = reader.onRevalidated((event) => seen.push(event));
  return { seen, stop };
}

/**
 * Accounts A then B on another server, `inUse` in use, and the AccountCatalogues over the real
 * SessionService, AccountService and pool.
 */
async function overServices(inUse: 'a' | 'b'): Promise<{
  t: TestAccounts;
  data: FakeCatalogues;
  catalogues: AccountCatalogues;
  a: AccountId;
  b: AccountId;
}> {
  const t = await setupAccounts();
  const a = await saveAccount(t, 'Trial Monday');
  const b = await saveAccount(t, 'Backup', OTHER_SERVER);
  await t.session.activate(inUse === 'a' ? a : b);
  await flush();
  const data = new FakeCatalogues(t.events, (id) => t.data.open.has(id));
  const catalogues = createAccountCatalogues({
    catalogue: createCatalogueService({ data, active: t.session.active, log: t.log }),
    active: t.session.active,
    activeId: t.activeId,
    pool: t.pool,
    data,
    accounts: t.session.accounts,
    log: t.log,
  });
  return { t, data, catalogues, a, b };
}

const OTHER: Revalidated = {
  ref: { store: 'items', kind: 'live', categoryId: '7' },
  changed: false,
};

describe('AccountCatalogues: revalidations (ADR-0020 §12.1)', () => {
  it('R1: another account: one lookup hold for as long as it has listeners, and that account’s events only', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(2));
    const first = listen(reader);
    const second = listen(reader);
    await flush();
    expect(t.events).toEqual(['hold:2', 'open:2']);
    expect(t.data.listening(t.id(2))).toBe(1);

    t.data.revalidate(t.id(2), CHANGED);
    t.data.revalidate(t.id(1), OTHER);
    t.data.revalidate(t.id(3), OTHER);
    expect(first.seen).toEqual([CHANGED]);
    expect(second.seen).toEqual([CHANGED]);

    first.stop();
    expect(t.events).toEqual(['hold:2', 'open:2']);
    second.stop();
    await flush();
    expect(t.events).toEqual(['hold:2', 'open:2', 'release:2']);
    expect(t.data.listening(t.id(2))).toBe(0);
    // The idle delay, then the session closes.
    t.pool.clock.advance(IDLE);
    await flush();
    expect(t.events.slice(3)).toEqual(['close:2']);
  });

  it('R2: the account in use: no hold while it stays in use; its own events, never another account’s', async () => {
    const t = await setup();
    const { seen } = listen(t.catalogues.of(t.id(1)));
    await flush();
    t.data.revalidate(t.id(1), CHANGED);
    t.data.revalidate(t.id(2), OTHER);
    expect(seen).toEqual([CHANGED]);
    expect(t.events).toEqual([]);
  });

  it('R3: listening to the account in use across a switch: held from the moment the switch starts, so its session never closes; then let go when it is in use again', async () => {
    const t = await setup();
    const { seen, stop } = listen(t.catalogues.of(t.id(1)));
    await t.use(2);
    await flush();
    expect(t.events).toEqual(['hold:1', 'open:2']);
    expect(t.pool.data.open.has(t.id(1))).toBe(true);
    t.data.revalidate(t.id(1), CHANGED);
    t.data.revalidate(t.id(2), OTHER);
    expect(seen).toEqual([CHANGED]);

    t.events.length = 0;
    await t.use(1);
    await flush();
    expect(t.events).toEqual(['close:2', 'release:1']);
    stop();
    await flush();
    expect(t.events).toEqual(['close:2', 'release:1']);
  });

  it('R4: across the real SessionService switch (US-07): the old account stays open while its listeners last, and the new account’s events never reach them', async () => {
    const { t, data, catalogues, a, b } = await overServices('a');
    const reader = catalogues.of(a);
    const { seen, stop } = listen(reader);
    t.events.length = 0;

    await t.session.activate(b);
    await flush();
    // Playback stopped, B opened; A's session was never closed.
    expect(t.events).toContain(`open:${b}`);
    expect(t.events).not.toContain(`close:${a}`);
    expect(t.pool.open.get()).toEqual(expect.arrayContaining([a, b]));
    data.revalidate(a, CHANGED);
    data.revalidate(b, OTHER);
    expect(seen).toEqual([CHANGED]);
    // Its calls read A still, under the hold.
    expect((await reader.categories('live')).data[0]?.name).toBe(nameOf(a));

    t.events.length = 0;
    stop();
    await flush();
    t.clock.advance(IDLE - 1);
    await flush();
    expect(t.events).toEqual([]);
    t.clock.advance(1);
    await flush();
    expect(t.events).toEqual([`close:${a}`]);
    catalogues.dispose();
  });

  it('R5: a hold that ended under the listeners (the account replaced) is taken again at the next call or change of the accounts; an account no longer saved is not held again', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(2));
    const { seen } = listen(reader);
    await flush();
    t.events.length = 0;

    // Replaced: the pool drops it (every hold ends); nothing is held again from `ended`.
    await t.pool.pool.drop(t.id(2));
    await flush();
    expect(t.events).toEqual(['close:2']);
    // The next call holds for the call and for the listeners.
    t.events.length = 0;
    await reader.categories('live');
    await flush();
    expect(t.events.filter((e) => e === 'hold:2')).toHaveLength(2);
    expect(t.events).toContain('open:2');
    t.data.revalidate(t.id(2), CHANGED);
    expect(seen).toEqual([CHANGED]);

    // Dropped again, then the accounts change (a republish): held again.
    await t.pool.pool.drop(t.id(2));
    t.events.length = 0;
    t.accounts.set([...t.accounts.get()]);
    await flush();
    expect(t.events).toEqual(['hold:2', 'open:2']);

    // Removed: dropped, then gone from the saved accounts: not held again.
    await t.pool.pool.drop(t.id(2));
    t.events.length = 0;
    t.accounts.set(t.accounts.get().filter((view) => view.id !== t.id(2)));
    t.activeId.set(t.id(1));
    await flush();
    expect(t.events).toEqual([]);
  });

  it('R6: a hold that fails is logged once with its code only, and taken again at the next change', async () => {
    const t = await setup();
    t.pool.secrets.delete(t.id(2));
    const { stop } = listen(t.catalogues.of(t.id(2)));
    await flush();
    t.accounts.set([...t.accounts.get()]);
    await flush();
    const warnings = t.log.lines.filter((line) => line.level === 'warn');
    expect(warnings).toEqual([
      {
        level: 'warn',
        message: 'account catalogues: a session was not held',
        fields: { code: 'STORAGE_LOST' },
      },
    ]);
    expect(t.events).toEqual(['hold:2', 'hold:2']);

    // The secrets are back (a replace): the next change holds.
    t.pool.secrets.set(t.id(2), { username: 'USER', password: 'PASS' });
    t.accounts.set([...t.accounts.get()]);
    await flush();
    expect(t.events.slice(2)).toEqual(['hold:2', 'open:2']);
    stop();
  });

  it('R7: a listener that throws is logged with the store only; the others still get the event; one removed during the event is not called', async () => {
    const t = await setup();
    const reader = t.catalogues.of(t.id(2));
    const calls: string[] = [];
    let stopLast: () => void = () => undefined;
    reader.onRevalidated(() => {
      calls.push('first');
      throw new Error('http://provider.example:8080/USER/PASS');
    });
    reader.onRevalidated(() => {
      calls.push('second');
      stopLast();
    });
    stopLast = reader.onRevalidated(() => calls.push('last'));
    t.data.revalidate(t.id(2), CHANGED);
    expect(calls).toEqual(['first', 'second']);
    expect(t.log.lines).toContainEqual({
      level: 'warn',
      message: 'a revalidation listener threw',
      fields: { store: 'categories' },
    });
  });

  it('R8: dispose lets every listeners’ hold go and stops the subscriptions', async () => {
    const t = await setup();
    listen(t.catalogues.of(t.id(2)));
    listen(t.catalogues.of(t.id(3)));
    await flush();
    t.events.length = 0;
    t.catalogues.dispose();
    await flush();
    expect([...t.events].sort()).toEqual(['release:2', 'release:3']);
    expect(t.data.listening(t.id(2))).toBe(0);
    expect(t.data.listening(t.id(3))).toBe(0);
    // A later switch holds nothing.
    t.events.length = 0;
    t.activeId.set(null);
    await flush();
    expect(t.events).toEqual([]);
  });

  it('R9: a hold still opening when the listeners go is released once it has opened', async () => {
    const t = await setup();
    const gate = deferred<void>();
    t.pool.data.gate = gate.promise;
    const { stop } = listen(t.catalogues.of(t.id(2)));
    stop();
    t.pool.data.gate = null;
    gate.resolve();
    await flush();
    expect(t.events).toEqual(['hold:2', 'open:2', 'release:2']);
  });

  it('R10: the account in use removed while it has a listener, over the real services: its session closes at once and never opens again (§1.4)', async () => {
    const { t, data, catalogues, a, b } = await overServices('b');
    const reader = catalogues.of(b);
    listen(reader);
    t.events.length = 0;
    await t.accounts.remove(b);
    await flush();
    expect(t.events).toEqual(['stop:account-switch', `clear:${b}:account`, `close:${b}`]);
    expect(t.data.open.size).toBe(0);
    expect(t.pool.open.get()).toEqual([]);
    // Nor at a later call or change: the account is no longer saved.
    const gone = await reader.categories('live').catch((caught: unknown) => caught);
    expect((gone as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'load-categories' });
    await t.session.activate(a);
    await flush();
    expect(t.events).not.toContain(`open:${b}`);
    expect(t.pool.open.get()).toEqual([a]);
    expect(data.listening(b)).toBe(1);
    catalogues.dispose();
    expect(data.listening(b)).toBe(0);
  });

  it('R11: Remove all accounts while the account in use and another one have listeners: every session closes and none opens again (§1.4)', async () => {
    const { t, catalogues, a, b } = await overServices('b');
    listen(catalogues.of(a));
    listen(catalogues.of(b));
    await flush();
    expect(t.pool.open.get()).toEqual(expect.arrayContaining([a, b]));
    t.events.length = 0;
    await t.accounts.removeAll();
    await flush();
    expect(t.events.slice(0, 2)).toEqual(['stop:account-switch', `clear:${b}:all`]);
    expect(t.events.slice(2).sort()).toEqual([`close:${a}`, `close:${b}`].sort());
    expect(t.data.open.size).toBe(0);
    expect(t.pool.open.get()).toEqual([]);
    catalogues.dispose();
  });
});

/** The fields no shape of this module may have (ADR-0020 §1.3; AGENTS.md rules 2 and 12). */
type Forbidden = 'secrets' | 'openSession' | 'closeSession' | 'checkDraft';
type HoldsNone<T> = [Extract<keyof T, Forbidden>] extends [never] ? true : false;

describe('AccountCatalogues: privacy (ADR-0020 §1.3)', () => {
  it('P1: reads catalogues only (no secret, no open or close of its own: the pool holds), and logs carry codes only', async () => {
    expectTypeOf<HoldsNone<AccountCataloguesDeps>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<AccountCataloguesDeps['data']>>().toEqualTypeOf<true>();
    expectTypeOf<AccountCataloguesDeps['pool']['hold']>().returns.toEqualTypeOf<
      Promise<SessionHold>
    >();
    const t = await setup();
    t.pool.secrets.delete(t.id(2));
    listen(t.catalogues.of(t.id(2)));
    await t.catalogues
      .of(t.id(3))
      .categories('live')
      .catch(() => undefined);
    await flush();
    const lines = logged(t.log);
    for (const id of [t.id(1), t.id(2), t.id(3)]) expect(lines).not.toContain(id);
    for (const word of ['Example', 'provider.example', 'USER', 'PASS']) {
      expect(lines).not.toContain(word);
    }
  });
});
