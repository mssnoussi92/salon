// The other accounts that have a channel (US-72, CORE-21c; 05 §4.6): a favourite's row knows only the
// accounts where it is one, a category's row those that have a list of that name. Its sheet asks the
// household's others once it opens, through the finder of a film's Sources and of a failed channel
// (ADR-0020 §2.4): their indexes on the home server, then the lists of the same name, two an account at
// most, never a whole catalogue; what the device or this session has already is asked of nobody.
// Closing the sheet stops it. In the first download by its type alone.
import type { AccountItem, ChannelSource, FindRun } from '@salon/core/app';
import { splitItemKey, type AccountId } from '@salon/core/domain';
import { writable, type ReadableStore } from '@salon/core/ports';

/** What the root's other-sources parts give, a lazy chunk. */
export interface ChannelCopies {
  /** The copies of a channel in every other account but those of `exclude`. */
  channelCopies(channel: AccountItem, exclude: readonly AccountId[], signal: AbortSignal): FindRun;
}

/** Null with one saved account, or when the chunk didn't load. Never rejects. */
export type LoadChannelCopies = () => Promise<ChannelCopies | null>;

export interface Elsewhere {
  /** In the order they came: nothing moves under the focus. */
  readonly sources: readonly ChannelSource[];
  readonly looking: boolean;
}

/** The sources that `known`, a row's own, are without. */
export function lookElsewhere(
  load: LoadChannelCopies,
  known: readonly ChannelSource[],
  signal: AbortSignal,
): ReadableStore<Elsewhere> {
  const [first] = known;
  const found = writable<Elsewhere>({ sources: [], looking: first !== undefined });
  const look = async (channel: ChannelSource): Promise<void> => {
    const copies = await load();
    if (copies !== null && !signal.aborted) {
      const exclude = [...new Set(known.map(({ accountId }) => accountId))];
      const run = copies.channelCopies(channel, exclude, signal);
      const take = (): void => {
        const { sources } = found.get();
        const had = new Set(sources.map(({ accountId }) => accountId));
        // Only the same channel for sure, as the rows of a list are made.
        const more = run.results
          .get()
          .flatMap((row) =>
            row.state === 'found' && !had.has(row.accountId) ? row.candidates : [],
          )
          .flatMap(({ accountId, item, itemKey, langHint, level }): readonly ChannelSource[] => {
            const libraryKey = splitItemKey(itemKey)?.libraryKey;
            return level !== 'exact' || libraryKey === undefined
              ? []
              : [{ accountId, libraryKey, item, itemKey, langHint }];
          });
        if (more.length > 0) found.set({ sources: [...sources, ...more], looking: true });
      };
      const stop = run.results.subscribe(take);
      take();
      await run.done;
      take();
      stop();
    }
    if (!signal.aborted) found.set({ ...found.get(), looking: false });
  };
  if (first !== undefined) void look(first);
  return found;
}
