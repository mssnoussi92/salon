// Zap-list arithmetic and the banner, pure (PLY-01a; PRD US-20 AC1, AC3, US-22, US-23 AC1;
// DESIGN.md §8). The zapper (implementation PR) adds the settle timer and the history around them.
import type { ChannelBanner, PlayContext } from '../../ports/index.ts';

/**
 * The index `step` places from `index` in a list of `length`, wrapping at both ends (US-20 AC1).
 * Null for an empty list. An index outside the list (a stale one) wraps like any other.
 */
export function wrapIndex(index: number, step: number, length: number): number | null {
  if (length <= 0) return null;
  return (((index + step) % length) + length) % length;
}

/**
 * The PlayContext for entry `index` of `base`'s zap list, built with no lookup (ports ZapEntry).
 * The entries array is the same reference, so the next zap walks the same list; the account is
 * `base`'s; the category hint is the entry's own (Favourites mix categories, ADR-0019 §6).
 * Null when `base` has no zap list or `index` is outside it.
 */
export function contextAt(base: PlayContext, index: number): PlayContext | null {
  const list = base.zapList;
  const entry = list?.entries[index];
  if (list === undefined || entry === undefined) return null;
  const ctx: PlayContext = {
    accountId: base.accountId,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId: list.listId, entries: list.entries, index },
  };
  return entry.langHint === undefined ? ctx : { ...ctx, langHint: entry.langHint };
}

/** Where `zap(step)` goes from `base` (US-20 AC1). Null when there is no list to walk. */
export function zapTarget(base: PlayContext, step: 1 | -1): PlayContext | null {
  const list = base.zapList;
  if (list === undefined) return null;
  const index = wrapIndex(list.index, step, list.entries.length);
  return index === null ? null : contextAt(base, index);
}

/**
 * What the banner shows at once (US-20 AC3, US-23 AC1): number, name and logo from the item, with
 * no lookup. Now/next is added later, to a copy, when it arrives (US-23 AC2; DESIGN.md §8.4).
 */
export function bannerOf(ctx: Pick<PlayContext, 'item' | 'itemKey'>): ChannelBanner {
  const { item, itemKey } = ctx;
  return {
    itemKey,
    title: item.title,
    ...(item.num === undefined ? {} : { num: item.num }),
    ...(item.image === undefined ? {} : { image: item.image }),
  };
}
