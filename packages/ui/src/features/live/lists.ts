// Live TV's lists as the zap lists name them (US-19, US-20, US-25), shared with the channel list
// over the video (US-21): the Favourites pseudo-category, the zap list IDs and the category a list
// ID names, and a category's channels, or the favourite ones, as zap entries. Pure.
import { itemOfRecord } from '@salon/core/app';
import {
  itemKeyOf,
  type Category,
  type Favourite,
  type ItemSummary,
  type LibraryKey,
} from '@salon/core/domain';
import type { ZapEntry } from '@salon/core/ports';

/** The star's focus ID beside a list's (UI-04 DESIGN.md §8: "Right on a row focuses its star"). */
export const starIdOf = (listId: string): string => `${listId}-star`;

/** The Favourites category's ID: never a provider's (Xtream's are numbers; this starts with ':'). */
export const FAVOURITES_ID = ':favourites';

/**
 * Favourites (05 §4.6; US-19 AC5, US-25): first in the rail while it has channels. Its channels
 * are the library's, not a provider category's. Its name is the view's, in the interface language.
 */
export const FAVOURITES: Category = {
  kind: 'live',
  id: FAVOURITES_ID,
  name: '',
  order: -1,
  adult: false,
  langTags: [],
};

/** Whether `category` is Favourites. */
export const isFavourites = (category: Pick<Category, 'id'> | null | undefined): boolean =>
  category?.id === FAVOURITES_ID;

/** The zap list's ID of the favourite channels: Home's too (US-25 AC2, ports `PlayContext`). */
export const FAVOURITES_LIST = 'favourites';

/** The focus ID of the languages, in the rail's place (./languages.tsx). */
export const LANGUAGES = 'languages-list';

/** A category's zap list ID (US-20 AC1): what Back reads to land on the channel zapped to. */
export const zapListIdOf = (categoryId: string): string => `category:${categoryId}`;

/** The category a zap list ID names, or null for a list Live TV didn't hand over. */
export function categoryOfList(listId: string): string | null {
  if (listId === FAVOURITES_LIST) return FAVOURITES_ID;
  return listId.startsWith('category:') ? listId.slice('category:'.length) : null;
}

/** A category's channels as a zap list (US-20 AC1), each with the category's tags as its hint. */
export function categoryEntriesOf(
  libraryKey: LibraryKey,
  category: Category,
  shown: readonly ItemSummary[],
): readonly ZapEntry[] {
  const hint = category.langTags;
  return shown.map((item): ZapEntry => {
    const itemKey = itemKeyOf(libraryKey, item.kind, item.id);
    return hint.length === 0 ? { itemKey, item } : { itemKey, item, langHint: hint };
  });
}

/**
 * The favourite channels as a zap list: what Up and Down walk through (US-20, US-25), each with its
 * own category hint, since favourites mix categories (ADR-0019 §6). A record whose key isn't one is
 * left out.
 */
export function zapEntriesOf(channels: readonly Favourite[]): readonly ZapEntry[] {
  const entries: ZapEntry[] = [];
  for (const record of channels) {
    const item = itemOfRecord(record);
    if (item === null) continue;
    const { itemKey } = record;
    const tags = record.snapshot.langTags;
    entries.push(tags === undefined ? { itemKey, item } : { itemKey, item, langHint: tags });
  }
  return entries;
}
