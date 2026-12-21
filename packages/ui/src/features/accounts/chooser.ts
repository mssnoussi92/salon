// The accounts' view as the header names it (US-69 AC1, AC6; ADR-0020 §9.2, §9.6; 05 §4.4), over
// the saved accounts and CORE-19e's view. In the first download: the chip is at first paint. The
// chooser itself is the switcher's lazy chunk.
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { HeaderAccountsView } from '../../shell/types.ts';
import type { AccountsDeps } from './types.ts';

/** Two or more saved accounts, and a view to show them by: the switcher is the chooser. */
export const several = (deps: Pick<AccountsDeps, 'accounts' | 'view'>): boolean =>
  deps.view !== undefined && deps.accounts.list.get().length >= 2;

const sameExpiry = (a: HeaderAccountsView['expiry'], b: HeaderAccountsView['expiry']): boolean =>
  a === null || b === null
    ? a === b
    : a.nickname === b.nickname &&
      a.countdown.band === b.countdown.band &&
      a.countdown.minutesLeft === b.countdown.minutesLeft;

const same = (a: HeaderAccountsView | null, b: HeaderAccountsView | null): boolean =>
  a === null || b === null ? a === b : a.view === b.view && sameExpiry(a.expiry, b.expiry);

/**
 * What the header's chip names with two or more saved accounts (`HeaderAccount.several`), and under
 * All accounts the taking-part account that expires soonest within 7 days; null with one saved
 * account, or without a view (the browser keeps nothing).
 */
export function headerAccountsView(
  deps: Pick<AccountsDeps, 'accounts' | 'view'>,
): ReadableStore<HeaderAccountsView | null> {
  const { accounts, view } = deps;
  if (view === undefined) return writable(null);
  return derived(
    [accounts.list, view.view, view.expiry],
    ([list, shown, { chip }]): HeaderAccountsView | null => {
      if (list.length < 2) return null;
      if (shown === 'one' || chip === null) return { view: shown, expiry: null };
      const { accountId, countdown } = chip;
      const nickname = list.find((each) => each.id === accountId)?.nickname;
      return {
        view: shown,
        expiry: nickname === undefined ? null : { nickname, countdown },
      };
    },
    same,
  );
}
