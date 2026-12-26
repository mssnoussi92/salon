// Which Movies or Series the screen shows (US-69; ADR-0020 §11, §12.2; 05 §4.7): the taking-part
// accounts' (./grouped-model.ts), or the account in use's (./browse-model.ts), as with one saved
// account. Framework-free, as Live TV's (../live/live-host.ts). It follows the accounts while the
// screen is open: one that expires, or is removed, can leave one alone; the chooser itself opens the
// section again (ADR-0020 §9.8). Under All accounts with two or more saved accounts and one alone
// taking part, `from` names the account whose films or series these are, as Live TV's.
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { createBrowseModel } from './browse-model.ts';
import type { BrowseModel } from './browse-view.ts';
import type { createGroupedModel } from './grouped-model.ts';
import type { BrowseSection, BrowseShared } from './types.ts';

export interface BrowseHost extends ScreenModel {
  readonly browse: ReadableStore<BrowseModel>;
  /** The account in use's nickname for "From “‹nickname›”"; null: no line. */
  readonly from: ReadableStore<string | null>;
}

const NO_NAME: ReadableStore<string | null> = writable(null);

/** The account in use's screen shows no other account's category (§12.2): it opens as its own. */
function ownParams(shared: BrowseShared, params: RouteParams): RouteParams {
  const named = params[ACCOUNT_PARAM];
  return named === undefined || named === shared.session.active.get()?.id ? params : {};
}

/** `grouped`: ./grouped-model.ts, a chunk of its own, loaded with what the accounts have together. */
export function createBrowseHost(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  params: RouteParams,
  grouped: typeof createGroupedModel | null,
): BrowseHost {
  const lists = grouped === null ? null : (ctx.services.across?.loaded() ?? null);
  const saved = ctx.accounts;
  const together = saved?.together;

  function make(from: RouteParams): BrowseModel {
    return grouped !== null && lists !== null && together?.get() === true
      ? grouped(ctx, shared, section, lists, from)
      : createBrowseModel(ctx, shared, section, ownParams(shared, from));
  }

  const browse = writable(make(params));
  const stop = together?.subscribe((now) => {
    if (lists === null || now === (browse.get().across !== undefined)) return;
    browse.get().dispose();
    // The address named an entry's member: the account in use's screen is its section's own.
    if (!now) ctx.navigation.locate(null);
    browse.set(make({}));
  });

  return {
    browse,
    from:
      shared.view === undefined || saved === undefined
        ? NO_NAME
        : derived([browse, shared.view, saved.list], ([{ across }, view, all]) =>
            across === undefined && view === 'all' && all.length >= 2
              ? (all.find((account) => account.isActive)?.nickname ?? null)
              : null,
          ),
    // An entry of the other kind of screen is not found, so it opens on its first.
    snapshot: () => browse.get().snapshot?.(),
    restore: (place) => browse.get().restore?.(place),
    dispose() {
      stop?.();
      browse.get().dispose();
    },
  };
}
