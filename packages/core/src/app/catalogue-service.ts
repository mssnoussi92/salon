// The CatalogueService (CORE-10; contract in catalogue.ts; 03 §3.4.3, §3.4.4, §4.9): the active
// account's catalogue for screen models, over the DataClient's per-account repository (CORE-07c).
//
// - The active account comes from an injected store: SessionService.active (CORE-11a), or in
//   WSK-01 the composition root's own store. Only its `id` is read, so a change that keeps the
//   account (its status, its countdown) changes nothing here.
// - Each call goes to the account active when it is made. With none, it rejects at once with
//   AppFailure(UNKNOWN, op) and nothing is sent.
// - A call still waiting when the active account changes (to another one or to none) rejects at
//   once with AppFailure(UNKNOWN, op), like an aborted call, and its late answer is dropped: a
//   screen never gets one account's list after the switch. The request itself is the caller's:
//   its signal goes down as is (03 §3.4.3, §4.3), and the switch closes the old session first
//   (03 §4.9), which aborts that session's work in the data runtime (CORE-07c).
// - `onRevalidated` listeners belong to the service. While it has any, it holds one subscription
//   to the active account's repository, moved at each switch, so listeners move with the account
//   (US-07). Events of a previous account are dropped, even one already on its way. Over the RPC
//   (every profile, OD-08) that subscription follows the account's sessions as they open, so
//   subscribing before the session is open, or across a replace in place, loses nothing.
// - The store's account is read at every entry point, not only in its listener: a store listener
//   that runs before the service's own and calls the service already reaches the new account.
// - Every rejection is an AppFailure: the DataClient's as it is, anything else UNKNOWN with the
//   method's op (`toAppError` copies no message). The service holds no secret and builds no URL;
//   it logs only a listener that threw, with the store's name.
import { AppFailure, fail, toAppError } from '../domain/index.ts';
import type { AccountId, OperationId } from '../domain/index.ts';
import type { CatalogueRepository, DataClient, Revalidated } from '../data/index.ts';
import type { Logger, ReadableStore, Unsubscribe } from '../ports/index.ts';
import type { CatalogueService } from './catalogue.ts';

/** What the service reads of the active session (`ActiveSession` carries more; 03 §3.4.4). */
export interface ActiveAccount {
  readonly id: AccountId;
}

export interface CatalogueServiceDeps {
  /** The DataClient over the data worker (CORE-07c). */
  readonly data: Pick<DataClient, 'catalogue'>;
  /** `SessionService.active` (CORE-11a); in WSK-01, the root's store, set once the session is open. */
  readonly active: ReadableStore<ActiveAccount | null>;
  readonly log: Logger;
}

interface Waiting {
  /** Rejects the call with AppFailure(UNKNOWN, op). */
  readonly drop: () => void;
}

interface Subscription {
  readonly listener: (event: Revalidated) => void;
}

function asFailure(caught: unknown, op: OperationId): AppFailure {
  return caught instanceof AppFailure ? caught : new AppFailure(toAppError(caught, op));
}

export function createCatalogueService(deps: CatalogueServiceDeps): CatalogueService {
  const { data, active, log } = deps;
  const idOf = (): AccountId | null => active.get()?.id ?? null;

  let followed = idOf();
  /** Bumped at each switch: a dispatch that sees it move stops. */
  let generation = 0;
  /** The calls made for `followed` that haven't settled. */
  const waiting = new Set<Waiting>();
  const listeners = new Set<Subscription>();
  /** The subscription to `followed`'s repository, while there are listeners. */
  let upstream: Unsubscribe | undefined;

  function stopUpstream(): void {
    upstream?.();
    upstream = undefined;
  }

  function dispatch(event: Revalidated): void {
    const mine = generation;
    for (const subscription of [...listeners]) {
      // A listener switched accounts: the others don't get the old account's event.
      if (generation !== mine) return;
      // Unsubscribed by an earlier listener of this same event: not called (ports/store.ts).
      if (!listeners.has(subscription)) continue;
      try {
        subscription.listener(event);
      } catch {
        log.warn('a revalidation listener threw', { store: event.ref.store });
      }
    }
  }

  function subscribeUpstream(): void {
    stopUpstream();
    const accountId = followed;
    if (accountId === null || listeners.size === 0) return;
    let live = true;
    const stop = data.catalogue(accountId).onRevalidated((event) => {
      // A channel may still call a listener it dropped during the same event (CORE-02).
      if (live && follow() === accountId) dispatch(event);
    });
    upstream = () => {
      live = false;
      stop();
    };
  }

  /** The active account now; at a switch, drops the waiting calls and moves the subscription. */
  function follow(): AccountId | null {
    const now = idOf();
    if (now === followed) return now;
    followed = now;
    generation += 1;
    const dropped = [...waiting];
    waiting.clear();
    for (const call of dropped) call.drop();
    subscribeUpstream();
    return now;
  }

  active.subscribe(() => {
    follow();
  });

  function call<T>(
    op: OperationId,
    run: (repository: CatalogueRepository) => Promise<T>,
  ): Promise<T> {
    const accountId = follow();
    if (accountId === null) return Promise.reject(fail('UNKNOWN', op));
    return new Promise<T>((resolve, reject) => {
      const entry: Waiting = { drop: () => reject(fail('UNKNOWN', op)) };
      waiting.add(entry);
      /** False when a switch dropped the call: its answer is not given. */
      const settle = (): boolean => {
        follow();
        return waiting.delete(entry);
      };
      let answer: Promise<T>;
      try {
        answer = run(data.catalogue(accountId));
      } catch (caught) {
        answer = Promise.reject(asFailure(caught, op));
      }
      answer.then(
        (value) => {
          if (settle()) resolve(value);
        },
        (caught: unknown) => {
          if (settle()) reject(asFailure(caught, op));
        },
      );
    });
  }

  return {
    categories: (kind, o) => call('load-categories', (r) => r.categories(kind, o)),
    items: (kind, categoryId, o) => call('load-category', (r) => r.items(kind, categoryId, o)),
    movieDetail: (id, o) => call('load-detail', (r) => r.movieDetail(id, o)),
    seriesDetail: (id, o) => call('load-detail', (r) => r.seriesDetail(id, o)),
    nowNext: (channels, o) => call('load-epg', (r) => r.nowNext(channels, o)),
    onRevalidated(listener) {
      follow();
      const subscription: Subscription = { listener };
      listeners.add(subscription);
      if (listeners.size === 1) subscribeUpstream();
      return () => {
        if (!listeners.delete(subscription)) return;
        if (listeners.size === 0) stopUpstream();
      };
    },
  };
}
