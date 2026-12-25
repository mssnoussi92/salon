// Zap-list arithmetic and the banner, pure (PLY-01a; PRD US-20 AC1, AC3, US-22, US-23 AC1;
// DESIGN.md §8). The zapper (implementation PR) adds the settle timer and the history around them.
// PLY-28 (ADR-0020 §3.9, §6): a zap's context comes from its entry's account, with no origin; the
// item the person chose, which a copy from another account counts as, for the history.
import { isHeading, type AccountId, type ItemKey } from '../../domain/index.ts';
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
 * The entries array is the same reference, so the next zap walks the same list; the category hint
 * is the entry's own (Favourites mix categories, ADR-0019 §6). The account is the entry's own
 * (`ZapEntry.accountId`, grouped Live TV), else the list's: `base.origin?.accountId ??
 * base.accountId`, since a copy from another account keeps its origin's list (ADR-0020 §3.9, §6).
 * Never an origin: a zap plays the list's channel itself. Null when `base` has no zap list or
 * `index` is outside it.
 */
export function contextAt(base: PlayContext, index: number): PlayContext | null {
  const list = base.zapList;
  const entry = list?.entries[index];
  if (list === undefined || entry === undefined) return null;
  const ctx: PlayContext = {
    accountId: entry.accountId ?? base.origin?.accountId ?? base.accountId,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId: list.listId, entries: list.entries, index },
  };
  return entry.langHint === undefined ? ctx : { ...ctx, langHint: entry.langHint };
}

/**
 * The item the person chose (ADR-0020 §3.9): a copy from another account counts as its origin, the
 * account too, because two subscriptions on one host share a library and so can share ItemKeys.
 */
export function chosenOf(ctx: PlayContext): {
  readonly accountId: AccountId;
  readonly itemKey: ItemKey;
} {
  return ctx.origin ?? ctx;
}

/**
 * Whether two contexts play the same chosen item (ADR-0020 §3.9, E7): `(origin?.accountId ??
 * accountId, origin?.itemKey ?? itemKey)`. For the previous-channel history and the settle check
 * only; the same-channel adopt keeps comparing a context's own account and key (zapper.ts
 * `sameChannel`), so a channel picked from account A never takes over a copy playing from B.
 */
export function sameChosen(a: PlayContext, b: PlayContext): boolean {
  const x = chosenOf(a);
  const y = chosenOf(b);
  return x.accountId === y.accountId && x.itemKey === y.itemKey;
}

/**
 * Where `zap(step)` goes from `base` (US-20 AC1), past the headings that a provider sells as channels
 * (`##### SPORT #####`, CHORE-NAMES-20). In a list of nothing else they are what there is to walk. Null
 * when there is no list.
 */
export function zapTarget(base: PlayContext, step: 1 | -1): PlayContext | null {
  const list = base.zapList;
  if (list === undefined) return null;
  const { entries, index } = list;
  const next = wrapIndex(index, step, entries.length);
  if (next === null) return null;
  for (let passed = 0; passed < entries.length; passed += 1) {
    const at = wrapIndex(next, step * passed, entries.length) ?? next;
    const item = entries[at]?.item;
    if (item?.kind !== 'live' || !isHeading(item.name)) return contextAt(base, at);
  }
  return contextAt(base, next);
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
