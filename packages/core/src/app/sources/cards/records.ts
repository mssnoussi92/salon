// What the household's libraries say of a card (CORE-20; DESIGN.md §8), pure. Records stay as they
// are, one per copy in its own server's library: no store is added and nothing is migrated. They are
// joined as they are read, by the same rule as the grids, and what a person does to a card is written
// to each library that has the title, so an account that goes away takes nothing with it.
import {
  cardMatchOf,
  itemKeyOf,
  itemTitleOf,
  type CardMatch,
  type ItemKey,
  type LibraryKey,
  type LibrarySnapshot,
  type MatchingRules,
  type Progress,
} from '../../../domain/index.ts';
import type { OnAccount } from '../../library/accounts-library.ts';
import { itemOfRecord } from '../../library/snapshot.ts';
import type { AccountItem } from '../types.ts';
import { createCardJoin, type KeyedCopy } from './join.ts';
import type { TitleCard, TitleRecords } from './types.ts';

/** A record as it is joined: an episode's says its place (`Progress`). */
type Joinable = LibrarySnapshot & Pick<Partial<Progress>, 'season' | 'episode' | 'seriesId'>;

/** What stands between a series' title and the episode's own place in a saved title. */
const EPISODE_SEPARATOR = ' · ';
/** How every screen wrote that place before a record had fields for it. */
const OLDER_PLACE = /^S(\d{2,})E(\d{2,})$/;

/** What an episode's record says of its series, and which episode it is. */
interface EpisodeSaid {
  readonly series: string;
  readonly place: string | null;
  /**
   * It has neither the place nor the year: saved before a record said them (DESIGN.md §12, PR 0). Not
   * the same as a series without a year: nobody wrote down that there was one.
   */
  readonly older: boolean;
}

/**
 * The place is the record's `season` and `episode`, never the text: how the screens write an
 * episode's name may change. Only an older record's text is read, which was written in one way.
 */
function episodeSaidBy({ snapshot, season, episode }: Joinable): EpisodeSaid | null {
  const end = snapshot.title.lastIndexOf(EPISODE_SEPARATOR);
  if (end <= 0) return null;
  const series = snapshot.title.slice(0, end);
  if (season !== undefined && episode !== undefined) {
    return { series, place: `${String(season)}|${String(episode)}`, older: false };
  }
  const code = OLDER_PLACE.exec(snapshot.title.slice(end + EPISODE_SEPARATOR.length));
  return {
    series,
    place: code === null ? null : `${String(Number(code[1]))}|${String(Number(code[2]))}`,
    older: snapshot.year === undefined,
  };
}

/** The key of an episode's series in its own library, when its record says it. */
function seriesKeyOf({ libraryKey, seriesId, snapshot }: Joinable): ItemKey | null {
  const id = seriesId ?? snapshot.seriesId ?? '';
  return id === '' ? null : itemKeyOf(libraryKey, 'series', id);
}

const seriesMatchOf = (
  { snapshot }: Joinable,
  title: string,
  rules: MatchingRules | undefined,
): CardMatch | null =>
  cardMatchOf(
    {
      kind: 'series',
      name: title,
      title,
      ...(snapshot.year === undefined ? {} : { year: snapshot.year }),
    },
    snapshot.langTags ?? [],
    rules,
  );

/** The series that the libraries know, for the records that don't say its year. */
type KnownSeries = (record: Joinable, title: string) => CardMatch | null;

/**
 * Which series an older episode is of: the one that its library knows by the same ID, a series without
 * a year too, else the only one known by that title with its year. Null when two are known (1984 and
 * 2021), or none.
 */
function knownSeriesOf(
  records: readonly Joinable[],
  rules: MatchingRules | undefined,
): KnownSeries {
  const byKey = new Map<ItemKey, CardMatch>();
  const byTitle = new Map<string, CardMatch | null>();
  for (const record of records) {
    const { kind, itemKey, snapshot } = record;
    if (kind !== 'episode' && kind !== 'series') continue;
    const said = kind === 'series' ? null : episodeSaidBy(record);
    const title = kind === 'series' ? snapshot.title : said?.series;
    const match = title === undefined ? null : seriesMatchOf(record, title, rules);
    // An older episode without a year says nothing of its series: not that it has none.
    if (match === null || (!match.dated && said?.older === true)) continue;
    const key = kind === 'series' ? itemKey : seriesKeyOf(record);
    if (key !== null && (match.dated || !byKey.has(key))) byKey.set(key, match);
    if (!match.dated) continue;
    const other = byTitle.get(match.title);
    byTitle.set(match.title, other === undefined || other?.key === match.key ? match : null);
  }
  return (record, title) => {
    const key = seriesKeyOf(record);
    const own = key === null ? undefined : byKey.get(key);
    if (own !== undefined) return own;
    const match = seriesMatchOf(record, title, rules);
    return match === null ? null : (byTitle.get(match.title) ?? null);
  };
}

/** How records are read to be joined. */
interface Reading {
  /** An episode stands for its series: Up next, and what a card of Series is begun by. */
  readonly seriesOnly: boolean;
  /** Absent: a record that doesn't say its series' year joins nothing. */
  readonly known?: KnownSeries;
  readonly rules: MatchingRules | undefined;
}

/**
 * What an episode's record may be joined by: its series, as `cardMatchOf` reads one, from the title
 * and the year its snapshot keeps; and its place, unless the series alone is asked for.
 */
function episodeMatchOf(record: Joinable, { seriesOnly, known, rules }: Reading): CardMatch | null {
  const said = episodeSaidBy(record);
  if (said === null || (said.place === null && !seriesOnly)) return null;
  let series = seriesMatchOf(record, said.series, rules);
  if (series?.dated === false && said.older) series = known?.(record, said.series) ?? null;
  if (series === null || seriesOnly) return series;
  return { ...series, key: `${series.key}|${String(said.place)}` };
}

/** A record as a copy, with what it is joined by; null for a damaged one. */
function keyedOf(record: OnAccount<Joinable>, reading: Reading): KeyedCopy | null {
  const item = itemOfRecord(record);
  if (item === null) return null;
  const { accountId, libraryKey, itemKey, kind, snapshot } = record;
  const langHint = snapshot.langTags ?? [];
  if (kind === 'episode') {
    const match = episodeMatchOf(record, reading);
    return { copy: { accountId, libraryKey, itemKey, langHint, item }, match };
  }
  // Saved before titles were cleaned, a record holds the raw name only: cleaned here, as Home does.
  const known = item.name === item.title ? { ...item, ...itemTitleOf(item.name, item.year) } : item;
  const match = cardMatchOf(known, langHint, reading.rules);
  return { copy: { accountId, libraryKey, itemKey, langHint, item: known }, match };
}

/** The records of one title together, in the order given, by `keyedOf`'s match. */
function joinBy<T extends Joinable>(
  records: readonly OnAccount<T>[],
  reading: Reading,
): TitleRecords<T>[] {
  const of = new Map<ItemKey, OnAccount<T>>();
  const groups: TitleRecords<T>[] = [];
  const libraries = new Map<LibraryKey, KeyedCopy[]>();
  for (const record of records) {
    const keyed = keyedOf(record, reading);
    if (keyed === null) {
      groups.push([record]);
      continue;
    }
    of.set(record.itemKey, record);
    const copies = libraries.get(record.libraryKey);
    if (copies === undefined) libraries.set(record.libraryKey, [keyed]);
    else copies.push(keyed);
  }
  const at = new Map(records.map((record, index) => [record, index]));
  const placeOf = (record: OnAccount<T>): number => at.get(record) ?? 0;
  const join = createCardJoin();
  for (const copies of libraries.values()) {
    join.add(copies);
    join.endAccount();
  }
  for (const { sources } of join.cards()) {
    const together = sources.flatMap(({ itemKey }) => of.get(itemKey) ?? []);
    together.sort((a, b) => placeOf(a) - placeOf(b));
    groups.push(together as [OnAccount<T>, ...OnAccount<T>[]]);
  }
  return groups.sort(([a], [b]) => placeOf(a) - placeOf(b));
}

export interface RecordsOptions {
  /**
   * The records that may say the year of a series which an older one doesn't: every episode and every
   * favourite series of the libraries. Those joined, when absent.
   */
  readonly known?: readonly LibrarySnapshot[];
  readonly rules?: MatchingRules;
}

/**
 * The records of several libraries, those of one title together: Continue watching (an episode by its
 * series, its season and its number), and the favourite films or series. In the order given, which
 * the caller chooses (the newest first, or the first added): a title stands where its first record
 * does, and that record is what its card shows. A damaged record stays alone, as today.
 *
 * An older episode, which doesn't say its series' year, joins when only one series of that title is
 * known; else it stays alone until it is played again.
 */
export const joinRecords = <T extends Joinable>(
  records: readonly OnAccount<T>[],
  { known = records, rules }: RecordsOptions = {},
): TitleRecords<T>[] =>
  joinBy(records, { seriesOnly: false, known: knownSeriesOf(known, rules), rules });

/**
 * Up next's records (`AccountsLibrary.lastEpisodes`, the newest first) by series: a series once, with
 * its last episode of each library that has one. The newest is the first, whatever its season and
 * its number: the next episode is the one after it, in its own account.
 */
export const joinLastEpisodes = <T extends Joinable>(
  records: readonly OnAccount<T>[],
  { known = records, rules }: RecordsOptions = {},
): TitleRecords<T>[] =>
  joinBy(records, { seriesOnly: true, known: knownSeriesOf(known, rules), rules });

/**
 * A card's records in the libraries whose accounts are saved but take no part any more (a trial that
 * ended): no copy on the card has their key, so they are found by the title and the year, an episode
 * by its series'. In the order given.
 *
 * What is found is written to the copies on the card (`copiesToWrite`), so a record has to say its
 * year itself: none for a title without one, and none for an older episode.
 */
export function recordsOfTitle<T extends Joinable>(
  records: readonly OnAccount<T>[],
  rules?: MatchingRules,
): (card: TitleCard) => readonly OnAccount<T>[] {
  const byKey = new Map<string, OnAccount<T>[]>();
  for (const record of records) {
    const match = keyedOf(record, { seriesOnly: true, rules })?.match;
    if (match?.dated !== true) continue;
    const same = byKey.get(match.key);
    if (same === undefined) byKey.set(match.key, [record]);
    else same.push(record);
  }
  return ({ sources }) => {
    const keys = new Set(
      sources.flatMap(({ item, langHint }) => cardMatchOf(item, langHint, rules)?.key ?? []),
    );
    return [...keys].flatMap((key) => byKey.get(key) ?? []);
  };
}

/**
 * The last episode of a series in its library, by the series' own key: what `newestOf` reads for a
 * card of Series, whose copies have no progress record of their own.
 */
export function lastEpisodeOf<T extends Progress>(
  lastEpisodes: readonly T[],
): (seriesKey: ItemKey) => T | undefined {
  const bySeries = new Map<ItemKey, T>();
  for (const record of lastEpisodes) {
    const key = seriesKeyOf(record);
    if (key === null) continue;
    const known = bySeries.get(key);
    if (known === undefined || record.updatedAt > known.updatedAt) bySeries.set(key, record);
  }
  return (seriesKey) => bySeries.get(seriesKey);
}

/**
 * The newest record of a card and its copy: its bar, its tick, and what "begun last" means. A film's
 * record is found by its own key (`progressOf`), a series' by `lastEpisodeOf`. `ended` are those of
 * `recordsOfTitle`: when one of them is the newest, the minute is its own and no copy was begun.
 */
export function newestOf<T extends Pick<Progress, 'updatedAt'>>(
  { sources }: TitleCard,
  progressOf: (itemKey: ItemKey) => T | undefined,
  ended: readonly T[] = [],
): { readonly copy: AccountItem | null; readonly record: T } | null {
  let newest: { readonly copy: AccountItem | null; readonly record: T } | null = null;
  const look = (copy: AccountItem | null, record: T | undefined): void => {
    if (record === undefined) return;
    if (newest === null || record.updatedAt > newest.record.updatedAt) newest = { copy, record };
  };
  for (const copy of sources) look(copy, progressOf(copy.itemKey));
  for (const record of ended) look(null, record);
  return newest;
}

/**
 * The other copies that get what a person does to `copy` (its star, the minute it was left at): the
 * card's first one in each other library. With no copy, one in each library: what an account that has
 * ended says of the title. None when the year isn't known: a title alone may be another film, and a
 * wrong star or a wrong minute would be written into another account's library.
 */
export function copiesToWrite(
  { sources }: TitleCard,
  copy: AccountItem | null,
  rules?: MatchingRules,
): readonly AccountItem[] {
  const isDated = ({ item, langHint }: AccountItem): boolean =>
    cardMatchOf(item, langHint, rules)?.dated === true;
  if (!(copy === null ? sources.some(isDated) : isDated(copy))) return [];
  const written = new Set(copy === null ? [] : [copy.libraryKey]);
  return sources.filter(({ libraryKey }) => {
    if (written.has(libraryKey)) return false;
    written.add(libraryKey);
    return true;
  });
}

/** Two copies are one cut under this difference of length, and one cut at another speed under the next. */
const SAME_CUT = 0.01;
const OTHER_SPEED = 0.05;

/**
 * Where a copy goes on from a point saved on another copy: the same second when they are as long as
 * each other, or when one length isn't known; the same share of the film when they differ by a few
 * per cent (25 images a second for 24); null when they are two cuts, or the point is no start point.
 */
export function resumeAcross(
  { positionSec, durationSec: from }: Pick<Progress, 'positionSec' | 'durationSec'>,
  to: number | undefined,
): number | null {
  if (from === undefined || to === undefined || from <= 0 || to <= 0) return positionSec;
  const difference = Math.abs(to - from) / from;
  if (difference <= SAME_CUT) return Math.min(positionSec, to);
  return difference <= OTHER_SPEED ? Math.round((positionSec * to) / from) : null;
}
