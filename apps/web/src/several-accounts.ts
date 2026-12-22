// Several accounts together on the screens (US-69; ADR-0020 §9, §12; OD-15): the composition
// root's part, with the accounts saved in this browser's storage (a page session has one account
// and no view to keep). In the first download: the header's chip names the view at first paint.
// - The view (CORE-19e's `AccountsView`): All accounts, the default, or the account in use alone,
//   read from salon-library before the shell mounts, so the chip never shows the other one first.
//   Its switch is the saved accounts' own (US-07): when the new account doesn't open, the one
//   before is brought back, then the choice rejects and the view stays.
// - Any saved account's catalogue (`AccountCatalogues`) and what a route that names an account
//   needs (`?acc=`): the film's, the series' and the player's pages, and an episode's place in its
//   series for other sources.
// - "Live TV from every account" (CORE-19d's `GroupedLiveSetting`), read with the view: Live TV's
//   lists across the accounts are a lazy chunk (./grouped-live.ts).
// Nothing here logs a nickname, a host or an AccountId.
import {
  createAccountCatalogues,
  createAccountsView,
  createGroupedLiveSetting,
  type AccountCatalogues,
  type AccountServices,
  type AccountsView,
  type CatalogueService,
  type GroupedLiveSetting,
} from '@salon/core/app';
import type { DataClient } from '@salon/core/data';
import { AppFailure, parseAccountId } from '@salon/core/domain';
import type { Clock, Db, Logger } from '@salon/core/ports';
import type { AccountPages, SavedAccounts } from '@salon/ui';

export interface SeveralAccountsDeps {
  readonly services: Pick<AccountServices, 'pool' | 'activeId' | 'account' | 'session'>;
  /** The saved accounts as every screen shows them (session.ts). */
  readonly saved: Pick<SavedAccounts, 'list' | 'activate'>;
  /** The account in use's catalogue (CORE-10). */
  readonly catalogue: CatalogueService;
  readonly data: Pick<DataClient, 'catalogue'>;
  /** salon-library: the records of the view and of "Live TV from every account". */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
  /** The replace form (US-08) and the Status (US-50) of an account. */
  readonly replace: AccountPages['replace'];
  readonly status: AccountPages['status'];
}

export interface SeveralAccounts {
  /** The chooser's and the header's (AccountsDeps.view), and the lists' across the accounts. */
  readonly view: AccountsView;
  /** The shell's (ShellOptions.accounts). */
  readonly pages: AccountPages;
  readonly catalogues: AccountCatalogues;
  /** "Live TV from every account", and whether Live TV is grouped now. */
  readonly groupedLive: GroupedLiveSetting;
}

export async function startSeveralAccounts(deps: SeveralAccountsDeps): Promise<SeveralAccounts> {
  const { services, saved, catalogue, data, db, clock, log } = deps;
  const { accounts, active } = services.session;
  const view = createAccountsView({
    session: {
      accounts,
      async activate(id) {
        const result = await saved.activate(id);
        if (result.kind === 'failed') throw new AppFailure(result.error);
      },
    },
    account: services.account,
    db,
    clock,
    log,
  });
  const catalogues = createAccountCatalogues({
    catalogue,
    active,
    activeId: services.activeId,
    pool: services.pool,
    data,
    accounts,
    log,
  });
  const groupedLive = createGroupedLiveSetting({ view, accounts, db, clock, log });
  await Promise.all([view.load(), groupedLive.load()]);
  return {
    view,
    catalogues,
    groupedLive,
    pages: {
      list: saved.list,
      together: view.together,
      find(id) {
        const known = parseAccountId(id);
        const account = known === null ? undefined : services.account(known);
        return account === undefined ? null : { id: account.id, libraryKey: account.libraryKey };
      },
      catalogue: (id) => catalogues.of(id),
      replace: deps.replace,
      status: deps.status,
    },
  };
}
