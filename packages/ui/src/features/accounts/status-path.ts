// An account's Status route (US-50; 03 §3.6, 05 S08: `#/accounts/:id`), apart from the feature's
// entry so the manager's lazy screen builds it without importing the entry. Its random ID only,
// never a credential (US-12 AC4).
import type { AccountId } from '@salon/core/domain';

/**
 * The route's pattern. The root registers the account form (`/accounts/new`) before the accounts
 * feature: the router takes the first route that matches.
 */
export const STATUS_PATTERN = '/accounts/:id';

/** The Status of one saved account. */
export function accountStatusPath(id: AccountId): string {
  return `/accounts/${id}`;
}
