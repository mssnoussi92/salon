// What the household's libraries say of a card (CORE-20; DESIGN.md §8), pure. Records stay as they
// are, one per copy in its own server's library: no store is added and nothing is migrated. They are
// joined as they are read, by the same rule as the grids, and what a person does to a card is written
// to each library that has the title, so an account that goes away takes nothing with it.
import {
  itemFactsOf,
  type ItemKey,
  type LibrarySnapshot,
  type MatchingRules,
  type Progress,
} from '../../../domain/index.ts';
import type { OnAccount } from '../../library/accounts-library.ts';
import { itemOfRecord } from '../../library/snapshot.ts';
import type { AccountItem } from '../types.ts';
import { createCardJoin, keyCopies } from './join.ts';
import type { TitleCard, TitleRecords } from './types.ts';

/**
 * A record as a copy. An episode goes by its saved title, which the player writes as "Series Title ·
 * S02E04" whatever the language: the series and the place, the same in every account.
 */
function copyOf(record: OnAccount<LibrarySnapshot>): AccountItem | null {
  const item = itemOfRecord(record);
  if (item === null) return null;
  const { accountId, libraryKey, itemKey, kind, snapshot } = record;
  return {
    accountId,
    libraryKey,
    itemKey,
    langHint: snapshot.langTags ?? [],
    item: kind === 'episode' ? { ...item, kind: 'series', name: snapshot.title } : item,
  };
}

/**
 * The records of several libraries, those of one title together: Continue watching, and the favourite
 * films or series. In the order given, which the caller chooses (the newest first, or the first
 * added): a title stands where its first record does, and that record is what its card shows. A
 * damaged record stays alone, as today.
 */
export function joinRecords<T extends LibrarySnapshot>(
  records: readonly OnAccount<T>[],
  rules?: MatchingRules,
): TitleRecords<T>[] {
  const of = new Map<AccountItem, OnAccount<T>>();
  const groups: TitleRecords<T>[] = [];
  const kinds = new Map<string, Map<string, AccountItem[]>>();
  for (const record of records) {
    const copy = copyOf(record);
    if (copy === null) {
      groups.push([record]);
      continue;
    }
    of.set(copy, record);
    // IDs are one kind's: a film and an episode may have the same.
    const libraries = kinds.get(record.kind) ?? new Map<string, AccountItem[]>();
    kinds.set(record.kind, libraries);
    const copies = libraries.get(copy.libraryKey);
    if (copies === undefined) libraries.set(copy.libraryKey, [copy]);
    else copies.push(copy);
  }
  const at = new Map(records.map((record, index) => [record, index]));
  const placeOf = (record: OnAccount<T>): number => at.get(record) ?? 0;
  for (const libraries of kinds.values()) {
    const join = createCardJoin();
    for (const copies of libraries.values()) {
      join.add(keyCopies(copies, rules));
      join.endAccount();
    }
    for (const { sources } of join.cards()) {
      const together = sources.flatMap((copy) => of.get(copy) ?? []);
      together.sort((a, b) => placeOf(a) - placeOf(b));
      groups.push(together as [OnAccount<T>, ...OnAccount<T>[]]);
    }
  }
  return groups.sort(([a], [b]) => placeOf(a) - placeOf(b));
}

/** The newest record of a card and its copy: its bar, its tick, and what "begun last" means. */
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
  if (itemFactsOf(copy.item, copy.langHint, rules)?.year === undefined) return [];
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
