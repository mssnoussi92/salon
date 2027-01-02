// The Accounts manager's model (US-06; S07, 05 §4.4, §4.15.2, §5.4): framework-free, so its rules
// are tested without a view. It shows the root's saved accounts as they are, and:
// - on opening, checks each account's status again, one at a time, the one in use first (US-06
//   AC4: CORE-11a paces each account to one check per 30 s, so coming back sends nothing new); an
//   account whose login was refused in this page isn't sent again by itself (US-55 AC4);
// - Use this account: the switch (playback stops first, US-07 AC2), then Home, which shows the new
//   account's content (05 §4.4 switcher rules); the stack behind it was the old account's;
// - Rename, then Delete (05 §4.16, asked by the view first): the account in use opens the first
//   account left in its place, and once none is left the app starts again at Welcome (§4.15.2);
// - Add account: the account form (US-02, US-04's check card), whose save makes the new account the
//   one in use; with the companion, Receive from my phone (US-05a, TV) before it; Replace
//   details…: the same form for the row's account (US-08), which keeps its nickname, place and
//   whether it is in use; Status: the row's account's Status (US-50, S08);
// - Remove all accounts (US-10, asked by the view first, remove-all.tsx): every saved login, each
//   account's cache and its session go; Welcome (05 §4.15.2);
// - Send to TV (US-05b, only with the companion): S05, with the row's account ticked from its menu.
// An action that fails resolves with its AppError and the view shows it; nothing is logged here
// (the root's services log codes only).
import type { AccountId, AppError } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';
import { isolate } from '../../i18n/bidi.ts';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import type { AccountKeeping } from '../onboarding/types.ts';
import { accountStatusPath } from './status-path.ts';
import type { AccountsDeps, ManagedAccount, SavedAccounts } from './types.ts';

/** No companion: neither Receive from my phone nor Send to TV shows. */
const NEVER: ReadableStore<boolean> = writable(false);

/**
 * An action running: on one account (its row says so), or Remove all accounts (its button says
 * so). The other actions wait.
 */
export type Working =
  | { readonly id: AccountId; readonly kind: 'use' | 'remove' }
  | { readonly id: null; readonly kind: 'remove-all' };

export interface AccountsModel extends ScreenModel {
  /** Every saved account, in the user's order (05 §4.4). */
  readonly accounts: ReadableStore<readonly ManagedAccount[]>;
  readonly keeping: AccountKeeping;
  readonly working: ReadableStore<Working | null>;
  /**
   * Use this account. Done: a toast says so and Home opens; null. Otherwise its AppError (op
   * `switch-account`), and the account in use before is in use again where it could open.
   */
  use(id: AccountId): Promise<AppError | null>;
  /** Rename (US-06 AC3): null when done, with a toast; else its AppError (op `rename-account`). */
  rename(id: AccountId, nickname: string): Promise<AppError | null>;
  /**
   * Delete, once the view has asked (US-06 AC3): its library stays. The last one: Welcome. The one
   * in use: the first account left opens; null, or that switch's AppError when it didn't open.
   * A deletion that failed: its AppError (op `remove-account`).
   */
  remove(id: AccountId): Promise<AppError | null>;
  /**
   * Remove all accounts, once the view has asked (US-10): Welcome, with a toast; null. A removal
   * that failed: its AppError (op `remove-all-accounts`), and the accounts still listed.
   */
  removeAll(): Promise<AppError | null>;
  /** Add account: the account form. */
  add(): void;
  /** **Receive from my phone** shows, where a device receives (with the companion; US-05a). */
  readonly receiving: ReadableStore<boolean>;
  /** Receive from my phone (S04); Keep comes back here. */
  receive(): void;
  /** Replace details… (US-08): the form's replace mode for the account; the row stays its own. */
  replace(id: AccountId): void;
  /** Status (US-50): the account's Status screen (S08), on top; Back comes back to the row. */
  status(id: AccountId): void;
  /**
   * Send to TV is offered (US-05b; 05 §4.4): a companion that offers the handoff answered, and the
   * browser keeps the accounts. False otherwise: nothing of it shows.
   */
  readonly canSend: ReadableStore<boolean>;
  /** Send to TV (S05) on top; from an account's menu, that account ticked. */
  send(id?: AccountId): void;
  /** ‹ Back (05 P4): the previous screen. */
  back(): void;
}

/**
 * Use this account (US-07 AC1–AC2), the manager's and the account switcher's: the root's switch
 * (CORE-11a's `activate`: playback stops and its connection is released first), then a toast and
 * Home on a new stack, the new account's catalogue on it; the stack behind was the old account's.
 * `stays()`: false once the screen that asked was left, which then lands nowhere. Resolves with the
 * switch's AppError (op `switch-account`) when the account didn't open, else null.
 */
export async function switchAccount(
  ctx: AppContext,
  deps: { readonly accounts: Pick<SavedAccounts, 'activate'>; readonly home: string },
  account: ManagedAccount,
  stays: () => boolean = () => true,
): Promise<AppError | null> {
  const result = await deps.accounts.activate(account.id);
  if (result.kind === 'failed') return result.error;
  if (!stays()) return null;
  const { t } = ctx.i18n.translator.get();
  void ctx.overlays.showToast({ text: t('accounts.toast.using', isolate(account.nickname)) });
  ctx.navigation.reset(deps.home);
  return null;
}

/**
 * Remove all accounts from this device (US-10), once asked (remove-all.tsx): the root's removal
 * (CORE-11a's `removeAll`: playback stops, every account's cache is cleared and its session closed,
 * every saved login and record goes; the library stays), then a toast and Welcome on a new stack
 * (05 §4.15.2). The manager's, and Settings → Data and privacy's (US-53). Resolves with the
 * AppError (op `remove-all-accounts`) when it failed, else null.
 */
export async function removeAllAccounts(
  ctx: AppContext,
  deps: {
    readonly accounts: Pick<SavedAccounts, 'removeAll'>;
    readonly welcome: AccountsDeps['welcome'];
  },
): Promise<AppError | null> {
  const result = await deps.accounts.removeAll();
  if (result.kind === 'failed') return result.error;
  const { t } = ctx.i18n.translator.get();
  void ctx.overlays.showToast({ text: t('accounts.toast.cleared') });
  ctx.navigation.reset(deps.welcome);
  return null;
}

/** The order of the checks on opening: the account in use first, then the others in order. */
function checkOrder(list: readonly ManagedAccount[]): AccountId[] {
  const refused = (account: ManagedAccount): boolean => account.checkError?.code === 'AUTH_REFUSED';
  const inUse = list.filter((account) => account.isActive && !refused(account));
  const others = list.filter((account) => !account.isActive && !refused(account));
  return [...inUse, ...others].map((account) => account.id);
}

export function createAccountsModel(ctx: AppContext, deps: AccountsDeps): AccountsModel {
  const { accounts } = deps;
  const working = writable<Working | null>(null);
  const words = () => ctx.i18n.translator.get();
  const toast = (text: string): void => void ctx.overlays.showToast({ text });
  const find = (id: AccountId): ManagedAccount | undefined =>
    accounts.list.get().find((account) => account.id === id);
  let disposed = false;

  // US-06 AC4: one check at a time, so twenty accounts never send twenty requests at once.
  void (async () => {
    for (const id of checkOrder(accounts.list.get())) {
      if (disposed) return;
      if (find(id) !== undefined) await accounts.refresh(id);
    }
  })();

  /** Runs one action at a time; a second press while one runs does nothing. */
  async function run<T>(doing: Working, act: () => Promise<T>) {
    working.set(doing);
    try {
      return await act();
    } finally {
      working.set(null);
    }
  }

  return {
    accounts: accounts.list,
    keeping: accounts.keeping,
    working,

    async use(id) {
      const account = find(id);
      if (account === undefined || account.isActive || working.get() !== null) return null;
      return run({ id, kind: 'use' }, () => switchAccount(ctx, deps, account, () => !disposed));
    },

    async rename(id, nickname) {
      if (find(id) === undefined) return null;
      const result = await accounts.rename(id, nickname);
      if (result.kind === 'failed') return result.error;
      toast(words().t('accounts.toast.renamed'));
      return null;
    },

    async remove(id) {
      const account = find(id);
      if (account === undefined || working.get() !== null) return null;
      const result = await run({ id, kind: 'remove' }, () => accounts.remove(id));
      if (result.kind === 'failed') return result.error;
      const name = isolate(account.nickname);
      const { t } = words();
      if (result.left === 0) {
        // 05 §4.15.2 "Accounts, all removed: Goes to Welcome (S01)", a new stack (03 §3.6).
        toast(t('accounts.toast.deleted', name));
        ctx.navigation.reset(deps.welcome);
        return null;
      }
      const next = account.isActive ? accounts.list.get().find((each) => each.isActive) : undefined;
      toast(
        next === undefined
          ? t('accounts.toast.deleted', name)
          : t('accounts.toast.deleted.using', name, isolate(next.nickname)),
      );
      return result.openFailed ?? null;
    },

    async removeAll() {
      if (working.get() !== null || accounts.list.get().length === 0) return null;
      return run({ id: null, kind: 'remove-all' }, () => removeAllAccounts(ctx, deps));
    },

    add() {
      ctx.navigation.navigate(deps.add);
    },

    receiving: deps.receive?.available ?? NEVER,

    receive() {
      if (deps.receive !== undefined) ctx.navigation.navigate(deps.receive.path);
    },

    replace(id) {
      if (find(id) === undefined || working.get() !== null) return;
      ctx.navigation.navigate(deps.replace(id));
    },

    status(id) {
      if (find(id) === undefined || working.get() !== null) return;
      ctx.navigation.navigate(accountStatusPath(id));
    },

    canSend: deps.send?.shown ?? NEVER,

    send(id) {
      const { send } = deps;
      if (send === undefined || !send.shown.get() || working.get() !== null) return;
      ctx.navigation.navigate(send.path(id));
    },

    back() {
      ctx.navigation.back();
    },

    dispose() {
      disposed = true;
    },
  };
}
