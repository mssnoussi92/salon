// Routes that name a saved account other than the one in use (US-69; ADR-0020 §12.2; 03 §3.6):
// `#/movie/:id?acc=‹AccountId›`, `#/show/:id?acc=…`, `#/play/:kind/:id?acc=…` and a category's
// `#/live/c/:catId?acc=…`. An AccountId is random: never a nickname, a host or a credential. No
// `acc`: the account in use. In the first download, with the launchers and openers that write it.
// And how a route waits for what the accounts have together (US-69b), beside its screen's chunk.
import { sectionDef } from './header/sections.ts';
import type { RouteMatch } from './router.ts';
import type { AccountPages, RouteDef } from './types.ts';

/** The query parameter a route names its account with. */
export const ACCOUNT_PARAM = 'acc';

/** `path` for an item of `account`; without `acc` when that is the account in use, or not known. */
export function accountPath(
  path: string,
  account: string | undefined,
  inUse: string | undefined,
): string {
  if (account === undefined || inUse === undefined || account === inUse) return path;
  return `${path}?${ACCOUNT_PARAM}=${encodeURIComponent(account)}`;
}

/**
 * Where a route naming an account opens instead (ADR-0020 §12.2); null: where it says.
 * - An account no longer saved: Home, as a reload of a removed account's screen would.
 * - A category of another account while the screens show one account alone: the section's own
 *   screen, as that account shows it, since its rail can't show another account's category. A
 *   film, a series or the player still reads the account, which the page names.
 */
export function accountRedirect(
  accounts: AccountPages | undefined,
  match: Pick<RouteMatch, 'route' | 'params'>,
): string | null {
  const id = match.params[ACCOUNT_PARAM];
  if (id === undefined || accounts === undefined) return null;
  const account = accounts.list.get().find((each) => each.id === id);
  if (account === undefined) return sectionDef('home').path;
  const { section } = match.route;
  if (section === undefined || account.isActive || accounts.together.get()) return null;
  return sectionDef(section).path;
}

/**
 * The load of a screen that shows more than the account in use (US-69b): beside its chunk, it waits
 * for what the accounts have together (`AppServices.across`), so its model reads them at once, and
 * loads again once there is more to wait for (a second account saved, a chunk that didn't load).
 * With one saved account it waits for nothing.
 */
export const acrossAccounts = (
  load: RouteDef['load'],
): Required<Pick<RouteDef, 'load' | 'stale'>> => ({
  load: (ctx) => Promise.all([load(ctx), ctx.services.across?.load()]).then(([screen]) => screen),
  stale: (ctx) => ctx.services.across?.missing() === true,
});
