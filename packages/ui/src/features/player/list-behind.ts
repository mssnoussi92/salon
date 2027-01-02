// The list of a channel that started without one, while it is looked for (US-16, US-20; ./find-list.ts):
// what a press does before it is there. The search starts with the picture, so nothing is in its way, or
// with the first press. A press waits for the list and is done then, the last one only: nobody sees where
// a second one goes. It says so when it takes long; when no list comes, it says that too, and the next
// press asks again: no key is dead.
import { writable, type Clock, type ReadableStore } from '@salon/core/ports';
import type { ZapList } from './find-list.ts';

/** A press that has waited this long says that the channels are being looked for. */
export const LIST_SLOW_MS = 1_000;

export interface ListBehind {
  readonly list: ReadableStore<ZapList | null>;
  /** The picture is there, or won't come: the list is looked for. Nothing once it is, or was. */
  start(): void;
  /** `act` once the list is there, instead of what waited; `orElse` when none comes, or it says so. */
  whenThere(act: () => void, orElse?: () => void): void;
  /** What waits is no longer wanted: something else was chosen. */
  forget(): void;
  dispose(): void;
}

export function createListBehind(deps: {
  readonly clock: Pick<Clock, 'after'>;
  /** Null: no list has the channel, or none came. */
  readonly find: (signal: AbortSignal) => Promise<ZapList | null>;
  readonly say: (what: 'slow' | 'failed') => void;
}): ListBehind {
  const { clock, find, say } = deps;
  const list = writable<ZapList | null>(null);
  const leave = new AbortController();
  let search: 'not yet' | 'on' | 'over' = 'not yet';
  let waiting: { readonly act: () => void; readonly orElse: () => void } | null = null;
  let stopSlow: (() => void) | undefined;

  function forget(): void {
    waiting = null;
    stopSlow?.();
    stopSlow = undefined;
  }

  function over(found: ZapList | null): void {
    if (leave.signal.aborted) return;
    search = 'over';
    const waited = waiting;
    forget();
    if (found === null) {
      waited?.orElse();
      return;
    }
    list.set(found);
    waited?.act();
  }

  function begin(): void {
    search = 'on';
    find(leave.signal).then(over, () => over(null));
  }

  return {
    list,
    start() {
      if (search === 'not yet') begin();
    },
    whenThere(act, orElse = () => say('failed')) {
      if (list.get() !== null) {
        act();
        return;
      }
      waiting = { act, orElse };
      stopSlow ??= clock.after(LIST_SLOW_MS, () => say('slow'));
      if (search !== 'on') begin();
    },
    forget,
    dispose() {
      leave.abort();
      forget();
    },
  };
}
