// What the channels on Home show now and next (UI-14; US-23; 05 §2.17), kept by the feature between two
// visits, so that Back to Home draws the evening at once. The rules are Live TV's own (now-next.ts):
// only the channels in sight, once they have stayed 300 ms, one channel a call, an answer kept 5 min.
// Behind it the repository sends 2 requests at a time to a provider and pauses for an hour after 3
// failures in a row; under All accounts a channel is asked of its first source alone, in grouped Live
// TV's turns. So a household of 22 accounts asks as many as it sees channels, never 22 at once.
import type { AccountId, ItemKey, ItemSummary, Programme } from '@salon/core/domain';
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { createProgrammes, type RowProgrammes } from '../live/now-next.ts';

/** A channel as its programmes are asked for (05 §2.17): of which account, and under which key. */
export interface EveningChannel {
  readonly key: ItemKey;
  readonly item: ItemSummary;
  readonly accountId?: AccountId;
}

type Ask = (
  channel: EveningChannel,
  signal: AbortSignal,
) => Promise<readonly Programme[] | undefined>;

export interface EveningProgrammes extends Omit<RowProgrammes<EveningChannel>, 'dispose'> {
  /** The channels whose last answer had no programme, a failure included (US-23 AC3). */
  readonly silent: ReadableStore<ReadonlySet<ItemKey>>;
  /** The Home on screen says whom to ask, until it closes: then nothing more is asked. */
  from(ask: Ask): Unsubscribe;
}

export function createEveningProgrammes(clock: Clock): EveningProgrammes {
  const silent = writable<ReadonlySet<ItemKey>>(new Set());
  let source: Ask | null = null;

  /** Notes whether `key` has any programme. */
  const heard = (key: ItemKey, some: boolean): void => {
    if (silent.get().has(key) !== some) return;
    const next = new Set(silent.get());
    if (some) next.delete(key);
    else next.add(key);
    silent.set(next);
  };

  const rows = createProgrammes<EveningChannel>({
    clock,
    keyOf: ({ key }) => key,
    async ask(channel, signal) {
      let found: readonly Programme[] | undefined;
      try {
        found = await source?.(channel, signal);
      } finally {
        // One that left the screen has said nothing.
        if (!signal.aborted) heard(channel.key, (found?.length ?? 0) > 0);
      }
      return found;
    },
  });

  return {
    programmes: rows.programmes,
    silent,
    show: (channels) => rows.show(channels),
    refresh: () => rows.refresh(),
    from(ask) {
      source = ask;
      return () => {
        // The next Home may be there before this one goes.
        if (source !== ask) return;
        source = null;
        rows.show([]);
      };
    },
  };
}
