// GroupedLive (CORE-19d; ADR-0020 §4; OD-14 item 4, OD-15 item 1): one Live TV over every taking-part
// account. The rail's entries, an entry's rows, "Hide this category", the favourites of every
// library and their stars, and now/next by account. Main thread. When it shows, and the setting,
// are ./grouped-live-setting.ts's.
//
// - The rail, one member's channels, hide, each library's favourites and what changed behind the
//   screen are ./grouped-lists.ts's, which the film and series rails share (§11.5): what is read,
//   in which order, by whose choices, and what a log says are written there.
// - An entry's channels: its visible members' categories, one per account at a time, the accounts
//   side by side; merged into rows (./grouping.ts, §4.6), as the favourites are (§4.7).
// - Now/next is the source's own account's, through AccountCatalogues (§4.8), in its turn too.
import {
  fail,
  ITEM_MATCHING_RULES,
  type LibrarySnapshot,
  type Programme,
} from '../../domain/index.ts';
import { derived } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import { librarySnapshotOf } from '../library/snapshot.ts';
import { createGroupedLists, type Part } from './grouped-lists.ts';
import { mergeSources, rowsOf, type MemberItems } from './grouping.ts';
import type { ChannelSource, GroupedChannel, GroupedLive, GroupedLiveDeps } from './types.ts';

/** What the library keeps of a source: its item, with its category's tags when it has any. */
const recordOf = ({ libraryKey, item, langHint }: ChannelSource): LibrarySnapshot =>
  librarySnapshotOf(libraryKey, item, langHint.length === 0 ? {} : { langTags: langHint });

export function createGroupedLive(deps: GroupedLiveDeps): GroupedLive {
  const rules = deps.rules ?? ITEM_MATCHING_RULES;
  const lists = createGroupedLists('live', deps);
  const { favourites } = lists;
  const isFavourite = ({ libraryKey, itemKey }: ChannelSource): boolean =>
    favourites.has(libraryKey, itemKey);
  const starred = derived(
    [favourites.stars],
    () =>
      ({ sources }: GroupedChannel): boolean =>
        sources.some(isFavourite),
  );

  return {
    rail: (o) => lists.rail(o),

    channels(group, o = {}) {
      const parts = group.members
        .filter((member) => member.visible)
        .map((member): Part<MemberItems> => ({
          accountId: member.accountId,
          async load() {
            const [items] = await Promise.all([
              lists.items(member, o),
              // `starred` answers for its rows at once.
              favourites.ready(member.libraryKey),
            ]);
            return { member, items };
          },
        }));
      return lists.gather('load-category', parts, o, (loaded, notes) => ({
        rows: rowsOf(loaded, rules),
        notes,
      }));
    },

    async favourites() {
      const found = await lists.favouriteItems();
      return mergeSources(
        found.map(({ at }) => at),
        rules,
      );
    },

    starred,

    async setFavourite(row, on) {
      const [first] = row.sources;
      const failed: unknown[] = [];
      await lists.writeFavourites(async () => {
        if (!on) {
          await Promise.all(row.sources.map(({ libraryKey }) => favourites.ready(libraryKey)));
        }
        // Two accounts on one server have one record between them.
        const starredKeys = new Map(
          row.sources.filter(isFavourite).map((source) => [source.itemKey, source]),
        );
        await Promise.all(
          (on ? [first] : [...starredKeys.values()]).map((source) =>
            favourites.set(recordOf(source), on).catch((caught: unknown) => failed.push(caught)),
          ),
        );
      });
      if (failed.length > 0) throw failAs(failed[0], 'save-library');
    },

    async nowNext(accountId, channels, o = {}) {
      let answer: ReadonlyMap<string, readonly Programme[]> | undefined;
      await deps.turns.run(accountId, o.signal, async () => {
        answer = await deps.catalogues.of(accountId).nowNext(channels, o);
      });
      // Aborted before its turn.
      if (answer === undefined) throw fail('UNKNOWN', 'load-epg');
      return answer;
    },

    hide: (group) => lists.hide(group),

    onChanged: (listener) =>
      lists.onChanged((change) => {
        listener(change.what === 'items' ? { ...change, what: 'channels' } : change);
      }),

    dispose: () => lists.dispose(),
  };
}
