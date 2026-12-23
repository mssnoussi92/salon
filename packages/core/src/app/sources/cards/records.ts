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
  type LangTag,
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
type Joinable = LibrarySnapshot & Pick<Partial<Progress>, 'season' | 'episode'>;

/** What stands between a series' title and the episode's own name in a saved title. */
const EPISODE_SEPARATOR = ' · ';

/**
 * What an episode's record may be joined by: its series, as `cardMatchOf` reads one, from the title
 * and the year its snapshot keeps; and its place, unless the series alone is asked for (`seriesOnly`).
 *
 * The place is the record's `season` and `episode`, never the text: how the screens write an
 * episode's name may change. A record without them is older than they are, and doesn't say its series'
 * year either (DESIGN.md §12, PR 0): nobody knows which of two series of one title it is of, so it
 * stays alone until the episode is played again.
 */
function episodeMatchOf(
  { snapshot, season, episode }: Joinable,
  langTags: readonly LangTag[],
  seriesOnly: boolean,
  rules: MatchingRules | undefined,
): CardMatch | null {
  const end = snapshot.title.lastIndexOf(EPISODE_SEPARATOR);
  if (season === undefined || episode === undefined || end <= 0) return null;
  const title = snapshot.title.slice(0, end);
  const { year } = snapshot;
  const series = cardMatchOf(
    { kind: 'series', name: title, title, ...(year === undefined ? {} : { year }) },
    langTags,
    rules,
  );
  if (series === null || seriesOnly) return series;
  return { ...series, key: `${series.key}|${String(season)}|${String(episode)}` };
}

/** A record as a copy, with what it is joined by; null for a damaged one. */
function keyedOf(
  record: OnAccount<Joinable>,
  seriesOnly: boolean,
  rules: MatchingRules | undefined,
): KeyedCopy | null {
  const item = itemOfRecord(record);
  if (item === null) return null;
  const { accountId, libraryKey, itemKey, kind, snapshot } = record;
  const langHint = snapshot.langTags ?? [];
  if (kind === 'episode') {
    const match = episodeMatchOf(record, langHint, seriesOnly, rules);
    return { copy: { accountId, libraryKey, itemKey, langHint, item }, match };
  }
  // Saved before titles were cleaned, a record holds the raw name only: cleaned here, as Home does.
  const known = item.name === item.title ? { ...item, ...itemTitleOf(item.name, item.year) } : item;
  const match = cardMatchOf(known, langHint, rules);
  return { copy: { accountId, libraryKey, itemKey, langHint, item: known }, match };
}

/** The records of one title together, in the order given, by `keyedOf`'s match. */
function joinBy<T extends Joinable>(
  records: readonly OnAccount<T>[],
  seriesOnly: boolean,
  rules: MatchingRules | undefined,
): TitleRecords<T>[] {
  const of = new Map<ItemKey, OnAccount<T>>();
  const groups: TitleRecords<T>[] = [];
  const libraries = new Map<LibraryKey, KeyedCopy[]>();
  for (const record of records) {
    const keyed = keyedOf(record, seriesOnly, rules);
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

/**
 * The records of several libraries, those of one title together: Continue watching (an episode by its
 * series, its season and its number), and the favourite films or series. In the order given, which
 * the caller chooses (the newest first, or the first added): a title stands where its first record
 * does, and that record is what its card shows. A damaged record stays alone, as today.
 */
export const joinRecords = <T extends Joinable>(
  records: readonly OnAccount<T>[],
  rules?: MatchingRules,
): TitleRecords<T>[] => joinBy(records, false, rules);

/**
 * Up next's records (`AccountsLibrary.lastEpisodes`, the newest first) by series: a series once, with
 * its last episode of each library that has one. The newest is the first, whatever its season and
 * its number: the next episode is the one after it, in its own account.
 */
export const joinLastEpisodes = <T extends Joinable>(
  records: readonly OnAccount<T>[],
  rules?: MatchingRules,
): TitleRecords<T>[] => joinBy(records, true, rules);

/**
 * The last episode of a series in its library, by the series' own key: what `newestOf` reads for a
 * card of Series, whose copies have no progress record of their own.
 */
export function lastEpisodeOf<T extends Progress>(
  lastEpisodes: readonly T[],
): (seriesKey: ItemKey) => T | undefined {
  const bySeries = new Map<ItemKey, T>();
  for (const record of lastEpisodes) {
    const seriesId = record.seriesId ?? record.snapshot.seriesId;
    if (seriesId === undefined || seriesId === '') continue;
    const key = itemKeyOf(record.libraryKey, 'series', seriesId);
    const known = bySeries.get(key);
    if (known === undefined || record.updatedAt > known.updatedAt) bySeries.set(key, record);
  }
  return (seriesKey) => bySeries.get(seriesKey);
}

/**
 * The newest record of a card and its copy: its bar, its tick, and what "begun last" means. A film's
 * record is found by its own key (`progressOf`), a series' by `lastEpisodeOf`.
 */
export function newestOf<T extends Pick<Progress, 'updatedAt'>>(
  { sources }: TitleCard,
  progressOf: (itemKey: ItemKey) => T | undefined,
): { readonly copy: AccountItem; readonly record: T } | null {
  let newest: { readonly copy: AccountItem; readonly record: T } | null = null;
  for (const copy of sources) {
    const record = progressOf(copy.itemKey);
    if (record === undefined) continue;
    if (newest === null || record.updatedAt > newest.record.updatedAt) newest = { copy, record };
  }
  return newest;
}

/**
 * The other copies that get what a person does to `copy` (its star, the minute it was left at): the
 * card's first one in each other library. None when the year isn't known: a title alone may be
 * another film, and a wrong star or a wrong minute would be written into another account's library.
 */
export function copiesToWrite(
  { sources }: TitleCard,
  copy: AccountItem,
  rules?: MatchingRules,
): readonly AccountItem[] {
  if (cardMatchOf(copy.item, copy.langHint, rules)?.dated !== true) return [];
  const written = new Set([copy.libraryKey]);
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
