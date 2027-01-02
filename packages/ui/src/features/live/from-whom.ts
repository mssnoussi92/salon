// Whose lists a screen shows when they are one account's under All accounts, for "From “‹nickname›”" (05
// §4.6, §4.7; US-67 AC7, US-69 AC8): Live TV's, and Movies' and Series'.
import type { AccountId } from '@salon/core/domain';
import type { AccountPages } from '../../shell/types.ts';

/**
 * Its nickname; null: several accounts', or one that the person chose. `isOwn`: the screen is the account in
 * use's; else the accounts' that take part, of which one alone may be left, and not the one in use.
 */
export function fromWhom(
  isOwn: boolean,
  view: string,
  saved: ReturnType<AccountPages['list']['get']>,
  takingPart: readonly AccountId[],
): string | null {
  const isSeveral = !isOwn && takingPart.length >= 2;
  if (view !== 'all' || saved.length < 2 || isSeveral) return null;
  const left = isOwn ? undefined : takingPart[0];
  const whose = saved.find(({ id, isActive }) => (left === undefined ? isActive : id === left));
  return whose?.nickname ?? null;
}
