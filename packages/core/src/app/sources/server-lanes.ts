// Whose turn it is in a look (CORE-21b; ADR-0020 §2.4): several servers side by side, one account at a
// time on each. Two accounts on one server never ask it at once: some providers refuse that.
import type { AccountId, SourceKey } from '../../domain/index.ts';

interface ServerLanes {
  readonly ids: readonly AccountId[];
  /** Servers side by side. */
  readonly lanes: number;
  readonly serverOf: (id: AccountId) => SourceKey | undefined;
  /** The smaller goes first, then the order given. Read each time a lane is free. */
  readonly rank: (id: AccountId) => number;
  /** Nobody else is taken once it is. */
  readonly isOver: () => boolean;
  /**
   * `isAwaited`: another account could be looked in meanwhile. `later`: this one goes after all the
   * others, and nobody is said to wait for it any more.
   */
  readonly look: (id: AccountId, isAwaited: () => boolean) => Promise<'done' | 'later'>;
}

export async function inServerLanes(o: ServerLanes): Promise<void> {
  const { serverOf, rank, isOver, look } = o;
  const queue = [...o.ids];
  const later = new Set<AccountId>();
  const asked = new Set<SourceKey | undefined>();
  const isFree = (id: AccountId): boolean => !asked.has(serverOf(id));

  function next(): AccountId | undefined {
    const free = queue.filter(isFree);
    const first = free.filter((id) => !later.has(id));
    // A stable sort: the order given within a rank.
    const [id] = (first.length > 0 ? first : free).sort((a, b) => rank(a) - rank(b));
    if (id !== undefined) queue.splice(queue.indexOf(id), 1);
    return id;
  }

  // One that finds nothing free ends: what is left is on the others' servers, and they go on with it.
  const lane = async (): Promise<void> => {
    for (
      let id = isOver() ? undefined : next();
      id !== undefined;
      id = isOver() ? undefined : next()
    ) {
      const [current, server] = [id, serverOf(id)];
      asked.add(server);
      const isAwaited = (): boolean =>
        !later.has(current) &&
        queue.some((one) => !later.has(one) && (isFree(one) || serverOf(one) === server));
      const end = await look(current, isAwaited);
      asked.delete(server);
      if (end === 'done') continue;
      later.add(current);
      queue.push(current);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.lanes) }, lane));
}
