// Which Live TV the screen shows (US-67; ADR-0020 §4.1, §12.2; 05 §4.6): every taking-part
// account's together (./grouped-model.ts), or the account in use's (./live-model.ts). Framework-
// free. It follows `LiveAccounts.grouped` while the screen is open: an account that expires, or the
// setting, changes the model in place; the chooser opens the section again by itself (US-69).
// Under All accounts with two or more saved accounts and Live TV not grouped (the setting off, or
// one account only taking part), `from` names the account whose channels these are.
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { createGroupedModel, type GroupedModel } from './grouped-model.ts';
import { createLiveModel, type LiveModel } from './live-model.ts';
import type { LiveShared } from './types.ts';

type LiveNow =
  | { readonly s: 'grouped'; readonly model: GroupedModel }
  | { readonly s: 'one'; readonly model: LiveModel };

export interface LiveHost extends ScreenModel {
  readonly live: ReadableStore<LiveNow>;
  /** The account in use's nickname for "From “‹nickname›”"; null: no line. */
  readonly from: ReadableStore<string | null>;
}

/** A look of the screen, the TV's or the page's (./views.ts), over either model. */
export type LiveLook = ComponentType<{ readonly host: LiveHost }>;

const NO_NAME: ReadableStore<string | null> = writable(null);

/** The account in use's screen shows no other account's category (§12.2): it opens as its own. */
function ownParams(shared: LiveShared, params: RouteParams): RouteParams {
  const named = params[ACCOUNT_PARAM];
  return named === undefined || named === shared.session.active.get()?.id ? params : {};
}

export function createLiveHost(ctx: AppContext, shared: LiveShared, params: RouteParams): LiveHost {
  const { accounts, lists } = shared;
  const saved = ctx.accounts;

  function make(from: RouteParams): LiveNow {
    return lists !== null && accounts?.grouped.get() === true
      ? { s: 'grouped', model: createGroupedModel(ctx, shared, lists, from) }
      : { s: 'one', model: createLiveModel(ctx, shared, ownParams(shared, from)) };
  }

  const live = writable(make(params));
  const stop = accounts?.grouped.subscribe((grouped) => {
    if (lists === null || grouped === (live.get().s === 'grouped')) return;
    live.get().model.dispose();
    live.set(make({}));
  });

  return {
    live,
    from:
      accounts === undefined || saved === undefined
        ? NO_NAME
        : derived([live, accounts.view.view, saved.list], ([{ s }, view, all]) =>
            s === 'one' && view === 'all' && all.length >= 2
              ? (all.find((account) => account.isActive)?.nickname ?? null)
              : null,
          ),
    // An entry or a channel of the other kind of Live TV is not found, so it opens on its first.
    snapshot: () => live.get().model.snapshot?.(),
    restore: (place) => live.get().model.restore?.(place),
    dispose() {
      stop?.();
      live.get().model.dispose();
    },
  };
}
