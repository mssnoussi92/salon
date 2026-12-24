// A title that an index gave, as the screens know titles (CORE-16; DESIGN.md §8; US-37 AC7), pure:
// what opens and plays from the search, or from a smart category (US-64), is the same item as from a
// list.
import {
  itemKeyOf,
  splitSourceKey,
  type AccountId,
  type LibraryKey,
  type SourceKey,
} from '../../domain/index.ts';
import type { SearchHit, TitlesPage } from '../../ports/index.ts';
import { withOwnHost } from '../../search/source-host.ts';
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

export function accountItemOf(
  { accountId, libraryKey, sourceKey, adultCategoryIds }: AnsweringAccount,
  { langTags, ...given }: TitlesPage['items'][number],
): AccountItem {
  const host = splitSourceKey(sourceKey)?.host;
  const item = host === undefined ? given : withOwnHost(given, host);
  const isAdult = item.adult === true || item.categoryIds.some((id) => adultCategoryIds.has(id));
  return {
    accountId,
    libraryKey,
    item: isAdult ? { ...item, adult: true } : item,
    itemKey: itemKeyOf(libraryKey, item.kind, item.id),
    langHint: langTags,
  };
}

export const foundItemOf = (account: AnsweringAccount, { rank, ...hit }: SearchHit): FoundItem => ({
  rank,
  source: accountItemOf(account, hit),
});
