// An account's Status model (US-50; S08, 05 §4.13) without a view: opening sends nothing, the user
// name comes masked from the root, Check now is the paced check and then waits 30 s counted each
// second (a check made elsewhere too), its answer, never retried by itself, Switch account only
// while another account is Active, Replace details and Back. A stand-in context and clock, and the
// test-support fake of the root's saved accounts. Placeholders only.
import { appError, type AccountId } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { CHECK_INTERVAL_MS, createStatusModel, type StatusModel } from './status-model.ts';
import { account, DAY, fakeAccounts, idOf, NOW, type FakeAccounts } from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const MINUTE = 60_000;

/** A clock the test moves: `after` timers fire as `advance` passes them. */
function fakeClock() {
  let now = NOW;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    monotonic: () => now - NOW,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((each) => each !== timer);
      };
    },
  };
  return {
    clock,
    pending: () => timers.length,
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        timers = timers.filter((timer) => timer !== due);
        now = due.at;
        due.fn();
      }
      now = end;
    },
  };
}

const models: StatusModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

/** Checked 5 minutes ago: Check now works on opening. */
const checked5MinAgo = (n: number, over: Partial<ManagedAccount> = {}): ManagedAccount =>
  account(n, {
    status: { state: 'active', checkedAt: NOW - 5 * MINUTE, expiresAt: null },
    ...over,
  });

function setup(
  list: readonly ManagedAccount[],
  id: AccountId | string = idOf(2),
  fake: FakeAccounts = fakeAccounts(list),
) {
  const time = fakeClock();
  const navigate = vi.fn<Navigation['navigate']>(() => true);
  const back = vi.fn<Navigation['back']>(() => true);
  const ctx = { clock: time.clock, navigation: { navigate, back } } as unknown as AppContext;
  const model = createStatusModel(
    ctx,
    { accounts: fake, replace: (each) => `/replace/${each}` },
    { id },
  );
  models.push(model);
  return { model, fake, time, navigate, back };
}

/** A promise the test settles. */
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('opening (US-50 AC1, AC2)', () => {
  it('the account the route names, as the root lists it; nothing sent; the user name masked by the root', async () => {
    const { model, fake } = setup([checked5MinAgo(1), checked5MinAgo(2, { nickname: 'Backup' })]);
    expect(model.account.get()?.nickname).toBe('Backup');
    expect(model.user.get()).toBeUndefined();
    await flush();
    expect(model.user.get()).toBe('US•••');
    expect(fake.maskedUser).toHaveBeenCalledWith(idOf(2));
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(model.pressed.get()).toBe('idle');
    expect(model.wait.get()).toBe(0);
  });

  it('follows the list: a rename shows, a deletion leaves no account', () => {
    const { model, fake } = setup([checked5MinAgo(2)]);
    fake.list.set([checked5MinAgo(2, { nickname: 'Kitchen' })]);
    expect(model.account.get()?.nickname).toBe('Kitchen');
    fake.list.set([]);
    expect(model.account.get()).toBeNull();
  });

  it('a route that names no saved account: none, and nothing read; Replace details does nothing', async () => {
    const { model, fake, navigate } = setup([checked5MinAgo(1)], 'not-an-id');
    expect(model.account.get()).toBeNull();
    expect(model.user.get()).toBeNull();
    await flush();
    expect(fake.maskedUser).not.toHaveBeenCalled();
    model.replace();
    await model.checkNow();
    expect(navigate).not.toHaveBeenCalled();
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it('no login stored, or the root can’t read it: no user name', async () => {
    const fake = fakeAccounts([checked5MinAgo(2)]);
    fake.maskedUser.mockResolvedValueOnce(null);
    const first = setup([], idOf(2), fake);
    await flush();
    expect(first.model.user.get()).toBeNull();
    fake.maskedUser.mockRejectedValueOnce(new Error('storage'));
    const second = setup([], idOf(2), fake);
    await flush();
    expect(second.model.user.get()).toBeNull();
  });
});

describe('Check now (US-50 AC1; 05 §4.13)', () => {
  it('the paced check, then 30 s of wait counted each second; nothing while it waits', async () => {
    const { model, fake, time } = setup([checked5MinAgo(2)]);
    const wait = deferred();
    fake.refresh.mockImplementationOnce(() => wait.promise);
    const done = model.checkNow();
    expect(fake.refresh).toHaveBeenCalledWith(idOf(2));
    expect(model.pressed.get()).toBe('checking');
    expect(model.wait.get()).toBe(30);
    // A second press while one runs sends nothing.
    await model.checkNow();
    expect(fake.refresh).toHaveBeenCalledOnce();
    wait.resolve();
    await done;
    expect(model.pressed.get()).toBe('checked');

    time.advance(1000);
    expect(model.wait.get()).toBe(29);
    await model.checkNow();
    expect(fake.refresh).toHaveBeenCalledOnce();
    time.advance(CHECK_INTERVAL_MS - 1000);
    expect(model.wait.get()).toBe(0);
    await model.checkNow();
    expect(fake.refresh).toHaveBeenCalledTimes(2);
  });

  it('a check made elsewhere starts the wait too (the manager’s opening, a start): its checkedAt', async () => {
    const recent = account(2, {
      status: { state: 'active', checkedAt: NOW - 10_000, expiresAt: null },
    });
    const { model, fake, time } = setup([recent]);
    expect(model.wait.get()).toBe(20);
    await model.checkNow();
    expect(fake.refresh).not.toHaveBeenCalled();
    time.advance(20_000);
    expect(model.wait.get()).toBe(0);
    // Answered elsewhere now: 30 s again, and the timer counts them.
    fake.list.set([
      account(2, { status: { state: 'active', checkedAt: NOW + 20_000, expiresAt: null } }),
    ]);
    expect(model.wait.get()).toBe(30);
    time.advance(5000);
    expect(model.wait.get()).toBe(25);
  });

  it('nothing while the account is being checked already (the manager’s check)', async () => {
    const { model, fake } = setup([checked5MinAgo(2, { checking: true })]);
    await model.checkNow();
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(model.pressed.get()).toBe('idle');
  });

  it('a check that failed: its error is the account’s, and nothing is sent again by itself', async () => {
    const { model, fake, time } = setup([checked5MinAgo(2)]);
    fake.refresh.mockImplementationOnce(() => {
      fake.list.set([checked5MinAgo(2, { checkError: appError('AUTH_REFUSED', 'check-account') })]);
      return Promise.resolve();
    });
    await model.checkNow();
    expect(model.pressed.get()).toBe('failed');
    time.advance(5 * MINUTE);
    expect(fake.refresh).toHaveBeenCalledOnce();
    // Pressed again once it works: one that answers clears it.
    fake.refresh.mockImplementationOnce(() => {
      fake.list.set([checked5MinAgo(2)]);
      return Promise.resolve();
    });
    await model.checkNow();
    expect(model.pressed.get()).toBe('checked');
  });

  it('the screen gone: no timer left, and a late answer changes nothing', async () => {
    const { model, fake, time } = setup([checked5MinAgo(2)]);
    const wait = deferred();
    fake.refresh.mockImplementationOnce(() => wait.promise);
    const done = model.checkNow();
    model.dispose();
    models.splice(0);
    expect(time.pending()).toBe(0);
    wait.resolve();
    await done;
    expect(model.pressed.get()).toBe('checking');
    expect(time.pending()).toBe(0);
  });

  it('“Last checked” renewed every 30 s while Check now works', () => {
    const { model, time } = setup([checked5MinAgo(2)]);
    time.advance(29_000);
    expect(model.now.get()).toBe(NOW);
    time.advance(1000);
    expect(model.now.get()).toBe(NOW + 30_000);
  });
});

describe('the ways out', () => {
  it('Switch account only while another saved account is Active (US-51 AC2)', () => {
    const expired = account(1, {
      status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - DAY },
      countdown: { band: 'expired', minutesLeft: 0 },
    });
    const refused = account(3, { checkError: appError('AUTH_REFUSED', 'check-account') });
    const { model, fake } = setup([expired, checked5MinAgo(2), refused]);
    expect(model.canSwitch.get()).toBe(false);
    fake.list.set([expired, checked5MinAgo(2), account(4)]);
    expect(model.canSwitch.get()).toBe(true);
  });

  it('Replace details: the account form’s replace mode for this account; Back: the previous screen', () => {
    const { model, navigate, back } = setup([checked5MinAgo(2)]);
    model.replace();
    expect(navigate).toHaveBeenCalledWith(`/replace/${idOf(2)}`);
    model.back();
    expect(back).toHaveBeenCalledOnce();
  });
});
