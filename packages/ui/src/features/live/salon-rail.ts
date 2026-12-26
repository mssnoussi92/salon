// The rows of the rail over Salon's own categories (US-72; ADR-0024 §2), pure, for every look: Favourites
// while there are some, a language's entries after the other's, the language said over the first, the Arab
// countries under the entry that is open when its lists name two or more (OD-30), under Live TV's "Others"
// its lists by their providers' names, under a year the genres that the home server has counted, the adult
// entry, and last the way to the providers' list.
import type { CategoryGroup, SalonEntry, SalonRail, SalonRow } from '@salon/core/app';
import { salonCategoryOf, THEMES_OF, type SalonGroup } from '@salon/core/domain';
import { isolate } from '../../i18n/bidi.ts';
import type { RailEntry } from './grouped-rail.ts';
import type { SalonLanguage } from './live-view.ts';
import { FAVOURITES_ID } from './lists.ts';
import { salonName, shortName } from './salon-words.ts';

/** A row of it: Favourites and the last one have no entry. */
export interface SalonRailEntry extends RailEntry {
  readonly entry: SalonEntry | null;
  /** The filter that a row under the entry is; absent: the entry itself. */
  readonly by?: SalonRow;
}

export const FAVOURITES_ROW: SalonRailEntry = {
  id: FAVOURITES_ID,
  name: '',
  group: null,
  entry: null,
};

/** The way to the providers' list. Never an entry's ID, nor a provider's. */
export const TO_PROVIDER: SalonRailEntry = {
  id: ':provider',
  name: '',
  salon: { name: (t) => t('live.salon.to.provider'), isWay: true, head: null },
  group: null,
  entry: null,
};

/** The entry of a row's ID: a country's row is `live/ar/general/eg`, under `live/ar/general`. */
export const entryIdOf = (rowId: string): string => rowId.split('/').slice(0, 3).join('/');

/** An entry that didn't change is the same object, and so is its row: a list draws nothing again. */
const rowOfEntry = new WeakMap<SalonEntry, SalonRailEntry>();
const rowsUnder = new WeakMap<SalonEntry, readonly SalonRailEntry[]>();
/** The same row at the head of its language. */
const headOfRow = new WeakMap<SalonRailEntry, SalonRailEntry>();

/** `group` null: only the home server's index can fill it. The row itself is null when nothing can. */
export function rowOf(entry: SalonEntry): SalonRailEntry | null {
  const { category, lists, where } = entry;
  if (lists === null && where === null) return null;
  let row = rowOfEntry.get(entry);
  if (row === undefined) {
    row = {
      id: category.id,
      name: '',
      salon: { name: salonName(category), short: shortName(category), of: category },
      group: lists,
      entry,
    };
    rowOfEntry.set(entry, row);
  }
  return row;
}

const isCountry = (
  row: SalonRow,
): row is SalonRow & { readonly by: { readonly by: 'country' }; readonly lists: CategoryGroup } =>
  row.by.by === 'country' && row.lists !== null;

/** Live TV's "Others", from two lists on: one alone is the entry itself. */
function listsIn({ category, narrowBy }: SalonEntry): readonly (SalonRow & Lists)[] {
  if (category.kind !== 'live') return [];
  const rows = narrowBy.filter(
    (row): row is SalonRow & Lists => row.by.by === 'list' && row.lists !== null,
  );
  return rows.length > 1 ? rows : [];
}

interface Lists {
  readonly lists: CategoryGroup;
}

/**
 * The rows under an entry that its lists say, each a filter with some of them: the countries they name,
 * then in "Others" each list, by its provider's name.
 */
export function filtersOf(entry: SalonEntry): readonly SalonRailEntry[] {
  let rows = rowsUnder.get(entry);
  if (rows === undefined) {
    const { category } = entry;
    const under = (
      row: SalonRow & Lists,
      id: string,
      name: ReturnType<typeof salonName>,
    ): SalonRailEntry => ({
      id,
      name: '',
      salon: { name, isUnder: true, of: category },
      group: row.lists,
      entry,
      by: row,
    });
    const whole = salonName(category);
    rows = [
      ...entry.narrowBy
        .filter(isCountry)
        .map((row) => under(row, row.lists.key, salonName(category, row.by))),
      ...listsIn(entry).map((row) =>
        under(row, `${category.id}/${row.lists.key}`, (t, inRail) =>
          inRail ? row.lists.name : `${whole(t, false)} · ${isolate(row.lists.name)}`,
        ),
      ),
    ];
    rowsUnder.set(entry, rows);
  }
  return rows;
}

/** A row that didn't change is the same object, for the entry of now. */
const rowOfGenre = new WeakMap<SalonRow, SalonRailEntry>();

/** The genres under a year: no list says them, so each is a question to the home server. */
export function genresOf(entry: SalonEntry, rows: readonly SalonRow[]): readonly SalonRailEntry[] {
  const { category } = entry;
  return rows.flatMap((row) => {
    const { by } = row;
    if (by.by !== 'theme') return [];
    let known = rowOfGenre.get(row);
    if (known?.entry !== entry) {
      known = {
        id: `${category.id}/${by.id}`,
        name: '',
        salon: { name: salonName(category, by), isUnder: true, of: category },
        group: null,
        entry,
        by: row,
      };
      rowOfGenre.set(row, known);
    }
    return [known];
  });
}

/** The genre that a row's ID names under a year, when nobody has counted it here: Back brings it back. */
export function genreNamed(rowId: string): SalonRow | undefined {
  const category = salonCategoryOf(entryIdOf(rowId));
  const [, , , named] = rowId.split('/');
  if (typeof category?.about !== 'number') return undefined;
  const id = THEMES_OF[category.kind].find((theme) => theme === named);
  return id === undefined ? undefined : { by: { by: 'theme', id }, lists: null };
}

/** The genres known under each entry, by its ID. */
export type KnownGenres = ReadonlyMap<string, readonly SalonRow[]>;
const NO_GENRES: KnownGenres = new Map();

export const salonEntriesOf = ({ blocks, adult }: SalonRail): readonly SalonEntry[] => [
  ...blocks.flatMap(({ entries }) => entries),
  ...(adult === null ? [] : [adult]),
];

/** `row` with its language said over it; the entries of none ("Adult", the years) have a line or nothing. */
function atHead(row: SalonRailEntry, head: SalonLanguage | null): SalonRailEntry {
  let known = headOfRow.get(row);
  if (known === undefined) {
    known = { ...row, ...(row.salon && { salon: { ...row.salon, head } }) };
    headOfRow.set(row, known);
  }
  return known;
}

/** The rows of now; `open`: the ID of the row that is open. */
export function salonRows(
  rail: SalonRail,
  open: string | null,
  withFavourites: boolean,
  genres: KnownGenres = NO_GENRES,
): readonly SalonRailEntry[] {
  const openEntry = open === null ? null : entryIdOf(open);
  let said: SalonGroup | null = null;
  const entries = salonEntriesOf(rail).flatMap((entry) => {
    const plain = rowOf(entry);
    if (plain === null) return [];
    const { group } = entry.category;
    const isFirst = group !== said && (group !== 'all' || said !== null);
    if (isFirst) said = group;
    const row = isFirst ? atHead(plain, group === 'all' ? null : group) : plain;
    return row.id === openEntry
      ? [row, ...filtersOf(entry), ...genresOf(entry, genres.get(row.id) ?? [])]
      : [row];
  });
  const shown = withFavourites ? [FAVOURITES_ROW, ...entries] : entries;
  return shown.length === 0 ? shown : [...shown, TO_PROVIDER];
}
