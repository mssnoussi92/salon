// Live TV over Salon's own categories (S10; US-72; ADR-0024; 05 §4.6): framework-free, the same screen as
// grouped Live TV's (./grouped-model.ts) over other services of the core. The rail is `SalonRails`' and an
// entry's rows are `SalonChannels`', which reads its lists one at a time a server (AGENTS.md rule 5).
// - The rail (./salon-rail.ts) is drawn as soon as somebody has answered, and what comes later takes its
//   place. The entry to open waits a second at most for the account in use, and for the entry asked for:
//   what Back brings back, else the one of the route's category, else where Live was left, else the first
//   of the household's first language. Then the open one stays open.
// - "Every category is hidden" is said only when the rail is settled and nobody is missing: until then the
//   categories load, and when an account failed the panel says that.
// - The rows come by themselves while the entry stays open, at the end or as a source of a row that is
//   there. The row to land on is waited for a second, as in the grouped lists.
// - The core takes the rows away for a moment when one may no longer show (an adult title): the list
//   loads, and comes back where it was (./kept-place.ts).
// - The providers' categories are the last row: it opens on OK or a tap, never by the focus.
import { rowHolding } from '@salon/core/app';
import type {
  GroupedChannel,
  GroupNote,
  ReadingState,
  SalonChannelsState,
  SalonChannelsVisit,
  SalonPlace,
  SalonEntry,
  SalonRail,
  SalonRailState,
} from '@salon/core/app';
import { parseAccountId, salonCategoryOf, type AccountId } from '@salon/core/domain';
import { derived, writable, type Clock, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import type { GroupedModel } from './grouped-model.ts';
import type { RailEntry } from './grouped-rail.ts';
import { createGroupedRows, keepFavourites, NO_ROWS } from './grouped-rows.ts';
import { FAVOURITES_ID, isFavourites } from './lists.ts';
import {
  createSelectOnFocus,
  isLivePlace,
  SLOW_MS,
  type OtherList,
  type ListState,
  type LiveEntry,
  type LivePlace,
  type LiveTv,
  type RailState,
} from './live-view.ts';
import { noted, PARTIAL_WAIT_MS } from './parts.ts';
import {
  countriesOf,
  entryIdOf,
  FAVOURITES_ROW,
  rowOf,
  salonEntriesOf,
  salonRows,
  TO_PROVIDER,
  type SalonRailEntry,
} from './salon-rail.ts';
import type { GroupedLists, LiveShared, SalonLive } from './types.ts';

const NO_NOTES: readonly GroupNote[] = [];
const NOBODY: readonly AccountId[] = [];
const NOT_AWAITING = writable(false);
/** What Hide says: three sentences to read (05 §4.14.1). */
const HIDDEN_MS = 8_000;

/** What the screen opens on: a row, or the entry that has a provider's category. */
type Asked = { readonly id: string } | { readonly member: NonNullable<SalonPlace['member']> };

/** An entry of its own, not a country under one. */
const isEntry = (row: RailEntry | null): row is SalonRailEntry & { readonly entry: SalonEntry } =>
  row !== null && 'entry' in row && row.entry !== null && row.salon?.isUnder !== true;

const isSameRows = (a: readonly SalonRailEntry[], b: readonly SalonRailEntry[]): boolean =>
  a.length === b.length && a.every((row, at) => row === b[at]);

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

  const rail = writable<RailState<SalonRailEntry>>({ s: 'loading' });
  const selected = writable<SalonRailEntry | null>(null);
  const list = writable<ListState<GroupedChannel>>({ s: 'none' });
  const reading = writable<ReadingState | null>(null);
  const railNotes = writable(NO_NOTES);
  const listNotes = writable(NO_NOTES);
  const waiting = writable(NOBODY);
  const failing = writable<AccountId | null>(null);
  const rows = createGroupedRows({ ctx, shared, lists, selected, list, of: 'salon' });

  /** The rail as the core said it last; null while it loads, or when nobody answered. */
  let said: SalonRail | null = null;
  let asked = askedFirst();
  /** The rail has shown with an entry open. */
  let isOpen = false;
  /** The second for the account in use, and for the entry asked for, has gone by. */
  let isDue = false;
  let stopWaiting: Unsubscribe | undefined;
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

  const askedId =
    asked !== null && 'id' in asked ? salonCategoryOf(entryIdOf(asked.id)) : undefined;
  const railVisit = salon.rails.open(askedId?.id ?? null);
  const pause = createSelectOnFocus(clock, () => selected.get()?.id, select);

  function askedFirst(): Asked | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId =
      named === undefined ? (shared.session.active.get()?.id ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null)
      return { member: { accountId, categoryId } };
    return visit === null ? null : { id: visit.categoryId };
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
        failing.set(state.accountId);
        list.set({ s: 'failed', error: state.error });
        return;
      case 'ready':
        stopSlow();
        landTimer?.();
        isLanding = false;
        reading.set(state.reading);
        listNotes.set(state.notes);
        list.set({ s: 'ready', channels: state.rows });
    }
  }

  function openChannels({ group }: SalonRailEntry): void {
    closeChannels();
    failing.set(null);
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
    failing.set(null);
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
      favourites = latest;
      hasFavourites = true;
      if (isFavourites(selected.get())) setFavouriteRows(keepFavourites(favouriteRows, latest));
      show();
    };
    lists.favourites().then(
      (all) => took(ofView(all)),
      () => took(favourites),
    );
  }

  // --- The rail ---------------------------------------------------------------------------------
  function findAsked(now: SalonRail): SalonRailEntry | null {
    if (asked === null) return null;
    if ('member' in asked) {
      const entry = salon.entryIn(now, { member: asked.member });
      return entry === undefined ? null : rowOf(entry);
    }
    const { id } = asked;
    if (id === FAVOURITES_ID) return withFavourites() ? FAVOURITES_ROW : null;
    const place = salonCategoryOf(entryIdOf(id));
    // It may stand in "Others" by now.
    const entry = place && salon.entryIn(now, { entry: place.id });
    if (entry === undefined) return null;
    return countriesOf(entry).find((row) => row.id === id) ?? rowOf(entry);
  }

  /** No answer to come can change what opens: nothing would jump under the eyes. */
  function isTime(now: SalonRail): boolean {
    if (isDue || now.settled) return true;
    const [first] = shared.accounts?.view.takingPart.get() ?? [];
    const isIn = first === undefined || !now.waiting.includes(first);
    return isIn && (asked === null || findAsked(now) !== null);
  }

  /** The row to have open: the one asked for, else the one open, else where that one was. */
  function pick(now: SalonRail): SalonRailEntry | null {
    const wanted = findAsked(now);
    asked = null;
    if (wanted !== null) return wanted;
    const current = selected.get();
    const entries = salonEntriesOf(now);
    const first = entries.map(rowOf).find((row) => row !== null) ?? null;
    if (current === null) return first ?? (withFavourites() ? FAVOURITES_ROW : null);
    const shown = salonRows(now, current.id, withFavourites());
    const same =
      shown.find(({ id }) => id === current.id) ??
      shown.find(({ id }) => id === entryIdOf(current.id));
    if (same !== undefined) return same;
    const before = rail.get();
    const at = before.s === 'ready' ? before.shown.findIndex(({ id }) => id === current.id) : 0;
    const left = shown.filter((row) => row !== TO_PROVIDER);
    return left[Math.min(Math.max(0, at), left.length - 1)] ?? null;
  }

  /** `isOpening`: another row is opened, whose countries come and go anyway. */
  function publish(now: SalonRail, isOpening = false): void {
    isBehind = false;
    let shown = salonRows(now, selected.get()?.id ?? null, withFavourites());
    const before = rail.get();
    if (before.s === 'ready') {
      if (!isOpening && isHeld()) {
        // The same rows with their lists of now, when it would only add some.
        const kept = before.shown.flatMap((row) => shown.find(({ id }) => id === row.id) ?? []);
        if (kept.length === before.shown.length && kept.length < shown.length) {
          shown = kept;
          isBehind = true;
        }
      }
      if (isSameRows(before.shown, shown)) return;
    }
    rail.set({ s: 'ready', shown, total: Math.max(1, shown.length) });
  }

  /** Entries came that wait for the finger, the mouse or the focus to leave the rail. */
  let isBehind = false;
  let isTouched = false;
  let hasFocus = false;
  /**
   * The focus holds them until the rail has settled, 20 s at most: a tap or a click leaves it here. And a
   * list that isn't there yet holds nothing: the others' entries are a way on.
   */
  const isHeld = (): boolean =>
    isTouched || (hasFocus && said?.settled === false && list.get().s === 'ready');
  function letGo(): void {
    if (!isBehind || said === null || isHeld()) return;
    publish(said);
  }

  /** Nothing is open: the rail says why. */
  function showNone(state: RailState<SalonRailEntry>): void {
    pause.cancel();
    closeChannels();
    reading.set(null);
    listNotes.set(NO_NOTES);
    selected.set(null);
    list.set({ s: 'none' });
    if (state.s !== 'loading' || rail.get().s !== 'loading') rail.set(state);
  }

  /** All have answered, with no category at all: there is nothing that the household hides. */
  function hasNone(): boolean {
    const own = shared.session.active.get()?.id;
    const isOne = shared.accounts?.view.view.get() === 'one' && own !== undefined;
    const ids = isOne ? [own] : (shared.accounts?.view.takingPart.get() ?? []);
    return ids.every((id) => salon.rails.categories(id).length === 0);
  }

  /** The rail of now, and what is open in it. */
  function show(): void {
    if (disposed || said === null || !hasFavourites) return;
    const now = said;
    if (salonRows(now, null, withFavourites()).length === 0) {
      const [failed] = now.notes;
      if (!now.settled || now.waiting.length > 0) showNone({ s: 'loading' });
      else if (failed === undefined) showNone({ s: 'ready', shown: [], total: hasNone() ? 0 : 1 });
      else {
        showNone({ s: 'failed', error: failed.error });
        failing.set(failed.accountId);
      }
      return;
    }
    if (!isOpen && !isTime(now)) {
      stopWaiting ??= clock.after(PARTIAL_WAIT_MS, () => {
        isDue = true;
        show();
      });
      return;
    }
    isOpen = true;
    stopWaiting?.();
    const keep = pick(now);
    if (keep === null) return;
    const before = selected.get();
    if (keep.id !== before?.id) {
      choose(keep);
      return;
    }
    selected.set(keep);
    publish(now);
    // The same entry with other lists: what was read stays. One that was stopped stays stopped.
    if (keep.group !== null && keep.group !== before.group) channels?.update(keep.group);
  }

  function choose(row: SalonRailEntry): void {
    pause.cancel();
    rows.opened();
    selected.set(row);
    if (said !== null) publish(said, true);
    if (row.group === null) openFavourites();
    else {
      favouriteRows = NO_ROWS;
      openChannels(row);
    }
    // Last: while the rail isn't settled, it may arrange itself anew at once.
    railVisit.hold(row.entry?.category.id ?? null);
  }

  function takeRail(state: SalonRailState): void {
    if (state.s === 'ready') {
      said = state.rail;
      railNotes.set(said.notes);
      waiting.set(said.waiting);
      if (rail.get().s === 'failed') failing.set(null);
      show();
      return;
    }
    said = null;
    railNotes.set(NO_NOTES);
    waiting.set(NOBODY);
    const current = selected.get();
    // Everybody is asked anew (another account): it opens again on the entry that was open.
    if (current !== null) asked = { id: current.id };
    isOpen = false;
    showNone(state.s === 'failed' ? { s: 'failed', error: state.error } : { s: 'loading' });
    failing.set(state.s === 'failed' ? state.accountId : null);
  }

  function select(id: string): void {
    pause.cancel();
    if (id === TO_PROVIDER.id) {
      toProvider();
      return;
    }
    const state = rail.get();
    if (state.s !== 'ready') {
      asked = { id };
      return;
    }
    const row = state.shown.find((each) => each.id === id);
    if (row === undefined) return;
    if (selected.get()?.id !== id) choose(row);
    // OK on the entry that failed, or was stopped, is a Try again.
    else if (['failed', 'cancelled'].includes(list.get().s)) retry();
  }

  function retry(): void {
    if (rail.get().s === 'failed') {
      showNone({ s: 'loading' });
      failing.set(null);
      railVisit.retry();
      return;
    }
    const current = selected.get();
    if (current === null) return;
    if (current.group === null) openFavourites();
    else if (channels === null) openChannels(current);
    else {
      failing.set(null);
      listNotes.set(NO_NOTES);
      setLoading();
      channels.retry();
      takeChannels(channels.state.get());
    }
    if (railNotes.get().length > 0) railVisit.retry();
  }

  const stops = [
    railVisit.state.subscribe(takeRail),
    lists.onChanged(({ what }) => {
      if (what !== 'channels') loadFavourites();
    }),
  ];
  takeRail(railVisit.state.get());
  loadFavourites();

  return {
    rail,
    selected,
    list,
    ...rows.view,
    across: {
      spans: rows.spans,
      notes: derived([railNotes, listNotes], ([of, on]) => [
        ...on,
        ...of.filter((note) => !noted(on, note.accountId)),
      ]),
      awaiting: NOT_AWAITING,
      failing,
      sourcesOf: (row) => row.sources,
      playFrom: rows.playFrom,
      salon: { reading, waiting },
    },

    select,

    focusCategory(id, waitMs) {
      pause.focus(id === TO_PROVIDER.id ? null : id, waitMs);
      hasFocus = id !== null;
      letGo();
    },

    holdRail(isOn) {
      isTouched = isOn;
      letGo();
    },

    retry,

    cancel() {
      if (list.get().s !== 'loading') return;
      closeChannels();
      list.set({ s: 'cancelled' });
    },

    // Not a country nor Favourites; nor the last entry left, which would leave an empty rail.
    canHide: (entry): entry is SalonRailEntry =>
      isEntry(entry) && said !== null && salonEntriesOf(said).length > 1,
    hide(entry) {
      if (!isEntry(entry)) return;
      const { id } = entry.entry.category;
      // The rail comes back without it, and opens the next one when it was open.
      const words = () => ctx.i18n.translator.get().t;
      const say = (text: string): void =>
        void ctx.overlays.showToast({ text, durationMs: HIDDEN_MS });
      const name = (): string => entry.salon?.name(words(), false) ?? '';
      salon.hide(id).then(
        () => say(words()('live.salon.hidden', name())),
        () => say(words()('live.salon.hidden.unsaved', name())),
      );
    },

    snapshot(): LivePlace {
      return {
        categoryId: selected.get()?.id ?? (asked !== null && 'id' in asked ? asked.id : null),
        positions: rows.positions(),
      };
    },

    restore(saved) {
      if (!isLivePlace(saved)) return;
      const id = rows.restore(saved) ?? saved.categoryId;
      if (id === null) return;
      asked = { id };
      show();
    },

    dispose() {
      disposed = true;
      for (const stop of stops) stop();
      pause.cancel();
      stopWaiting?.();
      closeChannels();
      railVisit.close();
      rows.dispose();
    },
  };
}

/** With the way to the other list, for as long as the rail has no row that is it. */
export function withOther<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  way: Omit<OtherList, 'late'>,
  clock: Pick<Clock, 'after'>,
): LiveTv<E, R> {
  const late = writable(false);
  let timer: Unsubscribe | undefined;
  const follow = (): void => {
    if (model.rail.get().s === 'loading') {
      timer ??= clock.after(SLOW_MS, () => late.set(true));
      return;
    }
    timer?.();
    timer = undefined;
    late.set(false);
  };
  const stop = model.rail.subscribe(follow);
  follow();
  return {
    ...model,
    other: { ...way, late },
    dispose() {
      stop();
      timer?.();
      model.dispose();
    },
  };
}

/** The providers' own list, with the way back to Salon's as its first row. `row`: in the model's shape. */
export function withWayBack<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  row: E,
  toSalon: () => void,
): LiveTv<E, R> {
  return {
    ...model,
    rail: derived([model.rail], ([state]) =>
      state.s === 'ready' && state.shown.length > 0
        ? { ...state, shown: [row, ...state.shown] }
        : state,
    ),
    select(id) {
      if (id === row.id) toSalon();
      else model.select(id);
    },
    focusCategory(id, waitMs) {
      model.focusCategory(id === row.id ? null : id, waitMs);
    },
    canHide: (entry): entry is E => entry?.id !== row.id && model.canHide(entry),
  };
}
