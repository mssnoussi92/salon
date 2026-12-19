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
// - Add account opens the account form (US-02, US-04's card), Manage accounts… the Accounts
//   manager (US-06), and on the phone Settings (05 §4.4 phone sheet).
// Nothing here assumes one account (OD-11 item 3). Nothing is logged (the root logs codes only).
import type { AccountId, AppError } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { sectionDef } from '../../shell/header/sections.ts';
import type { AppContext, SwitcherOpening } from '../../shell/types.ts';
import { switchAccount, type Working } from './accounts-model.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

export interface SwitcherModel {
  /** Every saved account, in the user's order (05 §4.4). */
  readonly accounts: ReadableStore<readonly ManagedAccount[]>;
  /** The switch running: its row says "Switching…", and another press waits for it. */
  readonly working: ReadableStore<Working | null>;
  readonly from: SwitcherOpening['from'];
  /** The row the focus starts on (05 §5.4); -1: none, Add account takes it. */
  entry(): number;
  /**
   * OK, a click or a tap on a row. Another account: the switch, then its Home; null, or the
   * switch's AppError (op `switch-account`) once the switcher has closed. The account in use:
   * the switcher closes (from a screen, its Home opens). A press while a switch runs does nothing.
   */
  pick(id: AccountId): Promise<AppError | null>;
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

export function createSwitcherModel(
  ctx: AppContext,
  deps: AccountsDeps,
  options: SwitcherOptions,
): SwitcherModel {
  const { accounts } = deps;
  const { from, close } = options;
  const working = writable<Working | null>(null);
  const find = (id: AccountId): ManagedAccount | undefined =>
    accounts.list.get().find((account) => account.id === id);
  /** Closes the switcher, then opens `path` on top (the account form, the manager, Settings). */
  const open = (path: string): void => {
    close();
    ctx.navigation.navigate(path);
  };

  return {
    accounts: accounts.list,
    working,
    from,

    entry: () => entryIndex(accounts.list.get(), accounts.previous.get(), from),

    async pick(id) {
      const account = find(id);
      if (account === undefined || working.get() !== null) return null;
      if (account.isActive) {
        close();
        if (from === 'screen') ctx.navigation.reset(deps.home);
        return null;
      }
      working.set({ id, kind: 'use' });
      let error: AppError | null;
      try {
        // Done: Home's new stack closes the switcher with the screen under it.
        error = await switchAccount(ctx, deps, account);
      } finally {
        working.set(null);
      }
      close();
      return error;
    },

    add: () => open(deps.add),
    manage: () => open(options.manage),
    settings: () => open(sectionDef('settings').path),
  };
}
