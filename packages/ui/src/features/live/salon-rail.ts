// The rows of the rail over Salon's own categories (US-72; ADR-0024 §2), pure, for every look: Favourites
// while there are some, a language's entries after the other's, the Arab countries under the entry that is
// open when its lists name two or more (OD-30), the adult entry, and last the way to the providers' list.
import type { CategoryGroup, SalonEntry, SalonRail, SalonRow } from '@salon/core/app';
import type { RailEntry } from './grouped-rail.ts';
import { FAVOURITES_ID } from './lists.ts';
import { salonName } from './salon-words.ts';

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
  salon: { name: (t) => t('live.salon.to.provider'), isWay: true },
  group: null,
  entry: null,
};

/** The entry of a row's ID: a country's row is `live/ar/general/eg`, under `live/ar/general`. */
export const entryIdOf = (rowId: string): string => rowId.split('/').slice(0, 3).join('/');

/** An entry that didn't change is the same object, and so is its row: a list draws nothing again. */
const rowOfEntry = new WeakMap<SalonEntry, SalonRailEntry>();
const rowsOfCountries = new WeakMap<SalonEntry, readonly SalonRailEntry[]>();

/** `group` null: only the home server's index can fill it. The row itself is null when nothing can. */
export function rowOf(entry: SalonEntry): SalonRailEntry | null {
  const { category, lists, where } = entry;
  if (lists === null && where === null) return null;
  let row = rowOfEntry.get(entry);
  if (row === undefined) {
    row = { id: category.id, name: '', salon: { name: salonName(category) }, group: lists, entry };
    rowOfEntry.set(entry, row);
  }
  return row;
}

const isCountry = (
  row: SalonRow,
): row is SalonRow & { readonly by: { readonly by: 'country' }; readonly lists: CategoryGroup } =>
  row.by.by === 'country' && row.lists !== null;

/** The countries under an entry: a filter, each with those lists of the entry that name it. */
export function countriesOf(entry: SalonEntry): readonly SalonRailEntry[] {
  let rows = rowsOfCountries.get(entry);
  if (rows === undefined) {
    const { category } = entry;
    rows = entry.narrowBy.filter(isCountry).map((row) => ({
      id: row.lists.key,
      name: '',
      salon: { name: salonName(category, row.by.id), isUnder: true },
      group: row.lists,
      entry,
      by: row,
    }));
    rowsOfCountries.set(entry, rows);
  }
  return rows;
}

export const salonEntriesOf = ({ blocks, adult }: SalonRail): readonly SalonEntry[] => [
  ...blocks.flatMap(({ entries }) => entries),
  ...(adult === null ? [] : [adult]),
];

/** The rows of now; `open`: the ID of the row that is open. */
export function salonRows(
  rail: SalonRail,
  open: string | null,
  withFavourites: boolean,
): readonly SalonRailEntry[] {
  const openEntry = open === null ? null : entryIdOf(open);
  const entries = salonEntriesOf(rail).flatMap((entry) => {
    const row = rowOf(entry);
    if (row === null) return [];
    return row.id === openEntry ? [row, ...countriesOf(entry)] : [row];
  });
  const shown = withFavourites ? [FAVOURITES_ROW, ...entries] : entries;
  return shown.length === 0 ? shown : [...shown, TO_PROVIDER];
}
