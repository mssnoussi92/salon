// A title found, as the screens know titles (CORE-16; DESIGN.md §8; US-37 AC7), pure: what opens and
// plays from the search is the same item as from a list.
import {
  itemKeyOf,
  splitSourceKey,
  type AccountId,
  type ItemSummary,
  type LibraryKey,
  type SourceKey,
} from '../../domain/index.ts';
import type { SearchHit } from '../../ports/index.ts';
import { SOURCE_HOST } from '../../search/source-host.ts';
import type { AccountItem } from '../sources/types.ts';

/** The account that answered. */
export interface AnsweringAccount {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly sourceKey: SourceKey;
  /** Its adult categories: their items are marked adult, as in every list (US-49 AC1). */
  readonly adultCategoryIds: ReadonlySet<string>;
}

export interface FoundItem {
  readonly source: AccountItem;
  readonly rank: number;
}

/** The hit with the account's own host where the companion hid it. */
function withOwnHost(item: ItemSummary, host: string): ItemSummary {
  const back = (text: string): string => text.split(SOURCE_HOST).join(host);
  const { name, title, image, epgChannelId } = item;
  return {
    ...item,
    name: back(name),
    title: back(title),
    ...(image === undefined ? {} : { image: back(image) }),
    ...(epgChannelId === undefined ? {} : { epgChannelId: back(epgChannelId) }),
  };
}

export function foundItemOf(account: AnsweringAccount, hit: SearchHit): FoundItem {
  const { accountId, libraryKey, sourceKey, adultCategoryIds } = account;
  const { langTags, rank, ...given } = hit;
  const host = splitSourceKey(sourceKey)?.host;
  const item = host === undefined ? given : withOwnHost(given, host);
  const isAdult = item.adult === true || item.categoryIds.some((id) => adultCategoryIds.has(id));
  return {
    rank,
    source: {
      accountId,
      libraryKey,
      item: isAdult ? { ...item, adult: true } : item,
      itemKey: itemKeyOf(libraryKey, item.kind, item.id),
      langHint: langTags,
    },
  };
}
