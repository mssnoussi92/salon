// Test support for the rail by language and by year (UI-22): a stand-in for the service of core/app/salon/
// origins, over ./salon.test-support.ts's cards. It answers as the real one: `hold` and `enter` change the
// state within the call, an entry that didn't change is the same object, and a place opens on the same row
// when it has it. With filters every row opens another list, under `‹its ID› ‹the filters›`, and the rows
// that lists' names make are gone. Each test says what a place has. Placeholders only: every title is made up. Imported by
// tests only.
import type {
  OriginEntry,
  OriginEntryId,
  OriginFilters,
  OriginPlace,
  OriginRail,
  OriginRailState,
  OriginRailVisit,
  OriginRow,
  SalonRailState,
} from '@salon/core/app';
import { NO_FILTERS, ORIGIN_GENRES, TOP_CARDS } from '@salon/core/app';
import { salonCategoryOf, type ThemeId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import {
  BACKUP,
  fakeTitles,
  filmsOf,
  group,
  MONDAY,
  sharedFilm,
  together,
  type Together,
} from './grouped.test-support.ts';
import { isByLanguage } from './origins-words.ts';
import {
  cardFor,
  fakeSalonTitles,
  titlesOf,
  type FakeSalonTitles,
  type FilteredEntry,
} from './salon.test-support.ts';
import { sync } from './test-support.tsx';
import type { BrowseKind, OriginLists, SalonTitleLists } from './types.ts';

const year = (n: number): OriginRow => ({ by: 'years', from: n, to: n });
const decade = (n: number): OriginRow => ({ by: 'years', from: n, to: n + 9 });
const theme = (of: ThemeId): OriginRow => ({ by: 'theme', theme: of });

/** Every row that a place can have, in its order, in 2027: thirty with Favourites and the Top 500. */
export const ROWS: readonly OriginRow[] = [
  { by: 'all' },
  { by: 'best' },
  ...[2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020].map(year),
  ...[2010, 2000, 1990, 1980, 1970, 1960, 1950].map(decade),
  { by: 'before', year: 1950 },
  { by: 'undated' },
  ...(['ramadan', 'platform', 'saga', 'uhd', 'music', 'sport', 'shows', 'adult'] as const).map(
    theme,
  ),
];

/** A country has no row that a list's name alone says. */
const OF_COUNTRY = ROWS.filter(({ by }) => by !== 'theme');
const OF_ALL = ROWS.filter(({ by }) => by !== 'best');

export const PLACES: readonly OriginPlace[] = [
  'all',
  'ar',
  'ar/egypt',
  'ar/tunisia',
  'ar/gulf',
  'ar/levant',
  'fr',
  'en',
  'turkish',
  'asian',
  'indian',
  'spanish',
  'other',
  'sub',
  'dub-ar',
  'unsaid',
];

const keyOf = (row: OriginRow): string => {
  switch (row.by) {
    case 'years':
      return row.from === row.to ? String(row.from) : `${String(row.from)}-${String(row.to)}`;
    case 'before':
      return `before-${String(row.year)}`;
    case 'theme':
      return row.theme;
    default:
      return row.by;
  }
};

/** ` comedy 7 ar`: what an entry's ID is followed by while they are on. */
const byThem = ({ genres, ratingMin, availableIn }: OriginFilters): string =>
  [...genres, ratingMin, availableIn]
    .flatMap((each) => (each === null ? [] : [` ${String(each)}`]))
    .join('');

export interface FakeOrigins {
  /** What the screens are given, with today's rail beside it. */
  readonly salon: FakeSalonTitles & SalonTitleLists;
  /** The ID of a row: `movie/from/ar/2026`. */
  readonly id: (place: OriginPlace, row: string) => OriginEntryId;
  /** The rail of now; throws while it isn't there. */
  readonly rail: () => OriginRail;
  /** The service says something else: another state, or other facts of the same rail. */
  set(state: OriginRailState | Partial<OriginRail>): void;
  /** Somebody joins or leaves: every entry is made anew, over the same filters. */
  takePart(facts?: Partial<OriginRail>): void;
  /** As the screen asks for them, without its presses. */
  choose(filters: OriginFilters): void;
  enter(place: OriginPlace): void;
  /** From now on a place has these rows. */
  give(place: OriginPlace, rows: readonly OriginRow[]): void;
  /** Where each visit was opened, in turn, and how many are open. */
  readonly opened: readonly (string | null)[];
  readonly visits: { readonly now: number };
  /** The filters asked for, in turn. */
  readonly filtered: readonly OriginFilters[];
  /** What was held, in turn. */
  readonly held: readonly string[];
  readonly retried: { readonly times: number };
  /** Whether `cardsOf` says that the cards are a total. */
  isWhole: boolean;
}

export function fakeOrigins(
  o: {
    readonly kind?: BrowseKind;
    readonly places?: readonly OriginPlace[];
    /** What is open at the first opening: All years of Arabic by default, as the service has it. */
    readonly place?: OriginPlace;
    readonly start?: string;
    /** What the service says first; the rail at once when it is absent. */
    readonly first?: OriginRailState;
    /** Today's rail. */
    readonly today?: SalonRailState;
    readonly facts?: Partial<OriginRail>;
    /** With one saved account: the lists over it, as `SalonTitleLists.across`. */
    readonly across?: ReturnType<typeof together>;
  } = {},
): FakeOrigins {
  const kind = o.kind ?? 'movie';
  const places = o.places ?? PLACES;
  const salon = fakeSalonTitles(o.today);
  const given = new Map<OriginPlace, readonly OriginRow[]>();
  let known = new Map<string, OriginEntry>();
  let filters = o.facts?.filters ?? NO_FILTERS;
  const id = (place: OriginPlace, row: string): OriginEntryId => `${kind}/from/${place}/${row}`;

  function entry(place: OriginPlace, row: OriginRow): OriginEntry {
    const of = id(place, keyOf(row));
    let made = known.get(of);
    if (made === undefined) {
      const about = row.by === 'theme' ? row.theme : 'general';
      const named = salonCategoryOf(`${kind}/ar/${about}`);
      if (named === undefined) throw new Error(`no category ${about}`);
      const opens = {
        category: { ...named, id: of },
        lists: null,
        where: {},
        narrowBy: [],
        folded: [],
        filteredBy: byThem(filters),
      } as unknown as FilteredEntry;
      made = { id: of, place, row, opens };
      known.set(of, made);
    }
    return made;
  }
  const rowsOf = (place: OriginPlace): readonly OriginEntry[] =>
    (given.get(place) ?? (place === 'all' ? OF_ALL : place.startsWith('ar/') ? OF_COUNTRY : ROWS))
      .filter(({ by }) => by !== 'theme' || filters === NO_FILTERS)
      .map((row) => entry(place, row));

  const top = entry('all', { by: 'best' });
  const open = (place: OriginPlace, row: string, before?: OriginRail): OriginRail => {
    const entries = rowsOf(place);
    const first = entries[0];
    if (first === undefined) throw new Error('a place without All years');
    return {
      places,
      top,
      availableIn: [],
      isAsking: false,
      isSorting: false,
      isAway: false,
      byNames: [],
      notes: [],
      ...o.facts,
      ...before,
      // As the service: none in those two.
      ...(isByLanguage(place) && { availableIn: [] }),
      filters,
      place,
      entries,
      open: entries.find((each) => keyOf(each.row) === row) ?? first,
    };
  };

  const ready = (at: string | null): OriginRailState => {
    const [, , ...rest] = (at ?? id(o.place ?? 'ar', o.start ?? 'all')).split('/');
    const row = rest.pop() ?? 'all';
    const place = PLACES.find((each) => each === rest.join('/')) ?? 'ar';
    const isTop = at === top.id;
    const rail = open(isTop ? 'ar' : place, row);
    return { s: 'ready', rail: isTop ? { ...rail, open: top } : rail };
  };

  const state = writable<OriginRailState>(o.first ?? ready(null));
  const opened: (string | null)[] = [];
  const filtered: OriginFilters[] = [];
  const held: string[] = [];
  const visits = { now: 0 };
  const retried = { times: 0 };
  const railNow = (): OriginRail => {
    const now = state.get();
    if (now.s !== 'ready') throw new Error(`the rail is ${now.s}`);
    return now.rail;
  };

  const enter = (place: OriginPlace): void => {
    const rail = railNow();
    state.set({ s: 'ready', rail: open(place, keyOf(rail.open.row), rail) });
  };
  const filter = (next: OriginFilters): void => {
    filtered.push(next);
    filters = byThem(next) === '' ? NO_FILTERS : next;
    known = new Map();
    const rail = railNow();
    const best = entry('all', { by: 'best' });
    const now = open(rail.place, keyOf(rail.open.row), { ...rail, top: best });
    state.set({ s: 'ready', rail: rail.open.id === top.id ? { ...now, open: best } : now });
  };

  const visitOf = (at: string | null): OriginRailVisit => {
    opened.push(at);
    visits.now += 1;
    if (state.get().s === 'ready') state.set(ready(at));
    return {
      state,
      hold(of) {
        held.push(of);
        const rail = railNow();
        const found = [rail.top ?? top, ...rail.entries].find((each) => each.id === of);
        if (found !== undefined) state.set({ s: 'ready', rail: { ...rail, open: found } });
      },
      enter,
      filter,
      retry: () => void (retried.times += 1),
      close: () => void (visits.now -= 1),
    };
  };

  const origins: OriginLists = {
    rails: {
      movie: { open: (at) => visitOf(at ?? null) },
      series: { open: (at) => visitOf(at ?? null) },
    },
    cardsOf: (titles) => ({
      count: titles.s === 'ready' ? titles.rows.length : 0,
      isWhole: fake.isWhole && titles.s === 'ready' && titles.reading.rest === 'none',
    }),
    genres: ORIGIN_GENRES,
    topCards: TOP_CARDS,
  };
  const across = o.across?.across.loaded() ?? undefined;
  const fake: FakeOrigins = {
    salon: { ...salon, origins, ...(across === undefined ? {} : { across }) },
    id,
    rail: railNow,
    set: (next) =>
      sync(() => state.set('s' in next ? next : { s: 'ready', rail: { ...railNow(), ...next } })),
    takePart(facts) {
      known = new Map();
      const now = railNow();
      const top = entry('all', { by: 'best' });
      fake.set({ ...open(now.place, keyOf(now.open.row), { ...now, top }), ...facts });
    },
    choose: (next) => sync(() => filter(next)),
    enter: (place) => sync(() => enter(place)),
    give(place, rows) {
      given.set(place, rows);
      const now = state.get();
      if (now.s === 'ready' && now.rail.place === place) {
        sync(() => state.set({ s: 'ready', rail: { ...now.rail, entries: rowsOf(place) } }));
      }
    },
    opened,
    visits,
    filtered,
    held,
    retried,
    isWhole: true,
  };
  return fake;
}

/** Eighty films: the first is in two accounts. */
export const FILMS = [
  cardFor(sharedFilm(MONDAY, 90, { rating: 8.64 }), [MONDAY, BACKUP]),
  ...filmsOf(MONDAY, 79).map((item) => cardFor(item)),
];

/** Every entry of every place answered, each with the same eighty films. */
export function answered(o: Parameters<typeof fakeOrigins>[0] = {}): FakeOrigins {
  const fake = fakeOrigins(o);
  const kind: BrowseKind = o.kind ?? 'movie';
  const rows = ['all', 'best', 'before-1950', 'undated'];
  for (const row of ROWS) {
    if (row.by === 'theme') rows.push(row.theme);
    if (row.by === 'years') {
      const { from, to } = row;
      rows.push(from === to ? String(from) : `${String(from)}-${String(to)}`);
    }
  }
  for (const place of PLACES) {
    for (const row of rows) {
      fake.salon.setTitles(`${kind}/from/${place}/${row}`, titlesOf(FILMS));
    }
  }
  return fake;
}

/** Two accounts, whose own list has two categories. */
export function accounts(): Together {
  const titles = fakeTitles();
  titles.rail.mockResolvedValue({
    groups: [group('Westerns', { n: 3, in: [MONDAY] }), group('Dramas', { n: 4, in: [BACKUP] })],
    notes: [],
  });
  titles.items.mockImplementation(({ accountId }) =>
    Promise.resolve(filmsOf(accountId === MONDAY.id ? MONDAY : BACKUP, 3)),
  );
  return together({ titles });
}
