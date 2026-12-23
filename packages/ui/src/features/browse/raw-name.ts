// What a film's or a series' raw name says beside its clean title (US-29b; PRD US-29 AC1 to AC3; 05
// §4.18; ADR-0019 §5): the languages and the tags the title lost, and the clean title of an item the
// library saved before titles were cleaned. Lists and details come clean from the data worker (03
// §3.4.2), with the raw name beside the title.
// - Read as an item is drawn, once per item: a list of 5,000 reads the names on screen only.
// - A file of its own, for its size: the rules weigh 5.5 KB, which the grid, the detail pages and Home
//   take in their lazy chunks. What the player or the first download imports must not import it.
import { cleanTitle, itemTitleOf, type ItemSummary, type LangTag } from '@salon/core/domain';

type Named = Pick<ItemSummary, 'name' | 'title' | 'year'>;

/** What the clean title took off a raw name. */
interface TakenOff {
  /** The languages, subtitle and dubbing markers: they join the categories' tags for the chips. */
  readonly langTags: readonly LangTag[];
  /** The other tags, as the provider wrote them (`MULTI`, `4K`). */
  readonly tags: readonly string[];
}

const NOTHING: TakenOff = { langTags: [], tags: [] };

const known = new WeakMap<Named, TakenOff>();

/** What the clean title of `item` took off its raw name: nothing when the two are one text. */
export function takenOff(item: Named): TakenOff {
  if (item.name === item.title) return NOTHING;
  let found = known.get(item);
  if (found === undefined) {
    found = cleanTitle(item.name, item.year);
    known.set(item, found);
  }
  return found;
}

/**
 * An item read from the library, with the title and the year a list gives it today. Saved before
 * clean titles, a record holds the provider's own title and no raw name beside it, so the item has
 * the two the same: that one is cleaned, for the screen only. The record is written again when the
 * item is saved again, with both, as from a list. A title saved with its raw name is clean already
 * and stays: cleaned twice it would lose more. Films and series only.
 */
export function cleanSaved(item: ItemSummary): ItemSummary {
  if ((item.kind !== 'movie' && item.kind !== 'series') || item.name !== item.title) return item;
  const clean = itemTitleOf(item.name, item.year);
  return clean.title === item.title && clean.year === item.year ? item : { ...item, ...clean };
}
