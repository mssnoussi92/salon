// Movies and Series over Salon's own categories (S11; US-72; ADR-0024; 05 §4.7): framework-free, the same
// screen as the accounts together (./grouped-model.ts), one card for each title, over other services of
// the core. The rail is `SalonRails`' (../live/salon-rail-model.ts: when it changes, and what opens), the
// cards are `SalonEntryTitles`': the home server's indexes give them, and the lists that they lack.
// - The cards come as the person goes down (`hold`), at the end, and none moves. An entry with nothing yet
//   loads for as long as something is on its way.
// - Sort is there once nothing more comes: an order over a part would move the cards with each list. An
//   entry starts in Salon's order, and the device keeps no other one.
// - The genres under a year are rows as the countries are, once the home server has counted them.
// - An entry that only an index knows says so when the home server doesn't answer (./rules.tsx).
// - Favourites, the card opened and its page, Next film and the marks are the accounts together's.
// - The rail's last row is the providers' own categories, where a list is as its provider made it.
import type {
  AccountItem,
  EntryCards,
  GroupNote,
  ItemOrder,
  SalonEntryVisit,
  SalonRow,
  SalonTitlesState,
  TitleCard,
  TitleCardsVisit,
} from '@salon/core/app';
import {
  parseAccountId,
  type AccountId,
  type ItemSummary,
  type LangTag,
  type SortOrder,
} from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { ACCOUNT_PARAM } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, TogetherLists } from '../../shell/types.ts';
import { FAVOURITES_ID, isFavourites } from '../live/lists.ts';
import { openLanguages } from '../live/live-view.ts';
import { noted } from '../live/parts.ts';
import {
  createSalonRailModel,
  type SalonAsked,
  type SalonRailHost,
  type SalonRailModel,
} from '../live/salon-rail-model.ts';
import type { SalonRailEntry } from '../live/salon-rail.ts';
import { createPosterGrid, isSaved, openPoster, type Saved } from './browse-grid.ts';
import type { BrowseModel, EntryReading } from './browse-view.ts';
import { createCardParts, favouriteCards } from './card-parts.ts';
import { cardChips, itemTags, NO_CHIPS, tagIndexOf } from './chips.ts';
import type { BrowseSection, BrowseShared, SalonTitleLists } from './types.ts';

export { withOther, withWayBack } from '../live/other-list.ts';

const NO_CARDS: readonly TitleCard[] = [];
const NO_COPIES: readonly AccountItem[] = [];
const NO_NOTES: readonly GroupNote[] = [];
const NOBODY: readonly AccountId[] = [];
const NOT_AWAITING = writable(false);
const NO_SOURCE = writable(null);
const NOT_LATE = writable(NOBODY);

/** What Back gives back: the list, and the order it was in. */
interface SalonSaved extends Saved {
  readonly order: SortOrder;
}

/** The entry's visit as the grid follows one (./browse-grid.ts), in the order chosen. */
function cardsOf(visit: SalonEntryVisit, first: ItemOrder): TitleCardsVisit {
  const by = writable(first);
  let of: readonly TitleCard[] = NO_CARDS;
  let ordered: ItemOrder = null;
  let sorted = NO_CARDS;
  /** The same array while neither the cards nor the order changed: the grid draws nothing again. */
  const inOrder = (rows: readonly TitleCard[], order: ItemOrder): readonly TitleCard[] => {
    if (order === null) return rows;
    if (of !== rows || ordered !== order) {
      of = rows;
      ordered = order;
      sorted = [...rows].sort((a, b) => order(a.sources[0].item, b.sources[0].item));
    }
    return sorted;
  };
  const state = derived([visit.state, by], ([now, order]): EntryCards => {
    if (now.s !== 'ready') return now;
    const { rows, reading, waiting = 0 } = now;
    // Nothing yet, and something may still come.
    if (rows.length === 0 && reading.rest !== 'none' && reading.rest !== 'over') {
      return { s: 'loading' };
    }
    const cards = reading.rest === 'none' ? inOrder(rows, order) : rows;
    return { s: 'ready', cards, waiting, coming: [], apart: [] };
  });
  return {
    state,
    hold: (count) => visit.hold(count),
    sort: (order) => by.set(order),
    settle() {
      visit.settle();
      visit.hold(0);
    },
    retry: () => visit.retry(),
    close: () => visit.close(),
  };
}

export interface SalonModelDeps {
  /** The library, the stars and the copies: the accounts' together. */
  readonly lists: TogetherLists;
  readonly salon: SalonTitleLists;
  /** Those counted under a year, kept while the section is there. */
  readonly genres: Map<string, readonly SalonRow[]>;
  /** The last row: the providers' own categories. */
  readonly toProvider: () => void;
  /** Another rail over the same cards (./origins-model.ts); absent: `SalonRails`'. */
  readonly other?: {
    /** Whose place in the section it is. */
    readonly name: 'origins';
    readonly makeRail: (host: SalonRailHost) => SalonRailModel;
    /** What the rail says now, which `readingOf` reads too. */
    readonly follow: ReadableStore<unknown>;
    /** What the foot and the numbers go by: the same object for the same answer. */
    readonly readingOf: (titles: SalonTitlesState) => EntryReading | null;
  };
}

export function createSalonModel(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  {
    lists: { library, cards: byTitle, cardMemory, copyOf },
    salon,
    genres,
    toProvider,
    other,
  }: SalonModelDeps,
  params: RouteParams,
): BrowseModel {
  const { kind } = section;
  const rails = salon.rails[kind];
  const inUse = () => shared.session.active.get()?.id;
  /** With one account chosen, its own alone. */
  const own = () => (shared.view?.get() === 'one' ? inUse() : undefined);

  const name = other?.name ?? 'salon';
  const visit = shared.visits[kind]?.accountId === name ? shared.visits[kind] : undefined;
  if (visit === undefined) delete shared.visits[kind];

  const selected = writable<SalonRailEntry | null>(null);
  const order = writable<SortOrder>('provider');
  /** What the entry that Back brings back was in. */
  let orderBack: SortOrder | null = null;
  /** The state of the entry that is open; null: Favourites, or none. */
  const titles = writable<SalonTitlesState | null>(null);
  let entry: SalonEntryVisit | null = null;
  let stopEntry: Unsubscribe | undefined;

  const favourites = writable(NO_CARDS);
  /** By the item that a favourite's card shows. */
  let favouriteBy: ReadonlyMap<ItemSummary, TitleCard> = new Map();
  let hasFavourites = false;

  const listOf = ({ id, origin }: SalonRailEntry): string =>
    id === FAVOURITES_ID ? id : `salon ${origin?.list ?? id}`;

  const grid = createPosterGrid<SalonRailEntry>({
    ctx,
    shared,
    section,
    selected,
    listOf,
    keyOf,
    places: {
      of: (item) => copiesOf(item)[0]?.itemKey ?? item.id,
      is: (item, place) => copiesOf(item).some(({ itemKey }) => itemKey === place),
    },
    sort: {
      order,
      choose(next) {
        order.set(next);
        return Promise.resolve();
      },
    },
    place: visit?.place ?? null,
  });
  const { list } = grid;

  function cardOf(item: ItemSummary): TitleCard | undefined {
    return isFavourites(selected.get()) ? favouriteBy.get(item) : grid.cardOf(item);
  }
  function copiesOf(item: ItemSummary): readonly AccountItem[] {
    return cardOf(item)?.sources ?? NO_COPIES;
  }
  function keyOf(item: ItemSummary): string {
    return cardOf(item)?.key ?? item.id;
  }
  const parts = createCardParts({ library, copyOf, copiesOf, cardOf, items: grid.items });

  function askedFirst(): SalonAsked | null {
    const categoryId = params['catId'];
    // `acc`: absent, the account in use (ADR-0020 §12.2).
    const named = params[ACCOUNT_PARAM];
    const accountId = named === undefined ? (inUse() ?? null) : parseAccountId(named);
    if (categoryId !== undefined && accountId !== null) {
      return { member: { accountId, categoryId } };
    }
    return visit === undefined ? null : { id: visit.categoryId };
  }

  // --- What is open -----------------------------------------------------------------------------
  function leaveEntry(): void {
    stopEntry?.();
    stopEntry = undefined;
    entry = null;
    titles.set(null);
  }

  const giveFavourites = (): void =>
    grid.give(favourites.get().map(({ sources: [{ item }] }) => item));

  function openTitles({ entry: of, by }: SalonRailEntry): void {
    if (of === null) return;
    const opened = salon.titles.open(of, by ?? null);
    entry = opened;
    const follow = (): void => {
      const now = opened.state.get();
      // It has more to come again: the cards are in Salon's order, and so is Sort when it is back.
      if (now.s === 'ready' && now.reading.rest !== 'none') order.set('provider');
      titles.set(now);
      // A genre's own answer names none: those of its year stay.
      if (by === undefined && now.s === 'ready' && now.narrowBy !== undefined) {
        rail.under(of.category.id, now.narrowBy);
      }
    };
    stopEntry = opened.state.subscribe(follow);
    follow();
    // It lets the one before go itself, once this one is open.
    grid.follow((first) => cardsOf(opened, first), false);
  }

  /** From the libraries alone, no request. */
  function loadFavourites(): void {
    if (!byTitle.state.get().loaded) return;
    const saved = favouriteCards(byTitle, kind, own());
    favouriteBy = new Map(saved.map((card) => [card.sources[0].item, card]));
    favourites.set(saved);
    hasFavourites = true;
    if (isFavourites(selected.get())) giveFavourites();
    rail.show();
  }

  const rail = (other?.makeRail ?? createSalonRailModel)({
    ctx,
    salon: { rails, entryIn: salon.entryIn, hide: salon.hide },
    asked: askedFirst(),
    genres,
    toProvider,
    accounts() {
      const one = own();
      return one === undefined ? (shared.takingPart?.get() ?? NOBODY) : [one];
    },
    // An emptied Favourites stays while it is open ("No favourite films yet", 05 §4.15.2).
    hasFavourites: () =>
      hasFavourites ? favourites.get().length > 0 || isFavourites(selected.get()) : null,
    onOpen(row, isAnew = false) {
      leaveEntry();
      order.set(orderBack ?? 'provider');
      orderBack = null;
      selected.set(row);
      if (isAnew) grid.remember(null);
      if (row === null) grid.clear();
      else if (row.entry === null) giveFavourites();
      else openTitles(row);
    },
    onUpdate(row) {
      selected.set(row);
      if (row.entry !== null) entry?.update(row.entry, row.by ?? null);
    },
    isThere: () => list.get().s === 'ready',
    onAgain() {
      if (['failed', 'cancelled'].includes(list.get().s)) retry();
    },
    words: { hidden: 'browse.salon.hidden', unsaved: 'browse.salon.hidden.unsaved' },
  });

  const reading = derived([titles, other?.follow ?? NO_SOURCE], ([now]): EntryReading | null =>
    now?.s === 'ready' ? (other?.readingOf(now) ?? now.reading) : null,
  );

  function retry(): void {
    if (rail.retry()) return;
    const current = selected.get();
    if (current === null) return;
    if (current.entry === null) giveFavourites();
    // Stopped: its visit is closed.
    else if (grid.cards.get() === null) {
      leaveEntry();
      openTitles(current);
    } else grid.retry();
  }

  const chips = derived([selected, favourites, rail.rail, grid.cards], ([open]) => {
    if (open === null) return NO_CHIPS;
    const indexes = new Map<AccountId, ReturnType<typeof tagIndexOf>>();
    const ofCategories = ({ accountId, item }: AccountItem): readonly LangTag[] => {
      const index = indexes.get(accountId) ?? tagIndexOf(rails.categories(accountId));
      indexes.set(accountId, index);
      return itemTags(index, item.categoryIds);
    };
    if (open.entry === null) {
      return cardChips(cardOf, (copy) =>
        copy.langHint.length > 0 ? copy.langHint : ofCategories(copy),
      );
    }
    const { group } = open.entry.category;
    return cardChips(
      cardOf,
      (copy) => [...copy.langHint, ...ofCategories(copy)],
      open.origin?.shared ?? (group === 'ar' || group === 'fr' || group === 'en' ? [group] : []),
    );
  });

  const stops = [
    salon.opened(),
    byTitle.state.subscribe(loadFavourites),
    byTitle.favourites[kind].subscribe(loadFavourites),
  ];
  rail.start();
  loadFavourites();

  return {
    section,
    rail: rail.rail,
    selected,
    list,
    items: grid.items,
    order,
    canSort: derived([selected, reading, grid.items], ([open, now, items]) =>
      isFavourites(open)
        ? true
        : // The best are in an order of their own.
          open?.origin?.entry.row.by !== 'best' &&
          now?.rest === 'none' &&
          now.isWhole !== false &&
          items.length > 0,
    ),
    gridId: grid.gridId,
    badges: library.badges,
    chips,
    across: {
      source: NO_SOURCE,
      notes: derived([rail.notes, titles], ([of, now]) => {
        const on = now?.s === 'ready' ? now.notes : NO_NOTES;
        return [...on, ...of.filter((note) => !noted(on, note.accountId))];
      }),
      awaiting: NOT_AWAITING,
      late: NOT_LATE,
      failing: derived([rail.failing, titles], ([of, now]) =>
        // The home server's failure is no account's.
        now?.s === 'failed' && now.error.code !== 'COMPANION_UNAVAILABLE' ? now.accountId : of,
      ),
      salon: { reading, waiting: rail.waiting },
      show: () => undefined,
    },
    keyOf,

    select: rail.select,
    focusCategory: rail.focus,
    holdRail: rail.touch,
    canHide: rail.canHide,
    hide: rail.hide,
    chooseOrder: grid.chooseOrder,
    retry,
    cancel: grid.cancel,

    open(item) {
      const current = selected.get();
      const card = cardOf(item);
      if (current === null || card === undefined) return;
      const copy = copyOf(card);
      cardMemory.note(card);
      const { accountId, libraryKey } = copy;
      openPoster(ctx, shared, copy.item, {
        account: { id: accountId, libraryKey },
        ...(accountId === inUse() ? {} : { page: accountId }),
        // None for Favourites: a film's own category (US-70 AC2).
        ...(kind === 'series' || current.entry === null
          ? {}
          : { list: parts.filmsAt(item, copy, listOf(current)) }),
      });
    },

    badgeKey: parts.badgeKey,
    progressOf: parts.newestOf,
    remember: grid.remember,
    entryIndex: grid.entryIndex,
    landing: grid.landing,
    hold: grid.hold,
    settle: grid.settle,
    back: () => void ctx.navigation.back(),
    openLanguages: () => openLanguages(ctx),

    snapshot: (): SalonSaved => ({
      ...grid.saved(selected.get()?.id ?? rail.askedId()),
      order: order.get(),
    }),

    restore(saved) {
      if (!isSaved(saved)) return;
      grid.restore(saved);
      if (saved.categoryId === null) return;
      orderBack = (saved as Partial<SalonSaved>).order ?? null;
      rail.ask({ id: saved.categoryId });
    },

    dispose() {
      for (const stop of stops) stop();
      const current = selected.get();
      const place = grid.place();
      stopEntry?.();
      rail.dispose();
      grid.dispose();
      if (current !== null) {
        shared.visits[kind] = { accountId: name, categoryId: current.id, place };
      }
    },
  };
}
