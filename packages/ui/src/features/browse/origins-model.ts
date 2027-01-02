// The rail by the language they were made in, by country and by year, and what is open in it (UI-22; 05
// §4.7.1), over the service's visit (core/app/salon/origins). Framework-free, in the shape of Salon's other
// rail (../live/salon-rail-model.ts), so that the cards, the chips, the order, what Back brings back and the
// foot are ./salon-model.ts's, whole. A chunk of its own, which a TV asks for when the service has this rail.
// - The service says which rows there are and which one is open; this one opens what the remote rests on,
//   and Favourites, which the service doesn't know.
// - The filters are the service's too, in memory. They don't rule Favourites: a choice made from there opens
//   the entry behind them.
// - The visit is the host's (./origins-stage.ts): it was open before this was loaded.
import type {
  GroupNote,
  OriginFilters,
  OriginPlace,
  OriginRail,
  OriginRailVisit,
  SalonTitlesState,
} from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import { FAVOURITES_ID } from '../live/lists.ts';
import { createSelectOnFocus, type RailState } from '../live/live-view.ts';
import type { SalonRailHost, SalonRailModel } from '../live/salon-rail-model.ts';
import { FAVOURITES_ROW, TO_PROVIDER, type SalonRailEntry } from '../live/salon-rail.ts';
import type { BrowseModel, EntryReading, OriginsPage } from './browse-view.ts';
import { openFilters } from './filters-sheet.tsx';
import { createPlaces } from './origins-places.tsx';
import { createOriginRows, FILTERS_ID, type OriginRows } from './origins-rows.ts';
import {
  createOriginNames,
  isFiltered,
  isTop,
  NO_FILTERS,
  originOf,
  type OriginNames,
} from './origins-words.ts';
import { createSalonModel, type SalonModelDeps } from './salon-model.ts';
import type { BrowseSection, BrowseShared, OriginLists } from './types.ts';

const railOf = (visit: OriginRailVisit): OriginRail | null => {
  const now = visit.state.get();
  return now.s === 'ready' ? now.rail : null;
};

const isSameRows = (a: readonly SalonRailEntry[], b: readonly SalonRailEntry[]): boolean =>
  a.length === b.length && a.every((row, at) => row === b[at]);

interface OriginRailHost {
  /** Given the function that changes what the service has open, and says which row is then open. */
  readonly onEnter: (enter: (change: () => void) => string) => void;
  /** OK on the row of the filters. */
  readonly openFilters: () => void;
}

function createOriginRail(
  host: SalonRailHost,
  visit: OriginRailVisit,
  rows: OriginRows,
  { onEnter, openFilters }: OriginRailHost,
): SalonRailModel {
  const rail = writable<RailState<SalonRailEntry>>({ s: 'loading' });
  const selected = writable<SalonRailEntry | null>(null);
  const notes = writable<readonly GroupNote[]>([]);
  const waiting = writable<readonly AccountId[]>([]);
  const failing = writable<AccountId | null>(null);
  let asked = host.asked !== null && 'id' in host.asked ? host.asked.id : null;
  /** Favourites is what is open: the service keeps an entry of its own behind it. */
  let isStarred = false;
  let isOver = false;
  /** Those that the open entry was opened with. */
  let filters: OriginFilters | null = null;
  let stop: (() => void) | undefined;
  const pause = createSelectOnFocus(host.ctx.clock, () => selected.get()?.id, select);

  const entryIn = ({ top, entries }: OriginRail, id: string) =>
    [...(top === null ? [] : [top]), ...entries].find((entry) => entry.id === id);

  /** The rail of now, and what is open in it. */
  function show(): void {
    const withFavourites = host.hasFavourites();
    if (isOver || railOf(visit) === null || withFavourites === null) return;
    if (asked !== null) {
      const id = asked;
      asked = null;
      isStarred = id === FAVOURITES_ID && withFavourites;
      open(id);
    }
    const now = railOf(visit);
    if (now === null) return;
    notes.set(now.notes);
    waiting.set(now.byNames);
    const shown = rows.all(now, withFavourites);
    const before = selected.get();
    const row = isStarred ? FAVOURITES_ROW : shown.find(({ id }) => id === now.open.id);
    if (row === undefined) return;
    if (row.id !== before?.id) pause.cancel();
    selected.set(row);
    const drawn = rail.get();
    if (drawn.s !== 'ready' || !isSameRows(drawn.shown, shown)) {
      rail.set({ s: 'ready', shown, total: shown.length });
    }
    // The same row with other filters is another list, seen from its first title.
    const isAnew = filters !== null && filters !== now.filters;
    filters = now.filters;
    if (row.id !== before?.id || isAnew) host.onOpen(row, isAnew);
    else if (row.entry !== before.entry) host.onUpdate(row, before);
  }

  /** The service opens it, when it has it; what follows comes by its state. */
  function open(id: string): void {
    const now = railOf(visit);
    const entry = now === null ? undefined : entryIn(now, id);
    if (entry !== undefined && entry.id !== now?.open.id) visit.hold(entry.id);
  }

  function select(id: string): void {
    pause.cancel();
    if (id === TO_PROVIDER.id) {
      host.toProvider();
      return;
    }
    if (id === FILTERS_ID) {
      openFilters();
      return;
    }
    // OK on the entry that failed, or was stopped, is a Try again.
    if (selected.get()?.id === id) {
      host.onAgain();
      return;
    }
    asked = id;
    show();
  }

  onEnter((enter) => {
    pause.cancel();
    isStarred = false;
    enter();
    show();
    return selected.get()?.id ?? '';
  });

  return {
    rail,
    selected,
    notes,
    waiting,
    failing,
    ask(next) {
      if (!('id' in next)) return;
      asked = next.id;
      show();
    },
    askedId: () => asked,
    // Its own years are its rows: none comes under another.
    under: () => undefined,
    show,
    select,
    focus: (id, waitMs) =>
      pause.focus(id === TO_PROVIDER.id || id === FILTERS_ID ? null : id, waitMs),
    touch: () => undefined,
    // The cards' own too: of a row that only lists' names make, the rail alone asks for what is missing.
    retry() {
      visit.retry();
      return false;
    },
    canHide: () => false,
    hide: () => undefined,
    start() {
      stop = visit.state.subscribe(show);
      show();
    },
    dispose() {
      isOver = true;
      stop?.();
      pause.cancel();
    },
  };
}

/** An entry's reading with what the service knows of it: whether the cards are a total, and its own end. */
function readings(
  { cardsOf, topCards }: OriginLists,
  visit: OriginRailVisit,
  older: () => string,
): (titles: SalonTitlesState) => EntryReading | null {
  let last: { readonly of: SalonTitlesState; readonly in: OriginRail; readonly is: EntryReading };
  return (titles) => {
    const now = railOf(visit);
    if (titles.s !== 'ready' || now === null) return null;
    if (last?.of !== titles || last.in !== now) {
      const { count, isWhole } = cardsOf(titles, now);
      const is = {
        ...titles.reading,
        isWhole: isWhole || (now.open.row.by === 'best' && count >= topCards),
        over: now.open.row.by === 'all' ? older : undefined,
      };
      last = { of: titles, in: now, is };
    }
    return last.is;
  };
}

/** The entry of the titles whose year or language nobody knows yet, while the home server sorts. */
const isBeingSorted = ({ open: { place, row }, isSorting }: OriginRail): boolean =>
  isSorting && (row.by === 'undated' || place === 'unsaid');

/** The wall's facts have room for so many letters (38rem of `type-title-2`): what comes after is cut. */
const WALL_LETTERS = 39;

/** What the wall adds to the words of every rail. */
function sayOf(
  names: OriginNames,
  model: BrowseModel,
  visit: OriginRailVisit,
  ctx: AppContext,
): (
  words: Parameters<NonNullable<BrowseModel['origins']>['say']>[0],
  poster?: number,
) => typeof words {
  return (words, poster) => {
    const origin = originOf(model.selected.get());
    const now = railOf(visit);
    if (origin === undefined || now === null) return words;
    const { t, format } = ctx.i18n.translator.get();
    const facts = (...all: readonly string[]): string =>
      all.filter((each) => each !== '').join(' · ');
    if (poster !== undefined) {
      if (!isTop(origin)) return words;
      return { ...words, facts: facts(names.say().rank(format.number(poster + 1)), words.facts) };
    }
    const on = names.filters(now.filters, origin.place, t);
    const after = facts(words.facts, isBeingSorted(now) ? names.say().sorting : '');
    const whole = facts(on?.whole ?? '', after);
    // The number is said nowhere else: the filters are said as on the rail before it is cut.
    const isLong = on !== null && whole.length > WALL_LETTERS;
    return { ...words, facts: isLong ? facts(on.short, after) : whole };
  };
}

/** What the page of touch and of the laptop is made over (./origins-page.tsx). */
export interface PageHost {
  readonly ctx: AppContext;
  readonly names: OriginNames;
  readonly visit: OriginRailVisit;
  /** What the service can filter by, in the order of the sheet. */
  readonly genres: OriginFilters['genres'];
  readonly apply: (filters: OriginFilters) => void;
  readonly model: BrowseModel;
  readonly enter: (place: OriginPlace) => void;
  /** The provider's own categories. */
  readonly toProvider: () => void;
}

/** `makePage`: off the TV. The filters are then a key of the page, and no row of the rail. */
export function createOriginsModel(
  ctx: AppContext,
  shared: BrowseShared,
  section: BrowseSection,
  deps: Omit<SalonModelDeps, 'other'>,
  { lists, visit }: { readonly lists: OriginLists; readonly visit: OriginRailVisit },
  params: RouteParams,
  makePage?: (host: PageHost) => OriginsPage,
): BrowseModel {
  const { kind } = section;
  const names = createOriginNames(ctx.i18n, kind);
  const isTv = makePage === undefined;
  const rows = createOriginRows(names, isTv);
  let enter: (change: () => void) => string = () => '';
  /** Another value each time the remote is to go to the open row. */
  const toOpen = writable<object | null>(null);
  const goToOpen = (): void => toOpen.set({});
  const apply = (filters: OriginFilters): void => void enter(() => visit.filter(filters));
  const filter = (): void => {
    const rail = railOf(visit);
    if (rail === null) return;
    const { genres } = lists;
    openFilters(ctx.overlays, { kind, names, visit, rail, genres, apply }, goToOpen);
  };
  const model = createSalonModel(
    ctx,
    shared,
    section,
    {
      ...deps,
      other: {
        name: 'origins',
        makeRail: (host) =>
          createOriginRail(host, visit, rows, {
            onEnter: (given) => void (enter = given),
            openFilters: filter,
          }),
        follow: visit.state,
        readingOf: readings(lists, visit, () => names.say().older[kind]),
      },
    },
    params,
  );
  const goTo = (place: OriginPlace): string => enter(() => visit.enter(place));
  const places = createPlaces(names, visit, goTo, toOpen, isTv);
  const page = makePage?.({
    ...{ ctx, names, visit, apply, model },
    genres: lists.genres,
    enter: (place) => void goTo(place),
    toProvider: deps.toProvider,
  });
  const say = sayOf(names, model, visit, ctx);
  const openId = (): string | undefined => railOf(visit)?.open.id;
  /** The rail, while what is open is of it: what it says of its open entry says nothing of Favourites. */
  const ruling = (): OriginRail | null =>
    originOf(model.selected.get()) === undefined ? null : railOf(visit);
  return {
    ...model,
    // Under Favourites too: Back finds the language that was open behind them.
    snapshot: () => ({ ...(model.snapshot?.() as object), origin: openId() }),
    useLanguages: places.useLanguages,
    origins: {
      follow: places.follow,
      say: (words, poster, language) =>
        (language === undefined ? null : places.say(language, ctx.i18n.translator.get().t)) ??
        say(words, poster),
      hold(id) {
        const rows = model.rail.get();
        const row = rows.s === 'ready' ? rows.shown.find((each) => each.id === id) : undefined;
        if (originOf(row) === undefined) return false;
        if (model.selected.get()?.id !== id) model.select(id);
        filter();
        return true;
      },
      sorting() {
        const now = ruling();
        return now !== null && isBeingSorted(now) ? names.say().sorting : null;
      },
      ...(page && { page }),
      away: () => names.say().away,
      empty() {
        const now = ruling();
        if (now === null) return null;
        const words = names.say();
        const { t } = ctx.i18n.translator.get();
        if (isFiltered(now.filters, now.open.place)) {
          return {
            text: words.nothing(names.entry(now.open, t)),
            action: {
              label: words.clear,
              // The key goes, and the rows that come back with the films push the open one down.
              onPress() {
                apply(NO_FILTERS);
                goToOpen();
              },
            },
          };
        }
        return isBeingSorted(now) ? { text: words.sorts[kind] } : null;
      },
    },
    dispose() {
      const origin = openId();
      model.dispose();
      const left = shared.visits[kind];
      if (left !== undefined) shared.visits[kind] = { ...left, origin };
    },
  };
}
