// What Home reads of the taking-part accounts besides their libraries (US-69 AC3; ADR-0020 §10.1,
// §10.6): Up next's series details, and each account's live categories, so grouped Live TV opens on
// cached data. Both in the background lane; Home's rows wait for neither.
// - In turns: Home reads at most HOME_TURNS accounts at once, so of the pool's lookup sessions one
//   stays free for what opens in front, and Home's own reads never close each other's (ADR-0020
//   §1.4). The account in use never waits. These turns are Home's own: grouped Live TV's never
//   wait for them.
// - The warm-up starts with the account in use, as Home does with one account; the others' lists
//   wait until the rows are drawn. An account that is slow or down keeps its turn for 1 s, and nothing else;
//   its failure is Live TV's to show.
// - Home closed: what waits for its turn is dropped; what runs goes on, and Live TV joins it.
import {
  POOL_LIMITS,
  createTurns,
  type AccountsView,
  type CatalogueService,
} from '@salon/core/app';
import { fail, type AccountId } from '@salon/core/domain';
import type { Clock, ReadableStore, Unsubscribe } from '@salon/core/ports';
import type { AccountPages } from '../../shell/types.ts';

/** The accounts Home reads at once. */
export const HOME_TURNS = POOL_LIMITS.maxLookupSessions - 1;

/** One account's catalogue as Home reads it, in its turn. */
type HomeCatalogue = Pick<CatalogueService, 'categories' | 'seriesDetail' | 'onRevalidated'>;

export interface HomeCatalogues {
  /** The account's, the same object at each call. */
  of(id: AccountId): HomeCatalogue;
  /** Home closed: the reads still waiting for their turn never start. */
  dispose(): void;
}

export function createHomeCatalogues(
  accounts: Pick<AccountPages, 'list' | 'catalogue'>,
  clock: Pick<Clock, 'after'>,
): HomeCatalogues {
  const closed = new AbortController();
  const turns = createTurns(
    HOME_TURNS,
    (id) => accounts.list.get().some((account) => account.isActive && account.id === id),
    clock,
  );
  const made = new Map<AccountId, HomeCatalogue>();

  /** `read` in the account's turn; rejects without reading when Home closed first. */
  async function inTurn<T>(id: AccountId, read: () => Promise<T>): Promise<T> {
    let answer: { readonly value: T } | undefined;
    await turns.run(id, closed.signal, async () => {
      answer = { value: await read() };
    });
    if (answer === undefined) throw fail('UNKNOWN', 'load-detail');
    return answer.value;
  }

  function make(id: AccountId): HomeCatalogue {
    const catalogue = accounts.catalogue(id);
    return {
      categories: (kind, o) => inTurn(id, () => catalogue.categories(kind, o)),
      seriesDetail: (seriesId, o) => inTurn(id, () => catalogue.seriesDetail(seriesId, o)),
      onRevalidated: (listener) => catalogue.onRevalidated(listener),
    };
  }

  return {
    of(id) {
      let catalogue = made.get(id);
      if (catalogue === undefined) {
        catalogue = make(id);
        made.set(id, catalogue);
      }
      return catalogue;
    },
    dispose: () => closed.abort(),
  };
}

export interface WarmUpDeps {
  readonly takingPart: AccountsView['takingPart'];
  readonly catalogues: Pick<HomeCatalogues, 'of'>;
  /** The account in use, whose list never waits. */
  readonly inUse: () => AccountId | undefined;
  /** Home drew its rows: the other accounts' lists may be read. */
  readonly drawn: ReadableStore<boolean>;
  /** The accounts whose list this Home has asked for. */
  readonly warmed: Set<AccountId>;
}

/** Reads each taking-part account's live categories once, one that joins later too. */
export function warmLiveTv(deps: WarmUpDeps): Unsubscribe {
  const { takingPart, catalogues, inUse, drawn, warmed } = deps;
  const warm = (): void => {
    const ids = takingPart.get();
    for (const id of ids) {
      if (warmed.has(id) || !(drawn.get() || id === inUse())) continue;
      warmed.add(id);
      catalogues
        .of(id)
        .categories('live', { priority: 'background' })
        .catch(() => undefined);
    }
    // One that left and comes back (its details replaced) is read again.
    for (const id of [...warmed]) if (!ids.includes(id)) warmed.delete(id);
  };
  const stops = [takingPart.subscribe(warm), drawn.subscribe(warm)];
  warm();
  return () => {
    for (const stop of stops) stop();
  };
}
