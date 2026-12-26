// Language chips of a list and of one item (US-29a; PRD US-29 AC2; 05 §4.7, §4.18; ADR-0019 §5):
// framework-free. An item's chips are the union of its categories' tags (CORE-18a's classifier,
// stored with the categories) and of the marks its clean title took off its own name (US-29b:
// "[مترجم]"), in CORE-18a's order (FR, AR, EN, Sub, Dub AR); Dub AR replaces AR.
// - A list works them out once per set of tags, not per tile: a category's items share a few entries,
//   so a grid of 5,000 posters computes a handful of unions. A name is read once, when its card is
//   drawn (./raw-name.ts).
// - In a category's own grid, the chips the whole category shares are left off its cards (every
//   item of "FR | Action" is French): a card shows what differs. Favourites mixes categories, so its
//   cards show every chip, from the tags each record saved (CORE-11b), as Home's rows do.
// - The TV's wall and the detail pages show every chip.
import type { AccountItem, TitleCard } from '@salon/core/app';
import {
  languageChips,
  type Category,
  type ItemSummary,
  type LangTag,
  type LanguageChip,
} from '@salon/core/domain';
import { shownChips } from '../../components/badges.tsx';
import { takenOff } from './raw-name.ts';

/** The language tags of a section's categories, by category ID; untagged ones are left out. */
export type TagIndex = ReadonlyMap<string, readonly LangTag[]>;

/** What the chips read of an item. */
type ChipItem = Pick<ItemSummary, 'id' | 'categoryIds' | 'name' | 'title' | 'year'>;

/** An item's chips: on its card, and all of them (the TV's wall). */
export interface ListChips {
  /** What the card draws (two at most, 05 §4.18): without the chips its category shares. */
  card(item: ItemSummary): readonly LanguageChip[];
  /** Every chip of the item. */
  all(item: ItemSummary): readonly LanguageChip[];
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
 * Favourites). `saved`: the tags a favourite's record keeps, by the item's ID, in the place of its
 * categories'. The marks of the item's own name join either.
 */
export function listChips(
  index: TagIndex,
  shared: readonly LangTag[],
  saved?: ReadonlyMap<string, readonly LangTag[]>,
): ListChips {
  const leftOff = new Set<LanguageChip>(languageChips(shared));
  /** By the item's categories (`saved:` + ID for a record's tags) and its name's marks. */
  const memo = new Map<string, Entry>();
  const entryOf = (tags: readonly LangTag[]): Entry => {
    const all = chipsOfTags(tags);
    if (leftOff.size === 0 || all.length === 0) return { all, card: all };
    const card = all.filter((chip) => !leftOff.has(chip));
    return { all, card: card.length === all.length ? all : card.length === 0 ? NONE : card };
  };
  const lookUp = (item: ChipItem): Entry => {
    const tags = saved?.get(item.id);
    const marks = takenOff(item).langTags;
    const from = tags === undefined ? item.categoryIds.join('\n') : `saved:${item.id}`;
    const key = marks.length === 0 ? from : `${from}\n+${marks.join('+')}`;
    let entry = memo.get(key);
    if (entry === undefined) {
      entry = entryOf([...(tags ?? itemTags(index, item.categoryIds)), ...marks]);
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
 * The chips of cards across the accounts (US-71 AC4): those of all the copies behind each, every copy
 * by its own account's tags (`tagsOf`) and its own name's marks. `shared`: what every account's category
 * of the entry says, left off the cards; none in Favourites, which mix the categories.
 */
export function cardChips(
  cardOf: (item: ItemSummary) => TitleCard | undefined,
  tagsOf: (copy: AccountItem) => readonly LangTag[],
  shared: readonly LangTag[] = NO_TAGS,
): ListChips {
  const leftOff = new Set<LanguageChip>(languageChips(shared));
  const memo = new WeakMap<TitleCard, readonly LanguageChip[]>();
  const all = (item: ItemSummary): readonly LanguageChip[] => {
    const card = cardOf(item);
    if (card === undefined) return NONE;
    let chips = memo.get(card);
    if (chips === undefined) {
      chips = chipsOfTags(
        card.sources.flatMap((copy) => [...tagsOf(copy), ...takenOff(copy.item).langTags]),
      );
      memo.set(card, chips);
    }
    return chips;
  };
  return {
    all,
    card: (item) =>
      leftOff.size === 0 ? all(item) : all(item).filter((chip) => !leftOff.has(chip)),
  };
}

/** No chip for anything: a list before its categories are known. */
export const NO_CHIPS: ListChips = { card: () => NONE, all: () => NONE };
