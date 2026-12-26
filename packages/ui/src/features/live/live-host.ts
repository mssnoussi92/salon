// Which Live TV the screen shows (US-67, US-72; ADR-0020 §4.1, §12.2; ADR-0024; 05 §4.6): Salon's own
// categories (./salon-model.ts), every taking-part account's together (./grouped-model.ts), or the
// account in use's (./live-model.ts). Framework-free. It follows `LiveAccounts` while the screen is open:
// an account that expires, or the setting, changes the model in place; the chooser opens the section
// again by itself (US-69).
// - Salon's own open first, unless the household chose otherwise. The providers' list is one step away and has a way back; which one was chosen
//   holds for the session, and each keeps its place.
// - Under All accounts with two or more saved accounts and Live TV not grouped (the setting off, or
//   one account only taking part), `from` names the account whose channels these are.
import type { Category } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { createGroupedModel, type GroupedModel } from './grouped-model.ts';
import type { RailEntry } from './grouped-rail.ts';
import { createLiveModel, type LiveModel } from './live-model.ts';
import type { LiveEntry, LiveTv, OtherList } from './live-view.ts';
import type { HostShared } from './salon-part.ts';
import type { LiveVisit } from './types.ts';

/** Which list it is. */
interface Which {
  readonly list: string;
  /** Another `key` is another screen: the same list too, when everybody is asked anew. */
  readonly key: string;
}

/** Salon's own have the grouped lists' shape. */
type LiveNow = Which &
  (
    | { readonly s: 'grouped'; readonly model: GroupedModel }
    | { readonly s: 'one'; readonly model: LiveModel }
  );

export interface LiveHost extends ScreenModel {
  readonly live: ReadableStore<LiveNow>;
  /** The account in use's nickname for "From “‹nickname›”"; null: no line. */
  readonly from: ReadableStore<string | null>;
}

const NO_NAME: ReadableStore<string | null> = writable(null);

/** The first row of the providers' list, in the shape of each model's entries. */
const WAY_BACK: RailEntry & Category & Required<Pick<LiveEntry, 'salon'>> = {
  id: ':salon',
  name: '',
  group: null,
  kind: 'live',
  order: -2,
  adult: false,
  langTags: [],
  salon: { name: (t) => t('live.salon.to.salon'), isWay: true },
};

/** The account in use's screen shows no other account's category (§12.2): it opens as its own. */
function ownParams(shared: HostShared, params: RouteParams): RouteParams {
  const named = params[ACCOUNT_PARAM];
  return named === undefined || named === shared.session.active.get()?.id ? params : {};
}

export function createLiveHost(ctx: AppContext, shared: HostShared, params: RouteParams): LiveHost {
  const { accounts, lists } = shared;
  const saved = ctx.accounts;
  let disposed = false;
  /** How many times everybody was asked anew. */
  let round = 0;
  /** Salon's list, as it was left for the providers', had found no category in any account. */
  let isNone = false;
  /** Where each list was left while this screen was open. */
  const left = new Map<string, LiveVisit | null>();

  const isGrouped = (): boolean => lists !== null && accounts?.grouped.get() === true;
  /**
   * Whether Salon's own can be here. Not while "Live TV from every account" is off under All accounts:
   * the household asked for one account's Live TV then, whose list is its provider's.
   */
  const hasSalon = (): boolean =>
    shared.salon !== null &&
    lists !== null &&
    accounts !== undefined &&
    (isGrouped() ||
      accounts.view.view.get() === 'one' ||
      accounts.view.takingPart.get().length < 2);
  const isSalon = (): boolean =>
    hasSalon() && (shared.chosen ?? shared.salon?.live.view()) === 'salon';
  const listNow = (): string =>
    isSalon() ? 'salon' : `${isGrouped() ? 'grouped' : 'one'}${hasSalon() ? '+' : ''}`;

  function choose(view: 'salon' | 'provider'): void {
    const rail = live.get().model.rail.get();
    if (view === 'provider') isNone = rail.s === 'ready' && rail.total === 0;
    shared.chosen = view;
    refresh();
  }

  function make(from: RouteParams): LiveNow {
    const which: Which = { list: listNow(), key: `${listNow()} ${String(round)}` };
    const { salon } = shared;
    const more = <E extends LiveEntry, R>(
      model: LiveTv<E, R>,
      name: OtherList['name'],
      to: () => void,
    ): LiveTv<E, R> =>
      salon?.models.withOther(model, { name, open: to, again }, ctx.clock) ?? model;
    if (salon !== null && lists !== null && isSalon()) {
      const toProvider = (): void => choose('provider');
      const parts = { lists, salon: salon.live, toProvider };
      const own = salon.models.createSalonModel(ctx, shared, parts, from);
      const name: OtherList['name'] = (t) => t('live.salon.to.provider');
      return { ...which, s: 'grouped', model: more(own, name, toProvider) };
    }
    const back = (): void => choose('salon');
    const both = <E extends LiveEntry, R>(model: LiveTv<E, R>, row: E): LiveTv<E, R> =>
      hasSalon() && salon !== null
        ? more(salon.models.withWayBack(model, row, back), WAY_BACK.salon.name, back)
        : model;
    if (lists !== null && isGrouped()) {
      const all = createGroupedModel(ctx, shared, lists, from);
      // It can't tell an empty provider from a hidden list; Salon's, left for it, has.
      const rail = derived([all.rail], ([state]) =>
        isNone && state.s === 'ready' && state.shown.length === 0 ? { ...state, total: 0 } : state,
      );
      return { ...which, s: 'grouped', model: both({ ...all, rail }, WAY_BACK) };
    }
    const own = createLiveModel(ctx, shared, ownParams(shared, from));
    return { ...which, s: 'one', model: both(own, WAY_BACK) };
  }

  const live = writable(make(params));

  /** The same list from the start: a rail that stays silent. */
  function again(): void {
    live.get().model.dispose();
    round += 1;
    live.set(make({}));
  }

  /** Another Live TV, when what decides it has changed. */
  function refresh(): void {
    const before = live.get();
    const list = listNow();
    if (disposed || list === before.list) return;
    before.model.dispose();
    left.set(before.list, shared.visit);
    shared.visit = left.get(list) ?? null;
    live.set(make({}));
  }

  const stops =
    accounts === undefined || lists === null
      ? []
      : [
          accounts.grouped.subscribe(refresh),
          accounts.view.view.subscribe(refresh),
          accounts.view.takingPart.subscribe(refresh),
        ];

  return {
    live,
    from:
      accounts === undefined || saved === undefined
        ? NO_NAME
        : derived(
            [live, accounts.view.view, accounts.view.takingPart, saved.list],
            ([{ s, list }, view, takingPart, all]) =>
              (s === 'one' || (list === 'salon' && takingPart.length < 2)) &&
              view === 'all' &&
              all.length >= 2
                ? (all.find((account) => account.isActive)?.nickname ?? null)
                : null,
          ),
    // An entry or a channel of the other kind of Live TV is not found, so it opens on its first.
    snapshot: () => live.get().model.snapshot?.(),
    restore: (place) => live.get().model.restore?.(place),
    dispose() {
      disposed = true;
      for (const stop of stops) stop();
      live.get().model.dispose();
    },
  };
}
