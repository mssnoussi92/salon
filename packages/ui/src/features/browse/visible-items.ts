// The items of an opened category as the lists show them (US-49 AC1, PAR-02 lite; CORE-18b;
// ADR-0019 §2). Movies, Series (US-26, US-32) and Live TV (US-19) use it. A category in the rail is
// visible already, so two things are left:
// - an item the panel marks adult (`is_adult = 1`) inside a category that isn't hides with the
//   adult categories, through the one rule, and shows again with them. The rule is the one of the
//   library's rows (`isRecordVisible`): Favourites holds what the languages hide elsewhere;
// - the items of an adult category (shown only while "Show adult categories" is on) are marked
//   adult, so whatever keeps one later (a resume point, a favourite, a detail page, the player's
//   zap list) hides with the adult categories, also on a Home that hasn't read this section's
//   categories since the app started.
import { adultCategoryRule, type ContentLanguageService } from '@salon/core/app';
import type { CatalogueKind, Category, ItemSummary } from '@salon/core/domain';

/** The default adult rule until the household's keyword list exists (US-49): the root's own. */
const isAdult = adultCategoryRule();

/** An item of an adult category: adult itself. */
const markedAdult = (item: ItemSummary): ItemSummary =>
  item.adult === true ? item : { ...item, adult: true };

/**
 * A filter for one section's lists. It returns the same array when there is nothing to do (no item
 * is marked adult and the category isn't adult: the usual case), so a list is never copied, sorted
 * again or redrawn for nothing; and the same result for the same list and category until the
 * household's choices change.
 */
export function visibleItemsOf(
  languages: Pick<ContentLanguageService, 'isRecordVisible' | 'state'> | undefined,
  kind: CatalogueKind,
): (items: readonly ItemSummary[], category: Category | null) => readonly ItemSummary[] {
  let last:
    | {
        readonly items: readonly ItemSummary[];
        readonly category: Category | null;
        readonly state: unknown;
        readonly kept: readonly ItemSummary[];
      }
    | undefined;
  return (items, category) => {
    const adultCategory = category !== null && isAdult(category);
    const flagged = languages !== undefined && items.some((item) => item.adult === true);
    if (!adultCategory && !flagged) return items;
    const state = languages?.state.get();
    if (last?.items === items && last.category === category && last.state === state) {
      return last.kept;
    }
    let kept: readonly ItemSummary[];
    if (adultCategory) {
      kept = items.map(markedAdult);
    } else {
      const shown = items.filter((item) => languages?.isRecordVisible(kind, item) !== false);
      kept = shown.length === items.length ? items : shown;
    }
    last = { items, category, state, kept };
    return kept;
  };
}
