// Language chips of a list and of one item (US-29a; PRD US-29 AC2; 05 §4.7, §4.18; ADR-0019 §5):
// framework-free. An item's chips are the union of its categories' tags (CORE-18a's classifier,
// stored with the categories), in CORE-18a's order (FR, AR, EN, Sub, Dub AR); Dub AR replaces AR.
// - A list works them out once per set of categories, not per tile: a category's items share one
//   entry, so a grid of 5,000 posters reads one Map per tile and computes a handful of unions.
// - In a category's own grid, the chips the whole category shares are left off its cards (every
//   item of "FR | Action" is French): a card shows what differs. Favourites mixes categories, so its
//   cards show every chip, from the tags each record saved (CORE-11b), as Home's rows do.
// - The TV focus info line and the detail pages show every chip.
// US-29b (clean titles) adds the markers it removes from an item's own name ("[مترجم]"): they join
// the tags through `own`, keyed by the item's ID, and nothing else changes here.
import type { AccountItem } from '@salon/core/app';
import {
  languageChips,
  type Category,
  type ItemSummary,
  type LangTag,
  type LanguageChip,
} from '@salon/core/domain';
import { shownChips } from '../../components/badges.tsx';

/** The language tags of a section's categories, by category ID; untagged ones are left out. */
export type TagIndex = ReadonlyMap<string, readonly LangTag[]>;

/** An item's chips: on its card, and all of them (the TV focus info line). */
export interface ListChips {
  /** What the card draws (two at most, 05 §4.18): without the chips its category shares. */
  card(item: Pick<ItemSummary, 'id' | 'categoryIds'>): readonly LanguageChip[];
  /** Every chip of the item. */
  all(item: Pick<ItemSummary, 'id' | 'categoryIds'>): readonly LanguageChip[];
}

const NONE: readonly LanguageChip[] = [];
const NO_TAGS: readonly LangTag[] = [];
const EMPTY_INDEX: TagIndex = new Map();

/** The index of `categories`: one entry per category that carries a tag. */
export function tagIndexOf(categories: readonly Category[] | null): TagIndex {
  if (categories === null) return EMPTY_INDEX;
  const index = new Map<string, readonly LangTag[]>();
  for (const category of categories) {
    if (category.langTags.length > 0) index.set(category.id, category.langTags);
  }
  return index.size === 0 ? EMPTY_INDEX : index;
}

/** The union of the tags of `categoryIds`, repeats allowed (`languageChips` drops them). */
export function itemTags(index: TagIndex, categoryIds: readonly string[]): readonly LangTag[] {
  if (categoryIds.length === 1) return index.get(categoryIds[0] ?? '') ?? NO_TAGS;
  const tags: LangTag[] = [];
  for (const id of categoryIds) {
    const own = index.get(id);
    if (own !== undefined) tags.push(...own);
  }
  return tags;
}

/** The chips of `tags` as they are drawn: in order, each once, Dub AR over AR, `other` none. */
export function chipsOfTags(tags: readonly LangTag[]): readonly LanguageChip[] {
  if (tags.length === 0) return NONE;
  const chips = shownChips(languageChips(tags));
  return chips.length === 0 ? NONE : chips;
}

interface Entry {
  readonly all: readonly LanguageChip[];
  readonly card: readonly LanguageChip[];
}

/**
 * The chips of one list. `shared`: the tags of the category whose own grid this is (none for
 * Favourites). `own`: tags an item carries itself, by its ID (a favourite's saved tags), which
 * replace its categories' when given.
 */
export function listChips(
  index: TagIndex,
  shared: readonly LangTag[],
  own?: ReadonlyMap<string, readonly LangTag[]>,
): ListChips {
  const leftOff = new Set<LanguageChip>(languageChips(shared));
  /** By the item's categories (`own:` + ID for an item's own tags): one entry per set. */
  const memo = new Map<string, Entry>();
  const entryOf = (tags: readonly LangTag[]): Entry => {
    const all = chipsOfTags(tags);
    if (leftOff.size === 0 || all.length === 0) return { all, card: all };
    const card = all.filter((chip) => !leftOff.has(chip));
    return { all, card: card.length === all.length ? all : card.length === 0 ? NONE : card };
  };
  const lookUp = (item: Pick<ItemSummary, 'id' | 'categoryIds'>): Entry => {
    const tags = own?.get(item.id);
    const ids = item.categoryIds;
    const key =
      tags !== undefined ? `own:${item.id}` : ids.length === 1 ? (ids[0] ?? '') : ids.join('\n');
    let entry = memo.get(key);
    if (entry === undefined) {
      entry = entryOf(tags ?? itemTags(index, ids));
      memo.set(key, entry);
    }
    return entry;
  };
  return {
    card: (item) => lookUp(item).card,
    all: (item) => lookUp(item).all,
  };
}

/**
 * Favourites' chips under All accounts (US-69; ADR-0020 §11.1): two servers can number two films the
 * same, so they go by the item itself. The tags its record saved (CORE-11b), else those of its
 * categories in its own account; every chip on its card, as in one account's Favourites.
 */
export function favouriteChips(
  accountOf: ReadonlyMap<object, AccountItem>,
  tagsOf: (accountId: AccountItem['accountId']) => TagIndex,
): ListChips {
  const indexes = new Map<AccountItem['accountId'], TagIndex>();
  const memo = new Map<object, readonly LanguageChip[]>();
  const all: ListChips['all'] = (item) => {
    const at = accountOf.get(item);
    if (at === undefined) return NONE;
    let chips = memo.get(item);
    if (chips === undefined) {
      const index = indexes.get(at.accountId) ?? tagsOf(at.accountId);
      indexes.set(at.accountId, index);
      chips = chipsOfTags(at.langHint.length > 0 ? at.langHint : itemTags(index, item.categoryIds));
      memo.set(item, chips);
    }
    return chips;
  };
  return { card: all, all };
}

/** No chip for anything: a list before its categories are known. */
export const NO_CHIPS: ListChips = { card: () => NONE, all: () => NONE };
