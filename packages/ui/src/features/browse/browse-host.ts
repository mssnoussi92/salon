// Which Movies or Series the screen shows (US-69, US-72; ADR-0020 §11, §12.2; ADR-0024; 05 §4.7): Salon's
// own categories (./salon-model.ts), the taking-part accounts' together (./grouped-model.ts), or the
// account in use's (./browse-model.ts), as with one saved account. Framework-free, as Live TV's
// (../live/live-host.ts). It follows the accounts while the screen is open: one that expires, or is
// removed, can leave one alone; the chooser itself opens the section again (ADR-0020 §9.8).
// - Salon's own open first, unless the household chose otherwise. The providers' list is one step away and
//   has a way back; which one was chosen holds for the session, and each keeps its place.
// - Under All accounts with two or more saved accounts and one alone taking part, `from` names the account
//   whose films or series these are, as Live TV's.
import type { SalonRow } from '@salon/core/app';
import type { SalonView } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import type { LiveEntry, OtherList } from '../live/live-view.ts';
import { createBrowseModel } from './browse-model.ts';
import type { BrowseModel } from './browse-view.ts';
import type { createGroupedModel } from './grouped-model.ts';
import type { BrowseSection, BrowseShared, SalonTitleLists } from './types.ts';

/** Salon's own categories of a section: the lists, the models over them, and the list chosen. */
export interface BrowseSalon {
  readonly lists: SalonTitleLists;
  readonly models: typeof import('./salon-model.ts');
  /** In this session, Salon's or the providers'; null: as the household starts. */
  chosen: SalonView | null;
  /** The genres that the home server has counted under a year, by its ID. */
  readonly genres: Map<string, readonly SalonRow[]>;
}

export interface BrowseHost extends ScreenModel {
  readonly browse: ReadableStore<BrowseModel>;
  /** The account in use's nickname for "From “‹nickname›”"; null: no line. */
  readonly from: ReadableStore<string | null>;
}

const NO_NAME: ReadableStore<string | null> = writable(null);
const NOBODY: ReadableStore<readonly unknown[]> = writable([]);

type ListName = 'salon' | 'together' | 'one';

/** The first row of the providers' list. */
const WAY_BACK: LiveEntry & Required<Pick<LiveEntry, 'salon'>> = {
  id: ':salon',
  name: '',
  salon: { name: (t) => t('live.salon.to.salon'), isWay: true },
};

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
  salon: BrowseSalon | null = null,
): BrowseHost {
  const { kind } = section;
  const lists = grouped === null ? null : (ctx.services.across?.loaded() ?? null);
  const saved = ctx.accounts;
  const together = saved?.together;
  const takingPart = shared.takingPart ?? NOBODY;
  /** How many times everybody was asked anew. */
  let round = 0;
  /** Salon's list, as it was left for the providers', had found no category in any account. */
  let isNone = false;
  /** Where each list was left while this screen was open. */
  const left = new Map<ListName, BrowseShared['visits']['movie']>();

  const listNow = (): ListName =>
    salon !== null && lists !== null && (salon.chosen ?? salon.lists.view()) === 'salon'
      ? 'salon'
      : grouped !== null && lists !== null && together?.get() === true
        ? 'together'
        : 'one';

  function choose(view: SalonView): void {
    if (salon === null) return;
    const rail = browse.get().rail.get();
    if (view === 'provider') isNone = rail.s === 'ready' && rail.total === 0;
    salon.chosen = view;
    refresh();
  }

  function make(from: RouteParams): BrowseModel {
    now = listNow();
    const screen = `${now} ${String(round)}`;
    const more = (model: BrowseModel, name: OtherList['name'], open: () => void): BrowseModel =>
      salon?.models.withOther(model, { name, open, again }, ctx.clock) ?? model;
    if (now === 'salon' && salon !== null && lists !== null) {
      const toProvider = (): void => choose('provider');
      const own = salon.models.createSalonModel(
        ctx,
        shared,
        section,
        { lists, salon: salon.lists, genres: salon.genres, toProvider },
        from,
      );
      return { ...more(own, (t) => t('live.salon.to.provider'), toProvider), screen };
    }
    const model =
      now === 'together' && grouped !== null && lists !== null
        ? grouped(ctx, shared, section, lists, from)
        : createBrowseModel(ctx, shared, section, ownParams(shared, from));
    if (salon === null || lists === null) return { ...model, screen };
    const back = (): void => choose('salon');
    // It can't tell an empty provider from a hidden list; Salon's, left for it, has.
    const rail = derived([model.rail], ([state]) =>
      isNone && state.s === 'ready' && state.shown.length === 0 ? { ...state, total: 0 } : state,
    );
    const both = salon.models.withWayBack({ ...model, rail }, WAY_BACK, back);
    return { ...more(both, WAY_BACK.salon.name, back), screen };
  }

  let now = listNow();
  const browse = writable(make(params));

  /** The same list from the start: a rail that stays silent. */
  function again(): void {
    browse.get().dispose();
    round += 1;
    browse.set(make({}));
  }

  /** Another list, when what decides it has changed. */
  function refresh(): void {
    if (lists === null || listNow() === now) return;
    browse.get().dispose();
    left.set(now, shared.visits[kind]);
    delete shared.visits[kind];
    const visit = left.get(listNow());
    if (visit !== undefined) shared.visits[kind] = visit;
    // The address named an entry's member: another list says its own.
    ctx.navigation.locate(null);
    browse.set(make({}));
  }
  const stop = together?.subscribe(refresh);

  return {
    browse,
    from:
      shared.view === undefined || saved === undefined
        ? NO_NAME
        : derived(
            [browse, shared.view, saved.list, takingPart],
            ([{ across }, view, all, taking]) => {
              const isOne =
                across === undefined || (across.salon !== undefined && taking.length < 2);
              return isOne && view === 'all' && all.length >= 2
                ? (all.find((account) => account.isActive)?.nickname ?? null)
                : null;
            },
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
