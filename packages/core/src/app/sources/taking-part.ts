// Which saved accounts take part in several accounts together (ADR-0020 §1.5, OD-15 item 3): the
// one rule the finder, the view and grouped Live TV read. Pure, over SessionService's views.
//
// Every saved account takes part, in the saved order (US-06), except one whose last status is
// expired, banned or disabled, or whose countdown has run out. An account whose status is
// `unknown` takes part (OD-10: try first). No per-account switch: choosing one account in the
// chooser is how to see one alone (§9).
import type { AccountId } from '../../domain/index.ts';
import { derived, type ReadableStore } from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type { AccountsView } from './types.ts';

/** Why an account takes no part (ADR-0020 §1.5), or null: it takes part, `unknown` included. */
export function outOf(view: AccountView): 'expired' | 'disabled' | null {
  const { state } = view.status;
  if (state === 'banned' || state === 'disabled') return 'disabled';
  if (state === 'expired' || view.countdown.band === 'expired') return 'expired';
  return null;
}

/** Whether the account takes part (ADR-0020 §1.5). */
const takesPart = (view: AccountView): boolean => outOf(view) === null;

/**
 * The accounts that take part: the account in use first when it takes part, then the others in
 * the order given (SessionService.accounts is in saved order).
 */
export function takingPartOf(views: readonly AccountView[]): readonly AccountId[] {
  const inUse = views.filter((view) => view.isActive && takesPart(view));
  const others = views.filter((view) => !view.isActive && takesPart(view));
  return [...inUse, ...others].map((view) => view.id);
}

/**
 * `AccountsView.together`, the one place that decides it: under All accounts the screens are those of the
 * accounts that take part, also when one alone is left and the account in use has ended. That one is then
 * left out everywhere, as it is with two left (US-69 AC5, AC8). One that takes part alone and is in use has
 * the account in use's screens. Nobody is in use for a moment during a switch: it decides nothing then.
 */
export const areTogether = (
  views: readonly AccountView[],
  takingPart: readonly AccountId[],
): boolean =>
  takingPart.length >= 2 ||
  (takingPart.length === 1 && views.some((view) => view.isActive && !takesPart(view)));

/**
 * The copies of a film or a series are one card: two accounts or more are shown together. One alone keeps
 * a card for each of its titles, HD and 4K two (US-71 AC12), whichever account is in use.
 */
export const joinsCopies = ({
  together,
  takingPart,
}: Pick<AccountsView, 'together' | 'takingPart'>): ReadableStore<boolean> =>
  derived([together, takingPart], ([are, ids]) => are && ids.length >= 2);
