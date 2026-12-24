// One call to a saved account's catalogue for the lists and the search of several accounts (ADR-0020
// §1.1; CORE-19d, CORE-16): under a `lookup` hold, the account in use's too (on its open session that
// opens nothing). The caller has the account's turn (./turns.ts).
import { fail, type AccountId, type OperationId } from '../../domain/index.ts';
import type { CatalogueRepository } from '../../data/index.ts';
import type { GroupedListsDeps } from './types.ts';

export async function lookUp<T>(
  { pool, data }: Pick<GroupedListsDeps, 'pool' | 'data'>,
  id: AccountId,
  op: OperationId,
  signal: AbortSignal | undefined,
  call: (catalogue: CatalogueRepository) => Promise<T>,
): Promise<T> {
  for (let tries = 0; ; tries += 1) {
    if (signal?.aborted === true) throw fail('UNKNOWN', op);
    const hold = await pool.hold(id, 'lookup', op);
    try {
      return await call(data.catalogue(id));
    } catch (caught) {
      // Its session ended under the call: the account was replaced, or another service's lookup
      // needed the room (the pool's limit, §1.4; the turns keep their own calls within it). Once
      // more, on the session a new hold opens.
      if (tries > 0 || !hold.ended.aborted) throw caught;
    } finally {
      hold.release();
    }
  }
}
