// Live TV over Salon's own categories (S10; US-72; ADR-0024; 05 §4.6): framework-free, the same screen as
// grouped Live TV's (./grouped-model.ts) over other services of the core. The rail is `SalonRails`' and an
// entry's rows are `SalonChannels`', which reads its lists one at a time a server (AGENTS.md rule 5).
// - The rail and what is open in it are ./salon-rail-model.ts's, which Movies and Series share.
// - The rows come by themselves while the entry stays open, at the end or as a source of a row that is
//   there. The row to land on is waited for a second, as in the grouped lists.
// - The core takes the rows away for a moment when one may no longer show (an adult title): the list
//   loads, and comes back where it was (./kept-place.ts).
import { rowHolding } from '@salon/core/app';
import type {
  CategoryGroup,
  GroupedChannel,
  GroupNote,
  ReadingState,
  SalonChannelsState,
  SalonChannelsVisit,
} from '@salon/core/app';
import { parseAccountId, type AccountId } from '@salon/core/domain';
import { derived, writable, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import { isWhole } from './entries.ts';
import type { GroupedModel } from './grouped-model.ts';
import { createGroupedRows, keepFavourites, NO_ROWS } from './grouped-rows.ts';
import { isFavourites } from './lists.ts';
import {
  isLivePlace,
  SLOW_MS,
  type ListState,
  type LiveEntry,
  type LivePlace,
} from './live-view.ts';
import { noted, PARTIAL_WAIT_MS } from './parts.ts';
import { createSalonRailModel, type SalonAsked } from './salon-rail-model.ts';
import type { SalonRailEntry } from './salon-rail.ts';
import type { GroupedLists, KnownCount, LiveShared, SalonLive } from './types.ts';

/** The same lists of the same accounts. */
const isSameLists = (a: CategoryGroup, b: CategoryGroup): boolean =>
  a === b ||
  (a.members.length === b.members.length &&
    a.members.every((one, at) => {
      const other = b.members[at];
      return one.accountId === other?.accountId && one.category.id === other.category.id;
    }));

export { withOther, withWayBack } from './other-list.ts';

const NO_NOTES: readonly GroupNote[] = [];
const NOT_AWAITING = writable(false);

export function createSalonModel(
  ctx: AppContext,
  shared: LiveShared,
  {
    lists,
    salon,
    toProvider,
  }: {
    /** The favourites, the stars and the programmes: the accounts' together, as grouped Live TV's. */
    readonly lists: GroupedLists;
    readonly salon: SalonLive;
    /** The last row: the providers' own categories. */
    readonly toProvider: () => void;
  },
  params: RouteParams,
): GroupedModel {
  const { clock } = ctx;
  const visit = shared.visit?.accountId === 'salon' ? shared.visit : null;
  shared.visit = visit;

  const selected = writable<SalonRailEntry | null>(null);
  const list = writable<ListState<GroupedChannel>>({ s: 'none' });
  const reading = writable<ReadingState | null>(null);
  const listNotes = writable(NO_NOTES);
  const listFailing = writable<AccountId | null>(null);
  const rows = createGroupedRows({ ctx, shared, lists, selected, list, of: 'salon' });

  const counts = (shared.counts ??= new Map<string, KnownCount>());
  const countOf = writable(counter());

  let favourites: readonly GroupedChannel[] = NO_ROWS;
  let favouriteRows: readonly GroupedChannel[] = NO_ROWS;
  let hasFavourites = false;
  let favouritesAsked = 0;
  let channels: SalonChannelsVisit | null = null;
  let stopChannels: Unsubscribe | undefined;
  let slowTimer: Unsubscribe | undefined;
  /** The row to land on is waited for until then. */
  let landTimer: Unsubscribe | undefined;
  let isLanding = false;
  let disposed = false;

  function askedFirst(): SalonAsked | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId =
      named === undefined ? (shared.session.active.get()?.id ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null)
      return { member: { accountId, categoryId } };
    return visit === null ? null : { id: visit.categoryId };
  }

  // --- The numbers of the rail ------------------------------------------------------------------
  // Never asked for: a list is read because somebody opened its entry.
  /** A new function each time, for the rows to look again. */
  function counter() {
    return (entry: LiveEntry): number | undefined => {
      if (isFavourites(entry)) return hasFavourites ? favourites.length : undefined;
      const { group } = entry as SalonRailEntry;
      const known = counts.get(entry.id);
      if (known === undefined || group === null) return undefined;
      return isSameLists(known.lists, group) ? known.count : undefined;
    };
  }

  function counted({ id, group }: SalonRailEntry, count: number): void {
    const known = counts.get(id);
    if (group === null || (known?.lists === group && known.count === count)) return;
    counts.set(id, { lists: group, count });
    countOf.set(counter());
  }

  const stopSlow = (): void => {
    slowTimer?.();
    slowTimer = undefined;
  };

  // --- An entry's channels ----------------------------------------------------------------------
  function closeChannels(): void {
    stopSlow();
    landTimer?.();
    landTimer = undefined;
    isLanding = false;
    stopChannels?.();
    stopChannels = undefined;
    channels?.close();
    channels = null;
  }

  function setLoading(): void {
    if (list.get().s === 'loading') return;
    reading.set(null);
    list.set({ s: 'loading', slow: false });
    slowTimer = clock.after(SLOW_MS, () => {
      if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
    });
  }

  /** The row that the entry is entered on isn't here, and may still come. */
  function mustWait(entryId: string, state: Extract<SalonChannelsState, { s: 'ready' }>): boolean {
    if (!isLanding) return false;
    const wanted = rows.wanted(entryId);
    return (
      wanted !== null &&
      state.reading.rest === 'coming' &&
      rowHolding(state.rows, wanted.itemKey) === undefined
    );
  }

  function takeChannels(state: SalonChannelsState): void {
    const current = selected.get();
    if (channels === null || current === null) return;
    if (state.s === 'ready' && mustWait(current.id, state)) {
      const { state: latest } = channels;
      landTimer ??= clock.after(PARTIAL_WAIT_MS, () => {
        isLanding = false;
        takeChannels(latest.get());
      });
      return;
    }
    switch (state.s) {
      case 'loading':
        setLoading();
        return;
      case 'failed':
        stopSlow();
        reading.set(null);
        listFailing.set(state.accountId);
        list.set({ s: 'failed', error: state.error });
        return;
      case 'ready':
        stopSlow();
        landTimer?.();
        isLanding = false;
        reading.set(state.reading);
        listNotes.set(state.notes);
        list.set({ s: 'ready', channels: state.rows });
        if (isWhole(state.reading)) counted(current, state.rows.length);
    }
  }

  function openChannels({ group }: SalonRailEntry): void {
    closeChannels();
    listFailing.set(null);
    listNotes.set(NO_NOTES);
    if (group === null) return;
    isLanding = true;
    list.set({ s: 'none' });
    setLoading();
    channels = salon.channels.open(group);
    stopChannels = channels.state.subscribe(takeChannels);
    takeChannels(channels.state.get());
  }

  // --- Favourites -------------------------------------------------------------------------------
  /** With one account chosen, its own alone. */
  function ofView(all: readonly GroupedChannel[]): readonly GroupedChannel[] {
    if (shared.accounts?.view.view.get() !== 'one') return all;
    const own = shared.session.active.get()?.id;
    return all.flatMap((row) => {
      const [first, ...more] = row.sources.filter(({ accountId }) => accountId === own);
      return first === undefined ? [] : [{ ...row, sources: [first, ...more] as const }];
    });
  }

  function setFavouriteRows(next: readonly GroupedChannel[]): void {
    favouriteRows = next;
    list.set({ s: 'ready', channels: next });
  }

  function openFavourites(): void {
    closeChannels();
    listFailing.set(null);
    reading.set(null);
    listNotes.set(NO_NOTES);
    setFavouriteRows(favourites);
  }

  const withFavourites = (): boolean =>
    favourites.length > 0 || (isFavourites(selected.get()) && favouriteRows.length > 0);

  /** From the libraries alone, no request; the latest answer wins. */
  function loadFavourites(): void {
    favouritesAsked += 1;
    const turn = favouritesAsked;
    const took = (latest: readonly GroupedChannel[]): void => {
      if (disposed || turn !== favouritesAsked) return;
      const isOther = !hasFavourites || favourites.length !== latest.length;
      favourites = latest;
      hasFavourites = true;
      if (isOther) countOf.set(counter());
      if (isFavourites(selected.get())) setFavouriteRows(keepFavourites(favouriteRows, latest));
      rail.show();
    };
    lists.favourites().then(
      (all) => took(ofView(all)),
      () => took(favourites),
    );
  }

  // --- The rail ---------------------------------------------------------------------------------
  const rail = createSalonRailModel({
    ctx,
    salon,
    asked: askedFirst(),
    toProvider,
    accounts() {
      const own = shared.session.active.get()?.id;
      return shared.accounts?.view.view.get() === 'one' && own !== undefined
        ? [own]
        : (shared.accounts?.view.takingPart.get() ?? []);
    },
    hasFavourites: () => (hasFavourites ? withFavourites() : null),
    onOpen(row) {
      rows.opened();
      selected.set(row);
      if (row === null) {
        closeChannels();
        reading.set(null);
        listFailing.set(null);
        listNotes.set(NO_NOTES);
        list.set({ s: 'none' });
      } else if (row.group === null) openFavourites();
      else {
        favouriteRows = NO_ROWS;
        openChannels(row);
      }
    },
    onUpdate(row, before) {
      selected.set(row);
      if (row.group !== null && row.group !== before.group) channels?.update(row.group);
    },
    isThere: () => list.get().s === 'ready',
    onAgain() {
      if (['failed', 'cancelled'].includes(list.get().s)) retry();
    },
    words: { hidden: 'live.salon.hidden', unsaved: 'live.salon.hidden.unsaved' },
  });

  function retry(): void {
    if (rail.retry()) return;
    const current = selected.get();
    if (current === null) return;
    if (current.group === null) openFavourites();
    else if (channels === null) openChannels(current);
    else {
      listFailing.set(null);
      listNotes.set(NO_NOTES);
      setLoading();
      channels.retry();
      takeChannels(channels.state.get());
    }
  }

  const stopFavourites = lists.onChanged(({ what }) => {
    if (what !== 'channels') loadFavourites();
  });
  rail.start();
  loadFavourites();

  return {
    rail: rail.rail,
    selected,
    list,
    countOf,
    ...rows.view,
    across: {
      spans: rows.spans,
      notes: derived([rail.notes, listNotes], ([of, on]) => [
        ...on,
        ...of.filter((note) => !noted(on, note.accountId)),
      ]),
      awaiting: NOT_AWAITING,
      failing: derived([rail.failing, listFailing], ([of, on]) => of ?? on),
      sourcesOf: (row) => row.sources,
      playFrom: rows.playFrom,
      salon: { reading, waiting: rail.waiting },
    },

    select: rail.select,
    focusCategory: rail.focus,
    holdRail: rail.touch,
    canHide: (entry): entry is SalonRailEntry => rail.canHide(entry),
    hide: rail.hide,
    retry,

    cancel() {
      if (list.get().s !== 'loading') return;
      closeChannels();
      list.set({ s: 'cancelled' });
    },

    snapshot(): LivePlace {
      return {
        categoryId: selected.get()?.id ?? rail.askedId(),
        positions: rows.positions(),
      };
    },

    restore(saved) {
      if (!isLivePlace(saved)) return;
      const id = rows.restore(saved) ?? saved.categoryId;
      if (id !== null) rail.ask({ id });
    },

    dispose() {
      disposed = true;
      stopFavourites();
      closeChannels();
      rail.dispose();
      rows.dispose();
    },
  };
}
