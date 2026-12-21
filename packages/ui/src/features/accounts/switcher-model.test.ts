// The account switcher's model (US-07) without a view: where the focus starts (05 §5.4: the most
// recently used other account), choosing another account (the switch, a toast, Home on a new
// stack), the one in use, a switch that failed, a second press while one runs, and Add account,
// Manage accounts… and Settings. Then the account chooser's (US-69; ADR-0020 §9): its rows, its
// focus rules, and what each choice changes. A stand-in context and the test-support fake of the root's saved
// accounts. Placeholders only.
import { appError, type AccountId } from '@salon/core/domain';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { createSwitcherModel } from './switcher-model.ts';
import { account, fakeAccounts, fakeView, idOf, type FakeAccounts } from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

function setup(
  list: readonly ManagedAccount[],
  options: {
    readonly from?: 'chip' | 'screen';
    readonly previous?: AccountId | null;
    readonly fake?: FakeAccounts;
    /** The accounts' view (US-69): with two or more accounts, the switcher is the chooser. */
    readonly view?: 'all' | 'one';
  } = {},
) {
  const fake = options.fake ?? fakeAccounts(list, 'device', options.previous ?? null);
  const navigate = vi.fn<Navigation['navigate']>(() => true);
  const reset = vi.fn<Navigation['reset']>(() => true);
  const reopen = vi.fn<Navigation['reopen']>();
  const toast = vi.fn<(toast: { readonly text: string }) => void>();
  const close = vi.fn<() => void>();
  const ctx = {
    navigation: { navigate, reset, reopen },
    overlays: { showToast: toast },
    i18n: {
      translator: {
        get: () => ({ t: (key: string, ...args: string[]) => [key, ...args].join(' | ') }),
      },
    },
  } as unknown as AppContext;
  const view = options.view === undefined ? undefined : fakeView(fake, options.view);
  const model = createSwitcherModel(
    ctx,
    {
      accounts: fake,
      ...(view === undefined ? {} : { view }),
      add: '/add',
      replace: (id) => `/replace/${id}`,
      home: '/home',
      welcome: '/welcome',
    },
    { from: options.from ?? 'chip', manage: '/accounts', close },
  );
  const toasts = () => toast.mock.calls.map(([shown]) => shown.text);
  return { model, fake, view, navigate, reset, reopen, close, toasts };
}

describe('where the focus starts (05 §5.4: "the most recently used other account")', () => {
  const list = [account(1), account(2, { isActive: true }), account(3), account(4)];

  it('the account in use before this one', () => {
    expect(setup(list, { previous: idOf(4) }).model.entry()).toBe(3);
  });

  it('none kept, or the one kept was deleted, or it is the one in use: the first other one', () => {
    expect(setup(list).model.entry()).toBe(0);
    expect(setup(list, { previous: idOf(9) }).model.entry()).toBe(0);
    expect(setup(list, { previous: idOf(2) }).model.entry()).toBe(0);
    const second = [account(1, { isActive: true }), account(2), account(3)];
    expect(setup(second).model.entry()).toBe(1);
  });

  it('no other account: none from the chip (Add account takes it), the one in use from a screen', () => {
    const one = [account(1, { isActive: true })];
    expect(setup(one).model.entry()).toBe(-1);
    expect(setup(one, { from: 'screen' }).model.entry()).toBe(0);
    expect(setup([]).model.entry()).toBe(-1);
  });
});

describe('choosing an account (US-07 AC1, AC2)', () => {
  it('another one: the switch through the root (playback stops there first), a toast, Home on a new stack, closed', async () => {
    const { model, fake, reset, close, toasts } = setup([
      account(1, { isActive: true }),
      account(2, { nickname: 'Backup' }),
    ]);
    const shown: (string | null)[] = [];
    model.working.subscribe((working) => shown.push(working?.kind ?? null));
    const picked = model.pick(idOf(2));
    expect(model.working.get()).toEqual({ id: idOf(2), kind: 'use' });
    expect(await picked).toBeNull();
    expect(fake.activate).toHaveBeenCalledWith(idOf(2));
    expect(reset).toHaveBeenCalledWith('/home');
    expect(toasts()).toEqual(['accounts.toast.using | ⁨Backup⁩']);
    expect(close).toHaveBeenCalledTimes(1);
    expect(model.working.get()).toBeNull();
    expect(shown).toContain('use');
    // The root keeps the one before for the next opening.
    expect(fake.previous.get()).toBe(idOf(1));
  });

  it('a switch that failed: no Home, no toast, closed, and its AppError for the view to show', async () => {
    const fake = fakeAccounts([account(1, { isActive: true }), account(2)]);
    const error = appError('PROVIDER_UNREACHABLE', 'switch-account');
    fake.activate.mockResolvedValue({ kind: 'failed', error });
    const { model, reset, close, toasts } = setup([], { fake });
    expect(await model.pick(idOf(2))).toBe(error);
    expect(reset).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(model.working.get()).toBeNull();
  });

  it('a press while a switch runs does nothing; an unknown account does nothing', async () => {
    const fake = fakeAccounts([account(1, { isActive: true }), account(2), account(3)]);
    let done: (value: { readonly kind: 'done' }) => void = () => undefined;
    fake.activate.mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      }),
    );
    const { model, close } = setup([], { fake });
    const first = model.pick(idOf(2));
    expect(await model.pick(idOf(3))).toBeNull();
    expect(await model.pick(idOf(9))).toBeNull();
    expect(fake.activate).toHaveBeenCalledTimes(1);
    done({ kind: 'done' });
    await first;
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('the one in use: closes; from a screen (the check card), its Home opens', async () => {
    const list = [account(1, { isActive: true }), account(2)];
    const chip = setup(list);
    expect(await chip.model.pick(idOf(1))).toBeNull();
    expect(chip.close).toHaveBeenCalledTimes(1);
    expect(chip.reset).not.toHaveBeenCalled();
    expect(chip.fake.activate).not.toHaveBeenCalled();

    const screen = setup(list, { from: 'screen' });
    await screen.model.pick(idOf(1));
    expect(screen.close).toHaveBeenCalledTimes(1);
    expect(screen.reset).toHaveBeenCalledWith('/home');
    expect(screen.fake.activate).not.toHaveBeenCalled();
  });
});

describe('the actions (05 §4.4)', () => {
  it('Add account, Manage accounts… and Settings close the switcher, then open their screen', () => {
    const { model, navigate, close } = setup([account(1, { isActive: true })]);
    model.add();
    expect(close).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenLastCalledWith('/add');
    model.manage();
    expect(navigate).toHaveBeenLastCalledWith('/accounts');
    model.settings();
    expect(navigate).toHaveBeenLastCalledWith('/settings');
    expect(close).toHaveBeenCalledTimes(3);
  });
});

describe('the account chooser: two or more saved accounts (US-69; ADR-0020 §9; 05 §4.4)', () => {
  const expired = account(3, {
    status: { state: 'expired', checkedAt: 0, expiresAt: 0 },
    countdown: { band: 'expired', minutesLeft: 0 },
  });
  const three = [account(1), account(2, { isActive: true }), expired];
  const rowsOf = ({ model }: ReturnType<typeof setup>) =>
    model.rows
      .get()
      .map((row) =>
        row.kind === 'all' ? ['all', row.shown] : [row.account.nickname, row.shown, row.out],
      );

  it('the rows: All accounts, then every account in order; the view marked, one that is out said so under All accounts only', () => {
    const s = setup(three, { view: 'all' });
    expect(rowsOf(s)).toEqual([
      ['all', true],
      ['Account 1', false, false],
      ['Account 2', false, false],
      ['Account 3', false, true],
    ]);
    s.view?.view.set('one');
    expect(rowsOf(s)).toEqual([
      ['all', false],
      ['Account 1', false, false],
      ['Account 2', true, false],
      ['Account 3', false, false],
    ]);
    // Back to one saved account while it's open: the switcher's rows (AC8).
    s.fake.list.set([account(2, { isActive: true })]);
    expect(rowsOf(s)).toEqual([['Account 2', null, false]]);
  });

  it('the focus starts on All accounts with one account shown, on the account in use under All accounts (AC9)', () => {
    expect(setup(three, { view: 'one', previous: idOf(1) }).model.entry()).toBe(0);
    expect(setup(three, { view: 'all', previous: idOf(1) }).model.entry()).toBe(2);
    expect(setup(three, { view: 'all', from: 'screen' }).model.entry()).toBe(2);
    // One saved account: the switcher's rule, whatever the view kept.
    const one = [account(1, { isActive: true })];
    expect(setup(one, { view: 'all' }).model.entry()).toBe(-1);
  });

  it('the account in use under All accounts: only the view changes, kept before the toast and the section behind', async () => {
    const s = setup(three, { view: 'all' });
    let keep: () => void = () => undefined;
    s.view?.chooseAccount.mockReturnValueOnce(
      new Promise((resolve) => {
        keep = resolve;
      }),
    );
    const picked = s.model.pick(idOf(2));
    expect(s.toasts()).toEqual([]);
    expect(s.reopen).not.toHaveBeenCalled();
    // Another press waits for it.
    expect(await s.model.pickAll()).toBeNull();
    expect(await s.model.pick(idOf(1))).toBeNull();
    expect(s.view?.chooseAll).not.toHaveBeenCalled();
    keep();
    expect(await picked).toBeNull();
    expect(s.fake.activate).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual(['accounts.toast.using | \u2068Account 2\u2069']);
    expect(s.reopen).toHaveBeenCalledOnce();
    expect(s.reset).not.toHaveBeenCalled();
    expect(s.close).toHaveBeenCalledOnce();
  });

  it('All accounts: the view alone; from a screen, Home; already shown: it closes', async () => {
    const s = setup(three, { view: 'one' });
    expect(await s.model.pickAll()).toBeNull();
    expect(s.view?.chooseAll).toHaveBeenCalledOnce();
    expect(s.toasts()).toEqual(['accounts.toast.all']);
    expect(s.reopen).toHaveBeenCalledOnce();

    const screen = setup(three, { view: 'one', from: 'screen' });
    await screen.model.pickAll();
    expect(screen.reset).toHaveBeenCalledWith('/home');
    expect(screen.reopen).not.toHaveBeenCalled();

    const same = setup(three, { view: 'all' });
    await same.model.pickAll();
    expect(same.view?.chooseAll).not.toHaveBeenCalled();
    expect(same.close).toHaveBeenCalledOnce();
    expect(same.toasts()).toEqual([]);
  });

  it('another account, the expired one too: the switch through the view, its Home, shown alone', async () => {
    const s = setup(three, { view: 'all' });
    expect(await s.model.pick(idOf(3))).toBeNull();
    expect(s.view?.chooseAccount).toHaveBeenCalledExactlyOnceWith(idOf(3));
    expect(s.fake.activate).toHaveBeenCalledWith(idOf(3));
    expect(s.view?.view.get()).toBe('one');
    expect(s.reset).toHaveBeenCalledWith('/home');
    expect(s.reopen).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual(['accounts.toast.using | \u2068Account 3\u2069']);
  });

  it('a switch that failed: its error, no Home, no toast, the view kept', async () => {
    const s = setup(three, { view: 'all' });
    const error = appError('PROVIDER_UNREACHABLE', 'switch-account');
    s.fake.activate.mockResolvedValue({ kind: 'failed', error });
    expect(await s.model.pick(idOf(1))).toEqual(error);
    expect(s.view?.view.get()).toBe('all');
    expect(s.reset).not.toHaveBeenCalled();
    expect(s.toasts()).toEqual([]);
    expect(s.model.working.get()).toBeNull();
  });
});
