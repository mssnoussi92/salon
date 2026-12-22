// Which Movies or Series the screen shows (US-69; ADR-0020 §11, §12.2; 05 §4.7): the taking-part
// accounts' (./grouped-model.ts), or the account in use's (./browse-model.ts), as with one saved
// account. Framework-free, as Live TV's (../live/live-host.ts). It follows the accounts while the
// screen is open: one that expires, or is removed, can leave one alone; the chooser itself opens the
// section again (ADR-0020 §9.8).
import { writable, type ReadableStore } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { createBrowseModel } from './browse-model.ts';
import type { BrowseModel } from './browse-view.ts';
import { createGroupedModel } from './grouped-model.ts';
import type { BrowseSection, BrowseShared } from './types.ts';

export interface BrowseHost extends ScreenModel {
  readonly browse: ReadableStore<BrowseModel>;
}

/** The account in use's screen shows no other account's category (§12.2): it opens as its own. */
function ownParams(shared: BrowseShared, params: RouteParams): RouteParams {
  const named = params[ACCOUNT_PARAM];
  return named === undefined || named === shared.session.active.get()?.id ? params : {};
}

export function createBrowseHost(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  params: RouteParams,
): BrowseHost {
  const lists = ctx.services.across?.loaded() ?? null;
  const together = ctx.accounts?.together;

  function make(from: RouteParams): BrowseModel {
    return lists !== null && together?.get() === true
      ? createGroupedModel(ctx, shared, section, lists, from)
      : createBrowseModel(ctx, shared, section, ownParams(shared, from));
  }

  const browse = writable(make(params));
  const stop = together?.subscribe((grouped) => {
    if (lists === null || grouped === (browse.get().across !== undefined)) return;
    browse.get().dispose();
    // The address named an entry's member: the account in use's screen is its section's own.
    if (!grouped) ctx.navigation.locate(null);
    browse.set(make({}));
  });

  return {
    browse,
    // An entry of the other kind of screen is not found, so it opens on its first.
    snapshot: () => browse.get().snapshot?.(),
    restore: (place) => browse.get().restore?.(place),
    dispose() {
      stop?.();
      browse.get().dispose();
    },
  };
}
