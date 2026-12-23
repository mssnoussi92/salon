// The section's categories on a detail page (US-29a, US-39; 05 §4.8, §4.9, §4.18): the page has no
// category of its own (Home, a reload and the grid all open it by ID), so its language chips, the
// "Subtitles may not show" notice and the tags and adult flag ☆ Favourite saves come from the
// section's category list, read once in the background when the page opens (cached by the
// repository, 03 §4.3), never in the way of the detail itself. US-33's series page uses it too.
import type { CatalogueService } from '@salon/core/app';
import type { Category, ItemSummary, LangTag, LanguageChip } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { chipsOfTags, itemTags, tagIndexOf } from '../browse/chips.ts';
import { takenOff } from '../browse/raw-name.ts';

export interface CategoryRead {
  /** The section's categories; null until they are read, or when they couldn't be. */
  readonly categories: ReadableStore<readonly Category[] | null>;
  /** Stops the read (the page closed). */
  stop(): void;
}

export function readCategories(
  catalogue: CatalogueService | undefined,
  kind: 'movie' | 'series',
): CategoryRead {
  const categories = writable<readonly Category[] | null>(null);
  const reading = new AbortController();
  catalogue?.categories(kind, { priority: 'background', signal: reading.signal }).then(
    (cached) => {
      if (!reading.signal.aborted) categories.set(cached.data);
    },
    // Without them the page shows no chip, and a favourite keeps its categories' IDs only.
    () => undefined,
  );
  return { categories, stop: () => reading.abort() };
}

/** What a detail page shows of the item's languages. */
export interface ItemLanguages {
  /**
   * The union of its categories' tags and the marks its clean title took off its own name (ADR-0019
   * §5): the name's as soon as the item is known, its categories' once they are read.
   */
  readonly tags: ReadableStore<readonly LangTag[]>;
  /** Every chip (05 §4.18: a detail page shows the full set), Dub AR over AR. */
  readonly chips: ReadableStore<readonly LanguageChip[]>;
}

const NO_TAGS: readonly LangTag[] = [];

export function itemLanguages(
  categories: ReadableStore<readonly Category[] | null>,
  item: ReadableStore<ItemSummary | null>,
): ItemLanguages {
  const index = derived([categories], ([list]) => tagIndexOf(list));
  const tags = derived([index, item], ([known, given]) =>
    given === null
      ? NO_TAGS
      : [...new Set([...itemTags(known, given.categoryIds), ...takenOff(given).langTags])],
  );
  return { tags, chips: derived([tags], ([given]) => chipsOfTags(given)) };
}
