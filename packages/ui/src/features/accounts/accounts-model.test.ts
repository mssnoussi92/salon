// The Accounts manager's model (US-06) without a view: the checks on opening (one at a time, the
// account in use first, AC4), Use this account then Home, Rename, Delete (the one in use, the last
// one: Welcome), Remove all accounts (US-10: Welcome), Add account and Back. A stand-in context and the test-support fake of the root's
// saved accounts. Placeholders only.
import { appError, type AccountId } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isolate } from '../../i18n/bidi.ts';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { createAccountsModel, type AccountsModel } from './accounts-model.ts';
import { account, fakeAccounts, idOf, type FakeAccounts } from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const models: AccountsModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

function setup(list: readonly ManagedAccount[], fake: FakeAccounts = fakeAccounts(list)) {
  const navigate = vi.fn<Navigation['navigate']>(() => true);
  const reset = vi.fn<Navigation['reset']>(() => true);
  const back = vi.fn<Navigation['back']>(() => true);
  const toast = vi.fn<(toast: { readonly text: string }) => void>();
  const ctx = {
    navigation: { navigate, reset, back },
    overlays: { showToast: toast },
    // The key and its arguments, so a test sees which words and which names.
    i18n: {
      translator: {
        get: () => ({ t: (key: string, ...args: string[]) => [key, ...args].join(' | ') }),
      },
    },
  } as unknown as AppContext;
  const model = createAccountsModel(ctx, {
    accounts: fake,
    add: '/add',
    replace: (id) => `/replace/${id}`,
    home: '/home',
    welcome: '/welcome',
  });
  models.push(model);
  const toasts = () => toast.mock.calls.map(([shown]) => shown.text);
  return { model, fake, navigate, reset, back, toasts };
}

/** A promise the test settles. */
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('the checks on opening (US-06 AC4)', () => {
  it('checks every account again, one at a time, the one in use first; a refused login isn’t sent again', async () => {
    const refused = account(3, { checkError: appError('AUTH_REFUSED', 'check-account') });
    const list = [account(1), account(2, { isActive: true }), refused, account(4)];
    const fake = fakeAccounts(list);
    const waits: ReturnType<typeof deferred>[] = [];
    fake.refresh.mockImplementation(() => {
      const wait = deferred();
      waits.push(wait);
      return wait.promise;
    });
    setup(list, fake);
    await flush();
    expect(fake.refresh.mock.calls).toEqual([[idOf(2)]]);
    waits[0]?.resolve();
    await flush();
    expect(fake.refresh.mock.calls).toEqual([[idOf(2)], [idOf(1)]]);
    waits[1]?.resolve();
    await flush();
    waits[2]?.resolve();
    await flush();
    expect(fake.refresh.mock.calls).toEqual([[idOf(2)], [idOf(1)], [idOf(4)]]);
  });

  it('stops once the screen has gone, and skips an account deleted meanwhile', async () => {
    const list = [account(1, { isActive: true }), account(2), account(3)];
    const fake = fakeAccounts(list);
    const waits: ReturnType<typeof deferred>[] = [];
    fake.refresh.mockImplementation(() => {
      const wait = deferred();
      waits.push(wait);
      return wait.promise;
    });
    const { model } = setup(list, fake);
    await flush();
    fake.list.set([account(1, { isActive: true }), account(3)]);
    waits[0]?.resolve();
    await flush();
    expect(fake.refresh.mock.calls).toEqual([[idOf(1)], [idOf(3)]]);
    model.dispose();
    waits[1]?.resolve();
    await flush();
    expect(fake.refresh).toHaveBeenCalledTimes(2);
  });
});

describe('Use this account (US-06 AC1, US-07 AC1–AC2)', () => {
  it('switches, says so, and opens Home on a new stack; the row says Switching… meanwhile', async () => {
    const list = [account(1, { isActive: true }), account(2, { nickname: 'Backup' })];
    const fake = fakeAccounts(list);
    const switching = deferred();
    fake.activate.mockImplementation(async (id: AccountId) => {
      await switching.promise;
      fake.list.set(fake.list.get().map((each) => ({ ...each, isActive: each.id === id })));
      return { kind: 'done' };
    });
    const { model, reset, toasts } = setup(list, fake);
    const using = model.use(idOf(2));
    expect(model.working.get()).toEqual({ id: idOf(2), kind: 'use' });
    // A second action while one runs does nothing.
    expect(await model.use(idOf(2))).toBeNull();
    expect(await model.remove(idOf(1))).toBeNull();
    expect(fake.activate).toHaveBeenCalledOnce();
    expect(fake.remove).not.toHaveBeenCalled();
    switching.resolve();
    expect(await using).toBeNull();
    expect(model.working.get()).toBeNull();
    expect(toasts()).toEqual([`accounts.toast.using | ${isolate('Backup')}`]);
    expect(reset).toHaveBeenCalledWith('/home');
  });

  it('the account in use already, or one no longer saved: nothing', async () => {
    const { model, fake, reset } = setup([account(1, { isActive: true })]);
    expect(await model.use(idOf(1))).toBeNull();
    expect(await model.use(idOf(9))).toBeNull();
    expect(fake.activate).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });

  it('a switch that failed: its error for the view, no toast, no Home', async () => {
    const list = [account(1, { isActive: true }), account(2)];
    const fake = fakeAccounts(list);
    const error = appError('PROVIDER_UNREACHABLE', 'switch-account');
    fake.activate.mockResolvedValue({ kind: 'failed', error });
    const { model, reset, toasts } = setup(list, fake);
    expect(await model.use(idOf(2))).toEqual(error);
    expect(model.working.get()).toBeNull();
    expect(toasts()).toEqual([]);
    expect(reset).not.toHaveBeenCalled();
  });

  it('the screen gone before the switch ended: no toast, no Home', async () => {
    const list = [account(1, { isActive: true }), account(2)];
    const { model, reset, toasts } = setup(list);
    const using = model.use(idOf(2));
    model.dispose();
    expect(await using).toBeNull();
    expect(toasts()).toEqual([]);
    expect(reset).not.toHaveBeenCalled();
  });
});

describe('Rename (US-06 AC3)', () => {
  it('renames and says so; a refusal is the view’s to show', async () => {
    const { model, fake, toasts } = setup([account(1, { isActive: true })]);
    expect(await model.rename(idOf(1), 'Kitchen')).toBeNull();
    expect(fake.rename).toHaveBeenCalledWith(idOf(1), 'Kitchen');
    expect(model.accounts.get()[0]?.nickname).toBe('Kitchen');
    expect(toasts()).toEqual(['accounts.toast.renamed']);
    expect(await model.rename(idOf(1), ' ')).toEqual(appError('UNKNOWN', 'rename-account'));
    expect(toasts()).toHaveLength(1);
    expect(await model.rename(idOf(9), 'Other')).toBeNull();
    expect(fake.rename).toHaveBeenCalledTimes(2);
  });
});

describe('Delete (US-06 AC3; 05 §4.15.2, §4.16)', () => {
  it('an account not in use: deleted, said, and the screen stays', async () => {
    const list = [account(1, { isActive: true }), account(2, { nickname: 'Backup' })];
    const { model, reset, toasts } = setup(list);
    expect(await model.remove(idOf(2))).toBeNull();
    expect(model.working.get()).toBeNull();
    expect(model.accounts.get().map((each) => each.id)).toEqual([idOf(1)]);
    expect(toasts()).toEqual([`accounts.toast.deleted | ${isolate('Backup')}`]);
    expect(reset).not.toHaveBeenCalled();
  });

  it('the one in use: the toast names the account now in use', async () => {
    const list = [
      account(1, { isActive: true, nickname: 'Main' }),
      account(2, { nickname: 'Backup' }),
    ];
    const { model, toasts } = setup(list);
    expect(await model.remove(idOf(1))).toBeNull();
    expect(toasts()).toEqual([
      `accounts.toast.deleted.using | ${isolate('Main')} | ${isolate('Backup')}`,
    ]);
  });

  it('the one in use, the next didn’t open: deleted, and why it didn’t open for the view', async () => {
    const list = [account(1, { isActive: true, nickname: 'Main' }), account(2)];
    const fake = fakeAccounts(list);
    const error = appError('PROVIDER_UNREACHABLE', 'switch-account');
    fake.remove.mockImplementation((id: AccountId) => {
      fake.list.set(fake.list.get().filter((each) => each.id !== id));
      return Promise.resolve({ kind: 'removed', left: 1, openFailed: error });
    });
    const { model, toasts } = setup(list, fake);
    expect(await model.remove(idOf(1))).toEqual(error);
    expect(toasts()).toEqual([`accounts.toast.deleted | ${isolate('Main')}`]);
  });

  it('the last one: Welcome, on a new stack', async () => {
    const { model, reset, toasts } = setup([account(1, { isActive: true, nickname: 'Main' })]);
    expect(await model.remove(idOf(1))).toBeNull();
    expect(toasts()).toEqual([`accounts.toast.deleted | ${isolate('Main')}`]);
    expect(reset).toHaveBeenCalledWith('/welcome');
  });

  it('a deletion that failed: its error, and the account stays', async () => {
    const list = [account(1, { isActive: true }), account(2)];
    const fake = fakeAccounts(list);
    const error = appError('UNKNOWN', 'remove-account');
    fake.remove.mockResolvedValue({ kind: 'failed', error });
    const { model, toasts } = setup(list, fake);
    expect(await model.remove(idOf(2))).toEqual(error);
    expect(model.accounts.get()).toHaveLength(2);
    expect(toasts()).toEqual([]);
    expect(await model.remove(idOf(9))).toBeNull();
    expect(fake.remove).toHaveBeenCalledOnce();
  });
});

describe('Remove all accounts (US-10)', () => {
  it('removes every account, says so and opens Welcome on a new stack; the actions wait meanwhile', async () => {
    const list = [account(1, { isActive: true }), account(2)];
    const fake = fakeAccounts(list);
    const wait = deferred();
    fake.removeAll.mockImplementation(async () => {
      await wait.promise;
      fake.list.set([]);
      return { kind: 'done' };
    });
    const { model, reset, toasts } = setup(list, fake);
    const removing = model.removeAll();
    expect(model.working.get()).toEqual({ id: null, kind: 'remove-all' });
    // A second press, a switch or a deletion meanwhile does nothing.
    expect(await model.removeAll()).toBeNull();
    expect(await model.use(idOf(2))).toBeNull();
    expect(await model.remove(idOf(2))).toBeNull();
    expect(fake.activate).not.toHaveBeenCalled();
    expect(fake.remove).not.toHaveBeenCalled();
    wait.resolve();
    expect(await removing).toBeNull();
    expect(fake.removeAll).toHaveBeenCalledOnce();
    expect(model.working.get()).toBeNull();
    expect(toasts()).toEqual(['accounts.toast.cleared']);
    expect(reset).toHaveBeenCalledWith('/welcome');
  });

  it('a removal that failed: its error for the view, no toast, no Welcome; none to remove: nothing', async () => {
    const list = [account(1, { isActive: true })];
    const fake = fakeAccounts(list);
    const error = appError('STORAGE_FULL', 'remove-all-accounts');
    fake.removeAll.mockResolvedValue({ kind: 'failed', error });
    const { model, reset, toasts } = setup(list, fake);
    expect(await model.removeAll()).toEqual(error);
    expect(toasts()).toEqual([]);
    expect(reset).not.toHaveBeenCalled();
    expect(model.working.get()).toBeNull();

    const empty = setup([]);
    expect(await empty.model.removeAll()).toBeNull();
    expect(empty.fake.removeAll).not.toHaveBeenCalled();
  });
});

describe('Add account and Back', () => {
  it('Add account opens the account form on top; Back goes back', () => {
    const { model, navigate, back } = setup([account(1, { isActive: true })]);
    expect(model.keeping).toBe('device');
    model.add();
    expect(navigate).toHaveBeenCalledWith('/add');
    model.back();
    expect(back).toHaveBeenCalledOnce();
  });
});
