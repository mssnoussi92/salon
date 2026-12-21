// The account switcher's model (US-07; S06, 05 §4.4, §5.4, §5.9; OD-11): framework-free, so its
// rules are tested without a view. One per opening: it shows the root's saved accounts as they are
// (no check on opening: the statuses are the last ones, and the Accounts manager checks them), and
// - the focus starts on "the most recently used other account" (05 §5.4): the one in use before
//   this one, else the first other one; with none, on Add account from the chip, or on the one in
//   use from a screen's Switch account (choosing it there goes back to its Home);
// - choosing another account switches to it (CORE-11a's `activate` through the root: playback
//   stops first, US-07 AC2), then Home on a new stack with that account's catalogue, library,
//   favourites, content languages and resume points, and a toast; a switch that fails closes the
//   switcher and resolves with its AppError, which the view shows;
// With two or more saved accounts it is the account chooser (US-69; ADR-0020 §9; OD-15), the same
// list with **All accounts** first, over CORE-19e's view:
// - the view shown is marked, and under All accounts an account that is out (expired, disabled);
// - the focus starts on All accounts when one account is shown, else on the account in use, so
//   both are Up, Up, OK, OK (AC9);
// - an account not in use: the switch, then the view shows it alone; the account in use, or All
//   accounts: only the view changes, nothing stops, and the section behind opens again as on a
//   first visit (AC10; from a screen's Switch account, Home). A view the device couldn't keep goes
//   back, and says so.
// - Add account opens the account form (US-02, US-04's card), Manage accounts… the Accounts
//   manager (US-06), and on the phone Settings (05 §4.4 phone sheet).
// Nothing here assumes one account (OD-11 item 3). Nothing is logged (the root logs codes only).
import { toAppError, type AccountId, type AppError } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { isolate } from '../../i18n/bidi.ts';
import { sectionDef } from '../../shell/header/sections.ts';
import type { AppContext, SwitcherOpening } from '../../shell/types.ts';
import { switchAccount, type Working } from './accounts-model.ts';
import { several } from './chooser.ts';
import type { AccountChange, AccountsDeps, ChooserView, ManagedAccount } from './types.ts';

/** One row: All accounts (the chooser's first), or a saved account. */
export type SwitcherRow =
  | { readonly kind: 'all'; readonly shown: boolean }
  | {
      readonly kind: 'account';
      readonly account: ManagedAccount;
      /** The chooser's: whether the view shows this account alone; null with one saved account. */
      readonly shown: boolean | null;
      /** Under All accounts, it takes no part: expired, disabled, its countdown over (AC5). */
      readonly out: boolean;
    };

export interface SwitcherModel {
  /** With two or more saved accounts All accounts, then every account in the user's order (05 §4.4). */
  readonly rows: ReadableStore<readonly SwitcherRow[]>;
  /** The switch running: its row says "Switching…", and another press waits for it. */
  readonly working: ReadableStore<Working | null>;
  readonly from: SwitcherOpening['from'];
  /** The row the focus starts on (05 §5.4); -1: none, Add account takes it. */
  entry(): number;
  /**
   * OK, a click or a tap on a row. Another account: the switch, then its Home; null, or the
   * switch's AppError (op `switch-account`) once the switcher has closed. The account in use:
   * the switcher closes (from a screen, its Home opens); under All accounts, the view shows it
   * alone. A press while a switch runs does nothing.
   */
  pick(id: AccountId): Promise<AppError | null>;
  /** The All accounts row: the view shows every account together; null, or op `save-settings`. */
  pickAll(): Promise<AppError | null>;
  add(): void;
  manage(): void;
  /** The phone's sheet only (05 §4.4). */
  settings(): void;
}

export interface SwitcherOptions {
  readonly from: SwitcherOpening['from'];
  /** The Accounts manager's route (`ACCOUNTS_PATH`). */
  readonly manage: string;
  /** Closes the switcher's dialog. */
  readonly close: () => void;
}

/** Where the focus starts (05 §5.4): the account in use before, else the first other one. */
function entryIndex(
  list: readonly ManagedAccount[],
  previous: AccountId | null,
  from: SwitcherOpening['from'],
): number {
  const before = list.findIndex((account) => account.id === previous && !account.isActive);
  if (before >= 0) return before;
  const other = list.findIndex((account) => !account.isActive);
  if (other >= 0 || from === 'chip') return other;
  return list.findIndex((account) => account.isActive);
}

/** With one saved account: the row as it always was. */
const plainRow = (account: ManagedAccount): SwitcherRow => ({
  kind: 'account',
  account,
  shown: null,
  out: false,
});

export function createSwitcherModel(
  ctx: AppContext,
  deps: AccountsDeps,
  options: SwitcherOptions,
): SwitcherModel {
  const { accounts, view } = deps;
  const { from, close } = options;
  const working = writable<Working | null>(null);
  /** A view being kept on the device: another press waits for it, as for a switch. */
  let changing = false;
  const rows =
    view === undefined
      ? derived([accounts.list], ([list]) => list.map(plainRow))
      : derived([accounts.list, view.view, view.takingPart], ([list, shown, taking]) => {
          if (list.length < 2) return list.map(plainRow);
          const all = shown === 'all';
          const each = list.map((account): SwitcherRow => ({
            kind: 'account',
            account,
            shown: !all && account.isActive,
            out: all && !taking.includes(account.id),
          }));
          return [{ kind: 'all', shown: all } satisfies SwitcherRow, ...each];
        });
  const find = (id: AccountId): ManagedAccount | undefined =>
    accounts.list.get().find((account) => account.id === id);
  /** Closes the switcher, then opens `path` on top (the account form, the manager, Settings). */
  const open = (path: string): void => {
    close();
    ctx.navigation.navigate(path);
  };

  /** The view shown already: the switcher closes, and from a screen Home opens. */
  const stay = (): null => {
    close();
    if (from === 'screen') ctx.navigation.reset(deps.home);
    return null;
  };

  /** Only the view changes (AC2): kept on the device, then the section behind opens again. */
  async function change(keep: () => Promise<void>, toast: string): Promise<AppError | null> {
    changing = true;
    try {
      await keep();
    } catch (caught) {
      close();
      return toAppError(caught, 'save-settings');
    } finally {
      changing = false;
    }
    void ctx.overlays.showToast({ text: toast });
    // Both open their screen with the switcher over the one that goes, which closes it.
    if (from === 'screen') ctx.navigation.reset(deps.home);
    else ctx.navigation.reopen();
    close();
    return null;
  }

  /**
   * The chooser's switch (ADR-0020 §9.3): the account in use changes, then the view shows it alone.
   * A view the device couldn't keep leaves the switch made: its Home opens, then the error says so.
   */
  async function choose(chooser: ChooserView, account: ManagedAccount): Promise<AppError | null> {
    let unkept: AppError | null = null;
    const activate = async (id: AccountId): Promise<AccountChange> => {
      try {
        await chooser.chooseAccount(id);
      } catch (caught) {
        const error = toAppError(caught, 'switch-account');
        if (error.op !== 'save-settings') return { kind: 'failed', error };
        unkept = error;
      }
      return { kind: 'done' };
    };
    const error = await switchAccount(ctx, { accounts: { activate }, home: deps.home }, account);
    return error ?? unkept;
  }

  return {
    rows,
    working,
    from,

    entry() {
      const list = accounts.list.get();
      if (view === undefined || !several(deps)) {
        return entryIndex(list, accounts.previous.get(), from);
      }
      // All accounts is the first row: an account's is one further than in the list.
      return view.view.get() === 'one' ? 0 : list.findIndex((account) => account.isActive) + 1;
    },

    async pick(id) {
      const account = find(id);
      if (account === undefined || working.get() !== null || changing) return null;
      const chooser = several(deps) ? view : undefined;
      if (account.isActive) {
        if (chooser === undefined || chooser.view.get() === 'one') return stay();
        const { t } = ctx.i18n.translator.get();
        const toast = t('accounts.toast.using', isolate(account.nickname));
        return change(() => chooser.chooseAccount(id), toast);
      }
      working.set({ id, kind: 'use' });
      let error: AppError | null;
      try {
        // Done: Home's new stack closes the switcher with the screen under it.
        error =
          chooser === undefined
            ? await switchAccount(ctx, deps, account)
            : await choose(chooser, account);
      } finally {
        working.set(null);
      }
      close();
      return error;
    },

    async pickAll() {
      if (view === undefined || working.get() !== null || changing) return null;
      if (view.view.get() === 'all') return stay();
      const { t } = ctx.i18n.translator.get();
      return change(() => view.chooseAll(), t('accounts.toast.all'));
    },

    add: () => open(deps.add),
    manage: () => open(options.manage),
    settings: () => open(sectionDef('settings').path),
  };
}
