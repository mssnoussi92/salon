// An answer across the accounts while some of them are still being read (US-67; ADR-0020 §4.5), for
// Live TV (./grouped-model.ts) and the channel list over the video (CHORE-LIVE-15,
// ../player/guide-model.ts): an account that is slow or down (03 §6.2: a minute or two to fail) never hides
// what the others gave. A part shows at once when nothing of it can move any more (the first
// account is in it, or failed: the others only add to its end), else after a second, so the lists
// don't jump under the eyes while two quick accounts answer. Framework-free; nothing is logged.
import type { GroupedChannel, GroupedChannels, GroupNote, LiveGroup } from '@salon/core/app';
import type { AccountId } from '@salon/core/domain';
import type { Clock, Unsubscribe } from '@salon/core/ports';

/** An answer without the first account, or the entry to open, waits this long before it shows. */
export const PARTIAL_WAIT_MS = 1_000;

/**
 * Partial answers as they come: at once when one is `settled` or once one has shown, else a second
 * after the first of them, the latest one then. `keep` gets the stop of the second's wait: for the
 * whole answer, or a reading that is let go.
 */
export function held<T>(
  clock: Clock,
  settled: (soFar: T) => boolean,
  take: (soFar: T) => void,
  keep: (stop: Unsubscribe) => void,
): (soFar: T) => void {
  let open = false;
  let waiting: { soFar: T; readonly stop: Unsubscribe } | undefined;
  return (soFar) => {
    if (open || settled(soFar)) {
      open = true;
      waiting?.stop();
      take(soFar);
    } else if (waiting !== undefined) {
      waiting.soFar = soFar;
    } else {
      const stop = clock.after(PARTIAL_WAIT_MS, () => {
        open = true;
        if (waiting !== undefined) take(waiting.soFar);
      });
      waiting = { soFar, stop };
      keep(stop);
    }
  };
}

/** The members of an entry that give channels, as one value: another set means other rows. */
export const membersOf = ({ members }: LiveGroup): string =>
  members
    .filter((member) => member.visible)
    .map((member) => `${member.accountId} ${member.category.id}`)
    .join('|');

/** The account asked first for an entry's channels: a failure of them all is told as its own. */
export const firstOf = ({ members }: LiveGroup): AccountId | null =>
  members.find((member) => member.visible)?.accountId ?? null;

/** The accounts with a category among `groups`. */
export const accountsOf = (groups: readonly LiveGroup[]): ReadonlySet<AccountId | null> =>
  new Set(groups.flatMap(({ members }) => members.map((member) => member.accountId)));

/** The accounts with a channel among `rows`. */
export const accountsIn = (rows: readonly GroupedChannel[]): ReadonlySet<AccountId | null> =>
  new Set(rows.flatMap(({ sources }) => sources.map((source) => source.accountId)));

export const noted = (notes: readonly GroupNote[], id: AccountId | null): boolean =>
  notes.some((note) => note.accountId === id);

/** The first account gave its channels, or failed: no later answer comes above what is in. */
export const firstIsIn = ({ rows, notes }: GroupedChannels, first: AccountId | null): boolean =>
  noted(notes, first) || accountsIn(rows).has(first);
