// What a library record keeps of an item (CORE-11b; 03 §4.6; US-16 AC4, AC5; US-25 AC3): the
// screen's ItemSummary and its category's facts, as the frozen ItemSnapshot. Home's rows draw from
// it with no category request, and the visibility rule filters it (`categoryIds`, `langTags`,
// `adult`). Pure; the repository copies only these fields again when it stores them.
import {
  channelTitleOf,
  itemKeyOf,
  isAdultCategory,
  splitItemKey,
  ADULT_KEYWORD_RULES,
  type Category,
  type ItemSnapshot,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
  type LibrarySnapshot,
} from '../../domain/index.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** What a screen knows of an item beyond its summary. */
export interface SnapshotExtras {
  /**
   * The tags of the category it was opened from (`Category.langTags`), with the markers its clean
   * title lost (ADR-0019 §5): the chips and the visibility rule read them.
   */
  readonly langTags?: readonly LangTag[];
  /** The category it was opened from is adult (PAR-02 lite): hidden while adult categories are. */
  readonly adult?: boolean;
  /** From the detail page: Continue watching shows "32 min left" (UX §4.5). */
  readonly durationSec?: number;
  /** An episode's series: its rows and the next episode (US-34). */
  readonly seriesId?: string;
  /**
   * An episode's categories are its series' (it has none of its own): pass them so the rule judges
   * it by them (CORE-18b `isRecordVisible`).
   */
  readonly categoryIds?: readonly string[];
  /** A better picture than the summary's (an episode's still, a detail page's poster). */
  readonly image?: string;
  /** The detail's wide picture, for the wall's window (CORE-11e). A summary has none. */
  readonly backdrop?: string;
}

/**
 * The snapshot of `item` (03 §5.2): the clean title, never the stream URL or a credential. A film's
 * or a series' raw name goes with it when it is another text (US-29b): matching across the accounts
 * reads it, because its language code and its markers are not in the title.
 */
export function itemSnapshotOf(item: ItemSummary, extras: SnapshotExtras = {}): ItemSnapshot {
  const out: Mutable<ItemSnapshot> = { title: item.title === '' ? item.name : item.title };
  if ((item.kind === 'movie' || item.kind === 'series') && item.name !== out.title) {
    out.name = item.name;
  }
  const image = extras.image ?? item.image;
  if (image !== undefined) out.image = image;
  if (extras.backdrop !== undefined) out.backdrop = extras.backdrop;
  if (item.year !== undefined) out.year = item.year;
  if (item.num !== undefined) out.num = item.num;
  if (extras.seriesId !== undefined) out.seriesId = extras.seriesId;
  if (extras.durationSec !== undefined) out.durationSec = extras.durationSec;
  if (item.container !== undefined) out.container = item.container;
  out.categoryIds = [...(extras.categoryIds ?? item.categoryIds)];
  if (extras.langTags !== undefined) out.langTags = [...extras.langTags];
  if (item.adult === true || extras.adult === true) out.adult = true;
  return out;
}

/** The argument of `LibraryService.setFavourite` for `item` on the host `libraryKey` (LIB-05). */
export function librarySnapshotOf(
  libraryKey: LibraryKey,
  item: ItemSummary,
  extras: SnapshotExtras = {},
): LibrarySnapshot {
  return {
    itemKey: itemKeyOf(libraryKey, item.kind, item.id),
    libraryKey,
    kind: item.kind,
    snapshot: itemSnapshotOf(item, extras),
  };
}

/**
 * The provider's raw name of a saved item: `ItemSummary.name` for whoever builds one from a record.
 * Its title when none was saved: the two are the same text, or the record is older than clean titles
 * and its title is the provider's own, not cleaned yet.
 */
export const savedNameOf = (snapshot: ItemSnapshot): string => snapshot.name ?? snapshot.title;

/**
 * The ItemSummary of a library record, from its saved details: what a row shows and what plays, with
 * no category request (US-25 AC3). Null for a damaged key. It has no EPG channel ID: the snapshot
 * keeps none.
 *
 * A channel saved before its title went without marks (CHORE-NAMES-20) gets it here, not in the
 * library. Its record keeps no raw name, so a heading that the household starred is a channel for CH+
 * and CH−: it was chosen.
 */
export function itemOfRecord({ itemKey, kind, snapshot }: LibrarySnapshot): ItemSummary | null {
  const parts = splitItemKey(itemKey);
  if (parts === null) return null;
  const { year, image, container, num, adult, categoryIds = [] } = snapshot;
  const title = kind === 'live' ? channelTitleOf(snapshot.title) : snapshot.title;
  const item: Mutable<ItemSummary> = {
    kind,
    id: parts.providerId,
    name: kind === 'live' ? title : savedNameOf(snapshot),
    title,
    categoryIds,
  };
  if (year !== undefined) item.year = year;
  if (image !== undefined) item.image = image;
  if (container !== undefined) item.container = container;
  if (num !== undefined) item.num = num;
  if (adult === true) item.adult = true;
  return item;
}

/**
 * The ContentLanguageService's `isAdult` (CORE-18b; US-49 AC1): the panel's flag, or a whole word
 * of the adult keyword list in the category's name (CORE-09a). The default list until the
 * household's own copy exists (US-49, Settings).
 */
export function adultCategoryRule(
  keywords: readonly string[] = ADULT_KEYWORD_RULES.keywords,
): (category: Pick<Category, 'adult' | 'name'>) => boolean {
  return (category) => category.adult || isAdultCategory(category.name, keywords);
}
