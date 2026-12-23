// The sort order per kind, remembered on the device (US-26 AC3; 05 §4.7 "remembered per device"):
// `SourcePrefs.sort` in salon-library, which CORE-01 gives the sort a place in, for the provider
// host of the active account (as the content-language choices next to it, ADR-0019 §3). The host's
// record is read once when the host becomes active; a choice applies at once, then is written,
// one write at a time, each reading the stored record first and changing `sort` alone, so the
// content languages and the adult switch (CORE-18b's fields) stay. Movies and Series (US-32) each
// have their memory, over the same store and record: their writes share one queue per store, so
// one section's write never reads the record before the other's has landed. An import (US-41) says
// it stored something for the host: its record is then read again. Without a store (the
// browser keeps nothing, 03 §6.4) the choice lasts for the page.
import type { CatalogueKind, LibraryKey, SortOrder } from '@salon/core/domain';
import { derived, writable, type Clock, type ReadableStore } from '@salon/core/ports';
import { isSortOrder } from './sort.ts';
import type { BrowseKind, SortMemory, SourcePrefsStore } from './types.ts';

type Orders = Readonly<Partial<Record<CatalogueKind, SortOrder>>>;

/** The stored choices that are still orders this version knows; anything else is dropped. */
function cleanOrders(stored: unknown): Orders {
  if (typeof stored !== 'object' || stored === null) return {};
  const out: Partial<Record<CatalogueKind, SortOrder>> = {};
  for (const [kind, order] of Object.entries(stored)) {
    if ((kind === 'live' || kind === 'movie' || kind === 'series') && isSortOrder(order)) {
      out[kind] = order;
    }
  }
  return out;
}

/** Per store, the last write: the next one, from any section, waits for it. */
const queues = new WeakMap<SourcePrefsStore, Promise<void>>();

export interface SortMemoryDeps {
  /** The active account's host: another account on the same host keeps the choice. */
  readonly active: ReadableStore<{ readonly libraryKey: LibraryKey } | null>;
  readonly prefs?: SourcePrefsStore | undefined;
  /** Stamps `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
}

export function createSortMemory(deps: SortMemoryDeps): SortMemory {
  const { active, prefs, clock } = deps;
  const orders = writable<Orders>({});
  /** `undefined` before the first follow, so the first one reads. */
  let followed: LibraryKey | null | undefined;
  /** Bumped at each host change: a read for an older host is dropped. */
  let generation = 0;
  /** The choices made on this host since it became active: a late read doesn't undo them. */
  let chosen: Orders = {};

  function follow(): void {
    const key = active.get()?.libraryKey ?? null;
    if (key === followed) return;
    followed = key;
    generation += 1;
    chosen = {};
    orders.set({});
    if (key !== null) read(key, generation);
  }

  function read(key: LibraryKey, mine: number): void {
    prefs?.sourcePrefs(key).then(
      (stored) => {
        if (mine === generation) orders.set({ ...cleanOrders(stored?.sort), ...chosen });
      },
      // Unreadable: provider order until a choice is made (the read is tried again on the next host).
      () => undefined,
    );
  }

  // An import (US-41) changed the host's record: read it again, after the writes already asked for.
  // The memory lives as long as the app, so nothing ends this.
  prefs?.onStored?.(({ libraryKey, imported }) => {
    if (imported !== true || libraryKey !== followed) return;
    const mine = generation;
    chosen = {};
    void (queues.get(prefs) ?? Promise.resolve()).then(() => read(libraryKey, mine));
  });

  async function store(
    into: SourcePrefsStore,
    libraryKey: LibraryKey,
    kind: BrowseKind,
    order: SortOrder,
  ): Promise<void> {
    const stored = await into.sourcePrefs(libraryKey);
    const languages = stored?.contentLanguages;
    await into.setSourcePrefs({
      libraryKey,
      sort: { ...cleanOrders(stored?.sort), [kind]: order },
      showAdult: stored?.showAdult ?? false,
      ...(languages === undefined ? {} : { contentLanguages: languages }),
      updatedAt: clock.now(),
    });
  }

  return {
    order(kind) {
      follow();
      return derived([orders], ([value]) => value[kind] ?? 'provider');
    },
    choose(kind, order) {
      follow();
      chosen = { ...chosen, [kind]: order };
      orders.update((value) => ({ ...value, [kind]: order }));
      const key = followed;
      if (key === null || key === undefined || prefs === undefined) return Promise.resolve();
      // The writes, one at a time in call order, whichever section asks.
      const write = (queues.get(prefs) ?? Promise.resolve()).then(() =>
        store(prefs, key, kind, order),
      );
      queues.set(
        prefs,
        write.catch(() => undefined),
      );
      return write;
    },
  };
}
