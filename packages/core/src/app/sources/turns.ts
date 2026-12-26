// Whose turn it is to be read (CORE-19d1; ADR-0020 §1.4). Main thread.
//
// The pool keeps at most `maxLookupSessions` sessions held only by `lookup`. Past that, an open
// closes the least recently used one, even with its request running, so reading more accounts than
// that at once makes them cut each other off. Here the accounts past the limit wait instead, across
// every call that shares these turns: an entry opened while the rail is still being read, and the
// lists of the other kinds, since the pool's limit is for them all together (CHORE-LIB-15).
//
// - One whose read takes longer than `TURN_LIMITS.lateMs` gives its turn to the next and goes on by
//   itself (§1.6): accounts that never answer don't keep the others waiting. From then on, and until
//   it ends in time again, it goes after the others. At most `openAtMost` are read at once, those
//   included. The data runtime's scheduler bounds the requests themselves, server by server.
// - An account that is being read already is joined: its session is open.
// - The account in use never waits (its session is no lookup session), but it is counted.
// - The others go in the order they asked; one whose call is aborted leaves the queue.
import type { AccountId } from '../../domain/index.ts';
import type { Clock, ReadableStore } from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import { POOL_LIMITS, TURN_LIMITS } from './limits.ts';
import type { Turns } from './types.ts';

/** The app's turns: as many accounts at once as its pool keeps lookup sessions. One per pool. */
export const createAccountTurns = (
  accounts: ReadableStore<readonly AccountView[]>,
  clock: Pick<Clock, 'after'>,
): Turns =>
  createTurns(
    POOL_LIMITS.maxLookupSessions,
    (id) => accounts.get().some((one) => one.isActive && one.id === id),
    clock,
  );

/** Without `clock` a turn lasts until its work ends, however long. */
export function createTurns(
  limit: number,
  inUse: (id: AccountId) => boolean,
  clock?: Pick<Clock, 'after'>,
): Turns {
  /** The accounts being read, with how many calls read each. */
  const reading = new Map<AccountId, number>();
  /** Of those, the ones that have given their turn up. */
  const late = new Set<AccountId>();
  /** Whose last read was late. */
  const slow = new Set<AccountId>();
  let waiting: readonly { readonly id: AccountId; readonly go: () => void }[] = [];

  const isFull = (): boolean =>
    reading.size - late.size >= limit || reading.size >= TURN_LIMITS.openAtMost;

  function admitThose(which: (id: AccountId) => boolean): void {
    waiting = waiting.filter(({ id, go }) => {
      if (!which(id) || (isFull() && !reading.has(id) && !inUse(id))) return true;
      reading.set(id, (reading.get(id) ?? 0) + 1);
      go();
      return false;
    });
  }

  function admit(): void {
    admitThose((id) => !slow.has(id));
    admitThose(() => true);
  }

  /** From its turn's start; the call that is returned says that the work has ended. */
  function begin(id: AccountId): () => void {
    let isLate = false;
    const cancel = clock?.after(TURN_LIMITS.lateMs, () => {
      isLate = true;
      late.add(id);
      slow.add(id);
      admit();
    });
    return () => {
      cancel?.();
      if (!isLate) slow.delete(id);
      const left = (reading.get(id) ?? 1) - 1;
      if (left === 0) {
        reading.delete(id);
        late.delete(id);
      } else reading.set(id, left);
      admit();
    };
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
      const end = begin(id);
      try {
        await work();
      } finally {
        end();
      }
    },
  };
}
