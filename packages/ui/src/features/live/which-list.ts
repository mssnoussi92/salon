// Which Live TV there is for the saved accounts (US-67, US-72; ADR-0020 §4.1; ADR-0024): one rule, for the
// section (./live-host.ts) and for the player, which finds the list of a channel that was resumed
// (../player/find-list.ts).
import type { GroupedLists, LiveAccounts, SalonLive } from './types.ts';

/** What the accounts gave; each null while it isn't there. */
export interface ListsThere {
  readonly accounts: LiveAccounts | undefined;
  readonly lists: GroupedLists | null;
  readonly salon: SalonLive | null;
}

/** Every taking-part account's categories together. */
export const isGrouped = ({ accounts, lists }: Omit<ListsThere, 'salon'>): boolean =>
  lists !== null && accounts?.grouped.get() === true;

/**
 * Whether Salon's own can be here. Not while "Live TV from every account" is off under All accounts:
 * the household asked for one account's Live TV then, whose list is its provider's.
 */
export const hasSalon = (there: ListsThere): boolean =>
  there.salon !== null &&
  there.lists !== null &&
  there.accounts !== undefined &&
  (isGrouped(there) ||
    there.accounts.view.view.get() === 'one' ||
    there.accounts.view.takingPart.get().length < 2);
