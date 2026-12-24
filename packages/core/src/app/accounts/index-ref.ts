// The search index the companion has of an account (CORE-16; ADR-0007 §5): its ID and when it was
// built, in the account's own record. Written in the queue of account changes, so never over a
// replace or a removal that runs.
import type { Account, AccountId } from '../../domain/index.ts';
import type { Logger } from '../../ports/index.ts';
import { failAs } from './rules.ts';
import type { SessionCore } from './session-service.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type IndexRef = NonNullable<Account['indexRef']>;

/** `AccountServices.keepIndexRef`. */
export function indexRefKeeper(
  { state, records }: Pick<SessionCore, 'state' | 'records'>,
  log: Logger,
): (id: AccountId, ref: IndexRef | null, loginAt: number) => Promise<void> {
  return (id, ref, loginAt) =>
    state.serial(async () => {
      const account = state.get(id);
      if (account === undefined || state.replacedSince(id, loginAt)) return;
      const next: Mutable<Account> = { ...account };
      if (ref === null) delete next.indexRef;
      else next.indexRef = ref;
      state.keep(next);
      try {
        await records.put(next);
      } catch (caught) {
        log.warn('accounts: index not kept', { code: failAs(caught, 'save-library').error.code });
      }
    });
}
