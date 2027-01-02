// The rail of films and series by language and by year as the screens get it (US-74; 05 §4.7.1), from
// what each account has: which places and rows there are, and what each row opens. No request here.
import {
  salonCategory,
  type AccountId,
  type FilmYear,
  type SalonChoices,
  type SalonGroup,
  type SmartKind,
  type ThemeId,
} from '../../../domain/index.ts';
import type { CategoryGroup } from '../../sources/types.ts';
import type { SalonEntry, SalonRails } from '../types.ts';
import { heldByNames, inAll, listsIn, listsSaying, type Held, type NamedList } from './held.ts';
import {
  hasFilter,
  idOf,
  isByLanguage,
  isSameRow,
  LIST_THEMES,
  placesInOrder,
  rowsOf,
  whereOfFilters,
  whereOfRow,
  type OriginAt,
  type RailWhere,
} from './places.ts';
import type { OriginEntry, OriginFilters, OriginPlace, OriginRail, OriginRow } from './types.ts';

/** What is known of an account: its index's answer, `names` for its lists' alone, `nobody` not even them. */
export type Said = Held | 'names' | 'nobody';

/** The answers to one question that are drawn. */
export interface Drawn {
  readonly filters: OriginFilters;
  readonly where: RailWhere;
  readonly said: ReadonlyMap<AccountId, Said>;
}

/** What the rows are made of now. */
export interface RowFacts {
  /** The question for the whole rail. */
  readonly main: Drawn;
  /** Of a place by language, its own question; null: nobody has answered it yet. */
  readonly own: Drawn | null;
  /** The filters that are on, which `main` may not have been asked with yet: what the entries open with. */
  readonly filters: OriginFilters;
  readonly place: OriginPlace;
  /** The row that is open: in `place`, or the Top 500. */
  readonly open: OriginAt;
  /** Nothing more comes, so an open row that no account has is empty. */
  readonly isWhole: boolean;
}

export interface RowsDeps {
  readonly year: () => FilmYear;
  readonly choices: () => Pick<SalonChoices, 'languages' | 'hidden'>;
  readonly saying: SalonRails['saying'];
  /** The account's lists by what their names say. */
  readonly named: (id: AccountId) => readonly NamedList[];
}

const TOP: OriginAt = { place: 'all', row: { by: 'best' } };
const isSameAt = (a: OriginAt, b: OriginAt): boolean =>
  a.place === b.place && isSameRow(a.row, b.row);
export const isTop = (at: OriginAt): boolean => isSameAt(at, TOP);

/** Whose lists by theme a place has (US-72). The others say more than a list's name does. */
const GROUPS: readonly OriginPlace[] = ['all', 'ar', 'fr', 'en', 'sub', 'unsaid', 'other'];

/** Where a row stands between the others, whether or not it has a title. */
function rankOf(row: OriginRow): number {
  if (row.by === 'all') return 0;
  if (row.by === 'best') return 1;
  if (row.by === 'years') return 10_000 - row.to;
  if (row.by === 'before') return 10_001 - row.year;
  if (row.by === 'undated') return 20_000;
  return row.theme === 'adult' ? 40_000 : 30_000 + LIST_THEMES.indexOf(row.theme);
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);

const isSameOpening = (a: SalonEntry, b: SalonEntry): boolean =>
  JSON.stringify(a.where) === JSON.stringify(b.where) &&
  sameList(a.lists?.members ?? [], b.lists?.members ?? []);

interface MadeOf {
  readonly parts: readonly unknown[];
  /** The accounts that an index answers for. */
  readonly who: string;
  /** What the names of lists say of each place, once it was asked for. */
  readonly named: Map<OriginPlace, readonly NamedList[]>;
}

export function createRows(kind: SmartKind, deps: RowsDeps) {
  /** By ID, as last given: one that didn't change stays the same object. `of`: what it was made of. */
  const given = new Map<string, { readonly entry: OriginEntry; readonly of: MadeOf }>();
  const byNames = new WeakMap<
    readonly NamedList[],
    { readonly where: RailWhere; readonly held: Held }
  >();

  function heldOf(id: AccountId, said: Said, where: RailWhere): readonly Held[] {
    if (said === 'nobody') return [];
    if (said !== 'names') return [said];
    const lists = deps.named(id);
    const before = byNames.get(lists);
    if (before?.where === where) return [before.held];
    const held = heldByNames(lists, where);
    byNames.set(lists, { where, held });
    return [held];
  }
  const allIn = ({ said, where }: Drawn): readonly Held[] =>
    [...said].flatMap(([id, one]) => heldOf(id, one, where));

  const isThere = (all: readonly Held[], place: OriginPlace): boolean =>
    isByLanguage(place)
      ? all.some((held) => held.languages.has(place))
      : all.some((held) => held.places.has(place));

  /** What only the names of lists say: not inside a country, and not beside a filter. */
  function themesIn(
    place: OriginPlace,
    { filters }: Drawn,
    all: readonly Held[],
  ): readonly SalonEntry[] {
    if (place.startsWith('ar/') || hasFilter(filters)) return [];
    const { hidden } = deps.choices();
    const adults = deps.saying('all', ['adult']);
    const isMarked = adults.length === 0 && all.some(({ markedAdult }) => markedAdult);
    const category = salonCategory(kind, 'all', 'adult');
    const marked: SalonEntry = { category, lists: null, where: null, narrowBy: [], folded: [] };
    return [
      ...(GROUPS.includes(place) ? deps.saying(place as SalonGroup, LIST_THEMES) : []),
      ...adults,
      ...(isMarked ? [marked] : []),
    ].filter(({ category: { id } }) => !hidden.includes(id));
  }

  /** The place's rows that have a title, without the Top 500. */
  function rowsIn(
    place: OriginPlace,
    own: Drawn | null,
    all: readonly Held[],
    themes: readonly SalonEntry[],
  ): readonly OriginRow[] {
    const held = isByLanguage(place)
      ? own === null
        ? undefined
        : inAll(allIn(own), 'all')
      : inAll(all, place);
    return [
      ...(held === undefined ? [] : rowsOf(place, held, deps.year())),
      ...themes.map(({ category }): OriginRow => ({
        by: 'theme',
        theme: category.about as ThemeId,
      })),
    ];
  }

  /** What the row opens, by the filters that are on. */
  function openingOf(at: OriginAt, { main, filters }: RowFacts): SalonEntry {
    const id = idOf(kind, at.place, at.row);
    const where = whereOfFilters(kind, filters, at.place);
    const { named } = basisOf({ main, filters });
    const inPlace =
      named.get(at.place) ??
      [...main.said].flatMap(([account, said]) =>
        said === 'names' ? listsIn(deps.named(account), at.place, where) : [],
      );
    named.set(at.place, inPlace);
    const members = listsSaying(inPlace, at.row);
    const lists: CategoryGroup = { key: id, name: members[0]?.category.name ?? '', members };
    return {
      // No category of US-72: the question is `where`, and the words are the row's.
      category: salonCategory(kind, 'all', 'general'),
      lists: members.length === 0 ? null : lists,
      where: whereOfRow(kind, at, filters),
      narrowBy: [],
      folded: [],
      from: { id, ...(at.row.by === 'best' ? { order: 'top' } : {}) },
    };
  }

  /** What every opening is made of: when none of it has changed, none of them has. */
  let madeOf: MadeOf = { parts: [], who: '', named: new Map() };
  function basisOf({ main, filters }: Pick<RowFacts, 'main' | 'filters'>): MadeOf {
    const said = [...main.said];
    const names = said.flatMap(([id, one]) => (one === 'names' ? [deps.named(id)] : []));
    const parts = [main.said, filters, ...names];
    if (!sameList(madeOf.parts, parts)) {
      const who = said.flatMap(([id, one]) => (typeof one === 'object' ? [id] : [])).join();
      madeOf = { parts, who, named: new Map() };
    }
    return madeOf;
  }

  function entryOf(
    at: OriginAt,
    facts: RowFacts,
    themes: readonly SalonEntry[],
    isEmpty: boolean,
  ): OriginEntry {
    const { place, row } = at;
    const id = idOf(kind, place, row);
    const last = given.get(id);
    const before = last?.entry;
    const of = basisOf(facts);
    let opens: SalonEntry;
    if (row.by === 'theme') {
      // One whose lists are gone keeps what it had, for as long as it is held.
      const now = themes.find(({ category }) => category.about === row.theme);
      opens = now ?? before?.opens ?? openingOf(at, facts);
    } else if (before !== undefined && last?.of === of) opens = before.opens;
    else {
      const now = openingOf(at, facts);
      // With one more index the question is the same, and it is asked of one more.
      const isSame =
        before !== undefined && last?.of.who === of.who && isSameOpening(before.opens, now);
      opens = isSame ? before.opens : now;
    }
    const isSame = before?.opens === opens && (before.isEmpty === true) === isEmpty;
    const entry: OriginEntry = isSame
      ? before
      : { id, place, row, opens, ...(isEmpty ? { isEmpty } : {}) };
    given.set(id, { entry, of });
    return entry;
  }

  return {
    rowsNow(
      facts: RowFacts,
    ): Pick<OriginRail, 'places' | 'top' | 'entries' | 'open' | 'availableIn'> {
      const { main, own, place, open, isWhole } = facts;
      const all = allIn(main);
      const { languages } = deps.choices();
      const themes = themesIn(place, main, all);
      const there = rowsIn(place, own, all, themes);
      // All years is known to be there before the years of a place by language are. The open row stays.
      const first: readonly OriginRow[] = there[0]?.by === 'all' ? [] : [{ by: 'all' }];
      const isInRail = !isTop(open) && !isSameRow(open.row, { by: 'all' });
      const isLost = isInRail && !there.some((row) => isSameRow(row, open.row));
      const rows = [...first, ...there, ...(isLost ? [open.row] : [])].sort(
        (a, b) => rankOf(a) - rankOf(b),
      );
      const isEmpty = (row: OriginRow): boolean =>
        isWhole && !there.some((one) => isSameRow(one, row));
      const entries = rows.map((row) => entryOf({ place, row }, facts, themes, isEmpty(row)));
      const isScored = all.some((held) => held.places.get('all')?.scored === true);
      const top = isScored || isTop(open) ? entryOf(TOP, facts, [], !isScored && isWhole) : null;
      const offered = (['ar', 'fr'] as const).filter((one) =>
        all.some(({ languages: has }) => has.has(one) || (one === 'ar' && has.has('dub-ar'))),
      );
      const opened = entries.find(({ row }) => isSameRow(row, open.row));
      return {
        places: placesInOrder(languages).filter((one) => one === place || isThere(all, one)),
        top,
        entries,
        open: (isTop(open) ? top : opened) ?? (entries[0] as OriginEntry),
        availableIn: isByLanguage(place)
          ? []
          : [...offered].sort((a, b) => languages.indexOf(a) - languages.indexOf(b)),
      };
    },

    hasPlace: (place: OriginPlace, main: Drawn): boolean => isThere(allIn(main), place),

    /** Whether a title is known to be there: where one lands. */
    hasRow(at: OriginAt, { main, own }: Pick<RowFacts, 'main' | 'own'>): boolean {
      const all = allIn(main);
      if (isTop(at)) return all.some((held) => held.places.get('all')?.scored === true);
      const rows = rowsIn(at.place, own, all, themesIn(at.place, main, all));
      return rows.some((row) => isSameRow(row, at.row));
    },
  };
}
