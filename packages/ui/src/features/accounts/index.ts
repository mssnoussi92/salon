// The Accounts manager (US-06; S07 at `#/accounts`, 03 §3.6; 05 §4.4; OD-11) and the account
// switcher (US-07; S06): every account saved on this device. The manager lists them one row each,
// to use, rename or delete, and Add account; the switcher, which the header's account chip and a
// screen's Switch account open, lists the same rows for a one-press switch, then Add account and
// Manage accounts…. Both views are lazy chunks (04 B7): this entry stays in the first download and
// holds the route and the switcher's opener. Settings → Accounts (05 §4.12) opens the manager too.
// The row's menu (05 §4.4) adds US-08's "Replace details…" (`/accounts/:id/replace`) and US-50's
// "Status": an account's Status (S08) at `/accounts/:id`, a lazy chunk too, which an error about
// the account in use opens as well (Check account, through `AppContext.statusActive`); US-51b's
// panels offer Switch account through `AppContext.switcher`. The expiry line at the top of Home
// (US-09) reads the same saved accounts and comes with Home's chunk (CHORE-SIZE-17): this entry keeps
// the one that was made.
// OD-11 item 2's dashboard over every account would read them too: nothing here assumes one.
// With two or more saved accounts the switcher is the account chooser (US-69; ADR-0020 §9; OD-15):
// All accounts or one, kept on the device, which the header's chip names (`headerAccountsView`).
import { derived } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import type { AccountSwitcher, FeatureModule } from '../../shell/types.ts';
import { STATUS_PATTERN } from './status-path.ts';
import type { AccountsDeps } from './types.ts';
import { usable } from './usable.ts';

export { accountStatusPath } from './status-path.ts';
/** The header chip's view with two or more saved accounts (US-69), for `HeaderAccount.several`. */
export { headerAccountsView } from './chooser.ts';

export type {
  AccountChange,
  AccountRemoval,
  AccountsDeps,
  ChooserView,
  ManagedAccount,
  SavedAccounts,
  SendToTvEntry,
} from './types.ts';

/** The Accounts manager's route (03 §3.6: `#/accounts`). */
export const ACCOUNTS_PATH = '/accounts';

export function accountsFeature(deps: AccountsDeps): FeatureModule {
  return {
    id: 'accounts',
    routes: [
      {
        pattern: ACCOUNTS_PATH,
        stage: { tableTop: 376 },
        touchLight: 'section',
        load: () => import('./accounts-screen.tsx').then((m) => m.accountsScreen(deps)),
      },
      {
        pattern: STATUS_PATTERN,
        touchLight: 'section',
        load: () => import('./status-screen.tsx').then((m) => m.statusScreen(deps)),
      },
    ],
  };
}

/** The expiry line for Home (`HomeDeps.expiry`), whose chunk has the line. */
export interface ExpiryLineSlot {
  /** Made as Home first opens, once, so what Not now hid stays hidden for the page's life. */
  readonly view: (lineOf: (deps: AccountsDeps, manager: string) => ComponentType) => ComponentType;
}

/**
 * The expiry line (US-09 AC4, US-07 AC3) at the top of Home. Its Switch account opens the switcher, or
 * this manager where the shell has none.
 */
export function expiryLine(deps: AccountsDeps): ExpiryLineSlot {
  let made: ComponentType | undefined;
  return {
    view(lineOf) {
      made ??= lineOf(deps, ACCOUNTS_PATH);
      return made;
    },
  };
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
