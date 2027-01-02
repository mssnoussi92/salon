// Which Movies or Series the screen shows (US-69, US-72; ADR-0020 §11, §12.2; ADR-0024; 05 §4.7): Salon's
// own categories (./salon-model.ts), the taking-part accounts' together (./grouped-model.ts), or the
// account in use's (./browse-model.ts), as with one saved account. Framework-free, as Live TV's
// (../live/live-host.ts). It follows the accounts while the screen is open: one that expires, or is
// removed, can leave one alone; the chooser itself opens the section again (ADR-0020 §9.8).
// - Salon's own open first, unless the household chose otherwise. The providers' list is one step away and
//   has a way back; which one was chosen holds for the session, and each keeps its place.
// - In the place of Salon's own, the rail by the language they were made in and by year, when the
//   home server has sorted them (./origins-stage.ts; UI-22), with one saved account too: without it, one
//   account's screen is the provider's, as before.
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
import type { OriginsNow } from './origins-stage.ts';
import type { createGroupedModel } from './grouped-model.ts';
import type { BrowseSection, BrowseShared, SalonTitleLists } from './types.ts';

/** Salon's own categories of a section: the lists, the models over them, and the list chosen. */
export interface BrowseSalon {
  readonly lists: SalonTitleLists;
  readonly models: typeof import('./own-list.ts');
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

/** `origins`, `page`: by language and by year; `opening`: nobody knows yet whether it is that one. */
type ListName = Exclude<OriginsNow, 'today'> | 'salon' | 'together' | 'one';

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
  /** What Salon's own rails are drawn over, with one account too. */
  const household = lists ?? salon?.lists.across ?? null;
  const saved = ctx.accounts;
  const together = saved?.together;
  const takingPart = shared.takingPart ?? NOBODY;
  /** How many times everybody was asked anew. */
  let round = 0;
  /** Salon's list, as it was left for the providers', had found no category in any account. */
  let isNone = false;
  /** Where each list was left while this screen was open. */
  const left = new Map<ListName, BrowseShared['visits']['movie']>();

  /** What Back gave while nobody knew yet which list it is. */
  let returned: unknown;
  /** The route's own, for the first list that is drawn. */
  let first = params;
  const origins =
    salon?.lists.origins === undefined || household === null
      ? null
      : salon.models.createOriginsStage(ctx, shared, section, salon.lists.origins, () => refresh());

  const isSalons = (): boolean =>
    salon !== null && (salon.chosen ?? salon.lists.view()) === 'salon';

  const listNow = (): ListName => {
    if (isSalons()) {
      const now = origins?.now() ?? 'today';
      if (now !== 'today') return now;
      if (lists !== null) return 'salon';
    } else origins?.leave();
    return grouped !== null && lists !== null && together?.get() === true ? 'together' : 'one';
  };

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
    const foot = origins?.foot();
    const more = (model: BrowseModel, name: OtherList['name'], open: () => void): BrowseModel =>
      salon?.models.withOther(model, { name, open, again }, ctx.clock) ?? model;
    const isOrigins = now === 'origins' || now === 'page' || now === 'opening';
    if ((isOrigins || now === 'salon') && salon !== null && household !== null) {
      const toProvider = (): void => choose('provider');
      const deps = { lists: household, salon: salon.lists, genres: salon.genres, toProvider };
      const own =
        origins !== null && isOrigins
          ? origins.make(deps, from)
          : salon.models.createSalonModel(ctx, shared, section, deps, from);
      const both = more(own, (t) => t('live.salon.to.provider'), toProvider);
      const { useLanguages } = salon.models;
      return { useLanguages, ...both, ...(foot && { foot }), screen };
    }
    const model =
      now === 'together' && grouped !== null && lists !== null
        ? grouped(ctx, shared, section, lists, from)
        : createBrowseModel(ctx, shared, section, ownParams(shared, from));
    // With one account and no rail of Salon's own, the provider's is the only one.
    if (salon === null || household === null) return { ...model, screen };
    if (lists === null && isSalons()) {
      // The home server may prepare the index that the rail by language waits for: Salon's own models
      // tell it that the section is on screen, and this one is the account's.
      const leave = salon.lists.opened();
      const dispose = (): void => {
        leave();
        model.dispose();
      };
      return { ...model, ...(foot && { foot }), screen, dispose };
    }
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
    origins?.leave();
    round += 1;
    browse.set(make({}));
  }

  /** Another list, when what decides it has changed. */
  function refresh(): void {
    const next = household === null ? now : listNow();
    if (next === now) return;
    browse.get().dispose();
    const wasOpening = now === 'opening';
    if (!wasOpening) {
      left.set(now, shared.visits[kind]);
      delete shared.visits[kind];
      // The address named an entry's member: another list says its own.
      ctx.navigation.locate(null);
      first = {};
    }
    const visit = left.get(next);
    if (visit !== undefined) shared.visits[kind] = visit;
    const model = make(first);
    if (wasOpening && returned !== undefined) model.restore?.(returned);
    returned = undefined;
    browse.set(model);
  }
  const stops = [together?.subscribe(refresh), origins && ctx.ui.mode.subscribe(refresh)];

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
    snapshot: () => (now === 'opening' ? returned : browse.get().snapshot?.()),
    restore(place) {
      // In another language than the one that opened: nothing of it was drawn yet.
      if (origins?.goTo(place) === true) {
        browse.get().dispose();
        browse.set(make(first));
      }
      if (now === 'opening') returned = place;
      else browse.get().restore?.(place);
    },
    dispose() {
      for (const stop of stops) stop?.();
      browse.get().dispose();
      origins?.dispose();
    },
  };
}
