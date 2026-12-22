// Grouped Live TV's zap lists (US-67; ADR-0020 §4.8, §4.9): what CH±, the live swipe, previous
// channel and the channel list over the video walk when a channel was chosen from a grouped entry.
// Each row is one entry, from its source that plays (the first, or the one the row's menu chose),
// with its own account (`ZapEntry.accountId`), so a zap crosses accounts. The rows a list was built
// from, Home's favourite channels under All accounts too (US-69b), are kept by the entries array
// the controller keeps (ports `PlayContext.zapList`: the same reference from zap to zap), so the
// other-sources policy finds a failed row's other sources with no lookup (`sourcesOf`, §4.9), and
// the list over the video draws the rows' stars. In the first download (the root makes one): tiny
// and pure, no I/O, nothing logged.
import type { ChannelSource, GroupedChannel, SourceCandidate } from '@salon/core/app';
import type { PlayContext, ZapEntry } from '@salon/core/ports';

/** The zap list ID of a grouped entry (its key, or Favourites'): never a category's (lists.ts). */
export const groupListIdOf = (entryId: string): string => `group:${entryId}`;

/** The grouped entry a zap list ID names, or null for any other list. */
export function entryOfList(listId: string): string | null {
  return listId.startsWith('group:') ? listId.slice('group:'.length) : null;
}

/**
 * One source as a zap entry: it plays from its own account, with its category's tags. CORE-19d's
 * `zapEntryOf` does the same, but this file is in the first download, and importing it would bring
 * its whole module there (4 KB).
 */
function zapEntryOf({ accountId, item, itemKey, langHint }: ChannelSource): ZapEntry {
  return langHint.length === 0
    ? { itemKey, item, accountId }
    : { itemKey, item, langHint, accountId };
}

/**
 * A grouped list's zap entries, a row each, from its first source (as CORE-19d's
 * `zapEntriesOfRows`); `chosen` plays another source of the row at `index` (the row's menu, US-67b).
 */
export function zapEntriesWith(
  rows: readonly GroupedChannel[],
  chosen?: { readonly index: number; readonly source: ChannelSource },
): readonly ZapEntry[] {
  return rows.map((row, i) =>
    zapEntryOf(chosen !== undefined && chosen.index === i ? chosen.source : row.sources[0]),
  );
}

/** A row's source as another account's copy of it: every source of a row is an exact match. */
const candidateOf = ({ accountId, item, itemKey, langHint }: ChannelSource): SourceCandidate => ({
  accountId,
  item,
  itemKey,
  level: 'exact',
  langHint,
});

export interface GroupedZapLists {
  /** Keeps the rows `entries` was built from, a row each, in order. */
  keep(entries: readonly ZapEntry[], rows: readonly GroupedChannel[]): void;
  /** The rows of a grouped zap list; null for a list built otherwise (a category's, or one account's Home). */
  rowsOf(entries: readonly ZapEntry[]): readonly GroupedChannel[] | null;
  /**
   * The other-sources policy's `sourcesOf` (ADR-0020 §4.9): every source of the row `ctx` plays, in
   * the order they play, when it plays a row of a grouped list (or a copy of one, `origin`); null
   * otherwise, and the policy asks its finder. The policy leaves out the failed account itself.
   */
  readonly sourcesOf: (ctx: PlayContext) => readonly SourceCandidate[] | null;
}

export function createGroupedZapLists(): GroupedZapLists {
  // Weak: a list the controller and the screens let go goes with its rows.
  const kept = new WeakMap<readonly ZapEntry[], readonly GroupedChannel[]>();
  return {
    keep(entries, rows) {
      if (entries.length === rows.length) kept.set(entries, rows);
    },
    rowsOf: (entries) => kept.get(entries) ?? null,
    sourcesOf(ctx) {
      const list = ctx.zapList;
      if (list === undefined) return null;
      const row = kept.get(list.entries)?.[list.index];
      if (row === undefined) return null;
      // The context plays the row: one of its sources, or a copy of one (its origin).
      const { accountId, itemKey } = ctx.origin ?? ctx;
      const plays = row.sources.some(
        (source) => source.accountId === accountId && source.itemKey === itemKey,
      );
      return plays ? row.sources.map(candidateOf) : null;
    },
  };
}
