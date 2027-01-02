// The accounts' indexes for the other-sources finder (CORE-21; ADR-0020 §2.4), without a search
// screen: what is known of them, and the question itself with its patience (index-search.ts). It asks
// for no build, ever: it is asked when a film or a channel has just failed, and a build beside what
// plays next would spoil it (OD-23, OD-27). An account without an index gets one the next time Search or
// a smart category opens (account-indexes.ts).
import type { Account, AccountId } from '../../domain/index.ts';
import type { Clock, CompanionClient, Logger } from '../../ports/index.ts';
import type { TitleIndex } from '../sources/types.ts';
import { createIndexSearch } from './index-search.ts';
import { SEARCH_LIMITS } from './limits.ts';

interface TitleIndexDeps {
  readonly index: Pick<CompanionClient['index'], 'search'>;
  readonly capabilities: Pick<CompanionClient['capabilities'], 'get'>;
  readonly account: (id: AccountId) => Pick<Account, 'indexRef'> | undefined;
  /** The companion no longer has the account's index: its record must not name it any more. */
  readonly forget: (id: AccountId) => void;
  readonly clock: Clock;
  readonly log: Logger;
}

export function createTitleIndex(deps: TitleIndexDeps): TitleIndex & { dispose(): void } {
  const { index, capabilities, account, forget, clock, log } = deps;
  const available = { get: () => capabilities.get()?.features.searchIndex === true };
  const known = (id: AccountId) => account(id)?.indexRef ?? null;
  const indexes = {
    available,
    refOf: known,
    gone: (id: AccountId, indexId: string): void => {
      // Another one may have been built since the question.
      if (known(id)?.indexId === indexId) forget(id);
    },
  };
  const asked = createIndexSearch({ indexes, index, clock, log }, SEARCH_LIMITS);
  return { ...asked, refOf: (id) => (available.get() ? known(id) : null) };
}
