// The Accounts manager (US-06; S07 at `#/accounts`, 03 §3.6; 05 §4.4; OD-11) and the account
// switcher (US-07; S06): every account saved on this device. The manager lists them one row each,
// to use, rename or delete, and Add account; the switcher, which the header's account chip and a
// screen's Switch account open, lists the same rows for a one-press switch, then Add account and
// Manage accounts…. Both views are lazy chunks (04 B7): this entry stays in the first download and
// holds the route and the switcher's opener. Settings → Accounts (05 §4.12) opens the manager too.
// Seams for the items after them, which add to the row's menu (05 §4.4) without changing the list:
// US-08 "Replace details…" (`/accounts/:id/replace`), US-50 "Status" (S08); US-09's expiry banner
// and US-51b's panels would offer Switch account through `AppContext.switcher`. OD-11 item 2's
// dashboard over every account would read the same saved accounts: nothing here assumes one.
import { derived } from '@salon/core/ports';
import type { AccountSwitcher, FeatureModule } from '../../shell/types.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

export type {
  AccountChange,
  AccountRemoval,
  AccountsDeps,
  ManagedAccount,
  SavedAccounts,
} from './types.ts';

/** The Accounts manager's route (03 §3.6: `#/accounts`). */
export const ACCOUNTS_PATH = '/accounts';

export function accountsFeature(deps: AccountsDeps): FeatureModule {
  return {
    id: 'accounts',
    routes: [
      {
        pattern: ACCOUNTS_PATH,
        load: () => import('./accounts-screen.tsx').then((m) => m.accountsScreen(deps)),
      },
    ],
  };
}

/** An account a switch would open on something to watch: Active, and not refused in this page. */
function usable(account: ManagedAccount): boolean {
  return (
    account.status.state === 'active' &&
    account.countdown.band !== 'expired' &&
    account.checkError?.code !== 'AUTH_REFUSED'
  );
}

type SwitcherView = typeof import('./switcher.tsx');

/**
 * The account switcher (US-07) over the same saved accounts as the manager; the root hands it to
 * the shell (`ShellOptions.switcher`). Its view loads on the first opening; if that chunk can't
 * load, the Accounts manager opens instead, which lists the same accounts.
 */
export function accountSwitcher(deps: AccountsDeps): AccountSwitcher {
  let view: Promise<SwitcherView> | null = null;
  const load = (): Promise<SwitcherView> => {
    if (view === null) view = import('./switcher.tsx');
    return view;
  };
  return {
    canSwitch: derived([deps.accounts.list], ([list]) => list.some(usable)),
    open(ctx, opening) {
      void load().then(
        (m) => m.openSwitcher(ctx, deps, opening, ACCOUNTS_PATH),
        () => {
          view = null;
          opening.onClose?.();
          ctx.navigation.navigate(ACCOUNTS_PATH);
        },
      );
    },
  };
}
