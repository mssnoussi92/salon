// Whose turn it is to be read (CORE-19d1; ADR-0020 §1.4). Main thread.
//
// The pool keeps at most `maxLookupSessions` sessions held only by `lookup`. Past that, an open
// closes the least recently used one, even with its request running, so reading more accounts than
// that at once makes them cut each other off. Here the accounts past the limit wait instead, across
// every call that shares these turns: an entry opened while the rail is still being read, and the
// lists of the other kinds, since the pool's limit is for them all together (CHORE-LIB-15).
//
// - An account that is being read already is joined: its session is open.
// - The account in use never waits (its session is no lookup session), but it is counted.
// - The others go in the order they asked; one whose call is aborted leaves the queue.
import type { AccountId } from '../../domain/index.ts';
import type { ReadableStore } from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { POOL_LIMITS } from './limits.ts';
import type { Turns } from './types.ts';

/** The app's turns: as many accounts at once as its pool keeps lookup sessions. One per pool. */
export const createAccountTurns = (accounts: ReadableStore<readonly AccountView[]>): Turns =>
  createTurns(POOL_LIMITS.maxLookupSessions, (id) =>
    accounts.get().some((one) => one.isActive && one.id === id),
  );

export function createTurns(limit: number, inUse: (id: AccountId) => boolean): Turns {
  /** The accounts being read, with how many calls read each. */
  const reading = new Map<AccountId, number>();
  let waiting: readonly { readonly id: AccountId; readonly go: () => void }[] = [];

  function admit(): void {
    waiting = waiting.filter(({ id, go }) => {
      if (reading.size >= limit && !reading.has(id) && !inUse(id)) return true;
      reading.set(id, (reading.get(id) ?? 0) + 1);
      go();
      return false;
    });
  }

  function done(id: AccountId): void {
    const left = (reading.get(id) ?? 1) - 1;
    if (left === 0) reading.delete(id);
    else reading.set(id, left);
    admit();
  }

  return {
    async run(id, signal, work) {
      if (signal?.aborted === true) return;
      const admitted = await new Promise<boolean>((resolve) => {
        const leave = (): void => {
          waiting = waiting.filter((one) => one !== waiter);
          resolve(false);
        };
        const waiter = {
          id,
          go: (): void => {
            signal?.removeEventListener('abort', leave);
            resolve(true);
          },
        };
        signal?.addEventListener('abort', leave, { once: true });
        waiting = [...waiting, waiter];
        admit();
      });
      if (!admitted) return;
      try {
        await work();
      } finally {
        done(id);
      }
    },
  };
}
