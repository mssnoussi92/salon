// Whether a saved account has something to watch (US-51 AC2; 05 §4.14.2): what Switch account needs
// to be offered, in the switcher's opener, the expiry banner and Status. In a file of its own: the
// opener is in the first download, the other two are not (CHORE-SIZE-17).
import type { ManagedAccount } from './types.ts';

/** An account a switch would open on something to watch: Active, and not refused in this page. */
export function usable(account: ManagedAccount): boolean {
  return (
    account.status.state === 'active' &&
    account.countdown.band !== 'expired' &&
    account.checkError?.code !== 'AUTH_REFUSED'
  );
}
