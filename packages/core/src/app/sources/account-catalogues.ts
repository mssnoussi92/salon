// AccountCatalogues (CORE-19e; ADR-0020 §1.1, §3.9, §10.1, §12.1): any saved account's catalogue
// reader, of CatalogueService's shape, for the screens that show another account's items under
// "All accounts" (Home's cards, the detail and series pages, the next episode). Main thread.
//
// - One reader per account, made at its first `of` and kept, so a screen model may hold it.
// - Decided at each call, so a reader kept across a switch still reads its own account:
//   - while the account is the account in use, the call is CatalogueService's, exactly as before
//     ADR-0020, its switch rule included (a call still waiting when the account in use changes
//     rejects with UNKNOWN). "In use" is both the account whose `active` hold is open (`activeId`)
//     and the account CatalogueService follows (SessionService.active): at a switch SessionService
//     publishes `active` a little after `activeId`, and CatalogueService must never get a call
//     meant for another account;
//   - otherwise `DataClient.catalogue(accountId)` under a `lookup` hold, taken before the call and
//     released when it settles: the pool's idle delay keeps the session between calls. An aborted
//     signal rejects at once (UNKNOWN), with nothing held. A hold that fails rejects with its
//     AppFailure and the method's op: STORAGE_LOST, UNKNOWN (an account no longer saved).
// - onRevalidated: the account's own repository subscription, one per reader while it has
//   listeners (over the RPC it follows the account's sessions as they open), so a switch never
//   hands a listener another account's events. While the account isn't the one whose `active`
//   hold is open, a `lookup` hold keeps its session for as long as the listeners last (§12.1). It
//   is taken in the same turn as `activeId` leaves the account, before SessionService lets the
//   `active` hold go, so a screen still listening across a switch keeps the session open rather
//   than closing it and opening it again. A hold that ended under it (the account removed or
//   replaced) or failed is taken again at the next call or the next change of the saved accounts,
//   while the account is still saved: never from `ended` itself, which a removal also aborts.
//   When the account in use is removed, `activeId` leaves it too: the pool refuses that hold
//   (`SourceSessionPool.refuse`), so the removed account's session never opens again.
// - Logs carry codes only: never an AccountId, a nickname or a host.
import { AppFailure, fail, toAppError } from '../../domain/index.ts';
import type { AccountId, ErrorCode, OperationId } from '../../domain/index.ts';
import type { CatalogueRepository, Revalidated } from '../../data/index.ts';
import type { Unsubscribe } from '../../ports/index.ts';
import type { CatalogueService } from '../catalogue.ts';
import type { AccountCatalogues, AccountCataloguesDeps, SessionHold } from './types.ts';

interface Subscription {
  readonly listener: (event: Revalidated) => void;
}

/** One account's reader, and what its listeners hold. */
interface Reader {
  readonly service: CatalogueService;
  /** Stops the subscription, the store listeners and the hold; forgets the listeners. */
  stop(): void;
}

const noop = (): void => undefined;

/** The DataClient's AppFailure as it is; anything else UNKNOWN with the method's op (as CORE-10). */
function asFailure(caught: unknown, op: OperationId): AppFailure {
  return caught instanceof AppFailure ? caught : new AppFailure(toAppError(caught, op));
}

export function createAccountCatalogues(deps: AccountCataloguesDeps): AccountCatalogues {
  const { catalogue, active, activeId, pool, data, accounts, log } = deps;
  const readers = new Map<AccountId, Reader>();

  function readerOf(id: AccountId): Reader {
    const listeners = new Set<Subscription>();
    let stopUpstream: Unsubscribe | null = null;
    let stopStores: Unsubscribe | null = null;
    /** The listeners' hold, as the pool answers it (it may still be opening). */
    let current: Promise<SessionHold> | null = null;
    /** The last code logged for a hold that failed: logged once until a hold succeeds. */
    let logged: ErrorCode | null = null;

    const inUse = (): boolean => activeId.get() === id && active.get()?.id === id;
    const saved = (): boolean => accounts.get().some((view) => view.id === id);
    const wanted = (): boolean => listeners.size > 0 && activeId.get() !== id && saved();

    function letGo(): void {
      const was = current;
      current = null;
      // Still opening: released once it has (a release after the session ended does nothing).
      was?.then((held) => held.release(), noop);
    }

    function take(): void {
      const mine = pool.hold(id, 'lookup', 'load-categories');
      current = mine;
      mine.then(
        (held) => {
          logged = null;
          // Forgotten, never taken again from here: a removal aborts it too (see the header).
          const ended = (): void => {
            if (current === mine) current = null;
          };
          if (held.ended.aborted) ended();
          else held.ended.addEventListener('abort', ended, { once: true });
        },
        (caught: unknown) => {
          if (current === mine) current = null;
          const { code } = toAppError(caught, 'load-categories');
          if (code === logged) return;
          logged = code;
          log.warn('account catalogues: a session was not held', { code });
        },
      );
    }

    /** Holds while the listeners need it, lets go when they don't. */
    function sync(): void {
      if (!wanted()) letGo();
      else if (current === null) take();
    }

    function dispatch(event: Revalidated): void {
      for (const subscription of [...listeners]) {
        // Unsubscribed by an earlier listener of this same event: not called (ports/store.ts).
        if (!listeners.has(subscription)) continue;
        try {
          subscription.listener(event);
        } catch {
          log.warn('a revalidation listener threw', { store: event.ref.store });
        }
      }
    }

    function start(): void {
      let live = true;
      const off = data.catalogue(id).onRevalidated((event) => {
        // A channel may still call a listener it dropped during the same event (CORE-02).
        if (live) dispatch(event);
      });
      stopUpstream = () => {
        live = false;
        off();
      };
      const offActive = activeId.subscribe(sync);
      const offAccounts = accounts.subscribe(sync);
      stopStores = () => {
        offActive();
        offAccounts();
      };
      sync();
    }

    function stop(): void {
      stopUpstream?.();
      stopUpstream = null;
      stopStores?.();
      stopStores = null;
      letGo();
    }

    /** Another account's call: under a `lookup` hold, released when it settles. */
    async function lookup<T>(
      op: OperationId,
      signal: AbortSignal | undefined,
      run: (repository: CatalogueRepository) => Promise<T>,
    ): Promise<T> {
      if (signal?.aborted === true) throw fail('UNKNOWN', op);
      const held = await pool.hold(id, 'lookup', op);
      try {
        return await run(data.catalogue(id));
      } catch (caught) {
        throw asFailure(caught, op);
      } finally {
        held.release();
      }
    }

    function call<T>(
      op: OperationId,
      signal: AbortSignal | undefined,
      viaService: () => Promise<T>,
      viaRepository: (repository: CatalogueRepository) => Promise<T>,
    ): Promise<T> {
      if (inUse()) return viaService();
      // A listeners' hold that ended or failed is taken again now.
      if (listeners.size > 0) sync();
      return lookup(op, signal, viaRepository);
    }

    const service: CatalogueService = {
      categories: (kind, o) =>
        call(
          'load-categories',
          o?.signal,
          () => catalogue.categories(kind, o),
          (r) => r.categories(kind, o),
        ),
      items: (kind, categoryId, o) =>
        call(
          'load-category',
          o?.signal,
          () => catalogue.items(kind, categoryId, o),
          (r) => r.items(kind, categoryId, o),
        ),
      movieDetail: (itemId, o) =>
        call(
          'load-detail',
          o?.signal,
          () => catalogue.movieDetail(itemId, o),
          (r) => r.movieDetail(itemId, o),
        ),
      seriesDetail: (itemId, o) =>
        call(
          'load-detail',
          o?.signal,
          () => catalogue.seriesDetail(itemId, o),
          (r) => r.seriesDetail(itemId, o),
        ),
      nowNext: (channels, o) =>
        call(
          'load-epg',
          o?.signal,
          () => catalogue.nowNext(channels, o),
          (r) => r.nowNext(channels, o),
        ),
      onRevalidated(listener) {
        const subscription: Subscription = { listener };
        listeners.add(subscription);
        if (listeners.size === 1) start();
        return () => {
          if (!listeners.delete(subscription)) return;
          if (listeners.size === 0) stop();
        };
      },
    };

    return {
      service,
      stop() {
        listeners.clear();
        stop();
      },
    };
  }

  return {
    of(id) {
      let reader = readers.get(id);
      if (reader === undefined) {
        reader = readerOf(id);
        readers.set(id, reader);
      }
      return reader.service;
    },
    dispose() {
      for (const reader of readers.values()) reader.stop();
    },
  };
}
