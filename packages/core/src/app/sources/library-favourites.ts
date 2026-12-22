// The favourites of one kind in any library (CORE-19d2, CORE-19f; ADR-0020 §4.7, §10.2, §11.1): what
// grouped Live TV's Favourites entry, its rows' stars and its star button read and write, and what
// the Favourites of the grouped film and series rails read. Main thread.
//
// - One LibraryService per library, so the order, the visibility rule, the write queue and the undo
//   of a failed write are CORE-11b's for every host. The app's own serves the library of the account
//   in use, so Home and the plain Live TV follow a star pressed here; another library's is made
//   here at its first use and kept.
// - One service at a time holds a library: when the app's moves to it (a switch), the one kept here
//   goes, and is made again, from what is stored, once the app's has left. While one is kept here,
//   that library's favourites of the kind are written through it alone.
// - The ones kept here hold the favourites of that kind only: they read and write no other kind and
//   no progress. Home's rows across libraries are CORE-11c's.
import type { LibraryRepository } from '../../data/index.ts';
import type {
  CatalogueKind,
  Favourite,
  ItemKey,
  LibraryKey,
  LibrarySnapshot,
} from '../../domain/index.ts';
import {
  writable,
  type Clock,
  type Logger,
  type ReadableStore,
  type Unsubscribe,
} from '../../ports/index.ts';
import { createLibraryService } from '../library/library-service.ts';
import type { LibraryServiceDeps } from '../library/service-types.ts';
import type { AppFavourites, LibraryLanguages } from './types.ts';

export interface LibraryFavouritesDeps {
  readonly kind: CatalogueKind;
  /** The app's: the library of the account in use. */
  readonly library: AppFavourites;
  /** The records of the others. */
  readonly records: Pick<LibraryRepository, 'favourites' | 'setFavourite'>;
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  readonly clock: Clock;
  readonly log: Logger;
}

export interface LibraryFavourites {
  /** Resolves once the library's favourites and choices are read; never rejects. */
  ready(libraryKey: LibraryKey): Promise<void>;
  /** The favourites its choices show, in the order they were added; read when needed. */
  list(libraryKey: LibraryKey): Promise<readonly Favourite[]>;
  /** Whether it is a favourite, shown or not; false in a library not read yet. */
  has(libraryKey: LibraryKey, itemKey: ItemKey): boolean;
  /** Applied at once, then stored; a failed write is undone and rejects, op `save-library`. */
  set(item: LibrarySnapshot, on: boolean): Promise<void>;
  /** Moves each time an answer of `has` may have changed. */
  readonly stars: ReadableStore<number>;
  /** What `list` answers for one of the libraries changed, once they were read. */
  onChanged(listener: () => void): Unsubscribe;
  /** Stops following the app's service, and ends the ones kept here. */
  dispose(): void;
}

interface Kept {
  readonly service: AppFavourites;
  stop(): void;
}

export function createLibraryFavourites(deps: LibraryFavouritesDeps): LibraryFavourites {
  const { kind, library, records, languages, clock, log } = deps;
  /** The services of the other libraries. */
  const own = new Map<LibraryKey, Kept>();
  const stars = writable(0);
  const changes = writable(0);
  const starred = (): void => stars.update((n) => n + 1);
  const changed = (): void => changes.update((n) => n + 1);

  function release(libraryKey: LibraryKey): void {
    const kept = own.get(libraryKey);
    own.delete(libraryKey);
    kept?.stop();
  }

  /** A library's choices, asked for at each use: a switch moves them (./library-languages.ts). */
  const choicesOf = (libraryKey: LibraryKey): LibraryServiceDeps['languages'] => ({
    state: {
      get: () => languages.of(libraryKey).state.get(),
      subscribe: (listener) =>
        languages.onChanged(() => listener(languages.of(libraryKey).state.get())),
    },
    isItemVisible: (kind, item) => languages.of(libraryKey).isItemVisible(kind, item),
    setShowAdult: (on) => languages.of(libraryKey).setShowAdult(on),
  });

  function make(libraryKey: LibraryKey): Kept {
    const service = createLibraryService({
      active: writable({ libraryKey }),
      library: {
        favourites: (key) => records.favourites(key, kind),
        setFavourite: (item, on) => records.setFavourite(item, on),
        progress: () => Promise.resolve([]),
        saveProgress: () => Promise.resolve(),
        removeProgress: () => Promise.resolve(),
        clearProgress: () => Promise.resolve(),
      },
      languages: choicesOf(libraryKey),
      clock,
      log,
    });
    let stops: readonly Unsubscribe[] = [service.badges.subscribe(starred)];
    const kept: Kept = {
      service,
      stop() {
        for (const stop of stops) stop();
        stops = [];
        service.dispose();
      },
    };
    own.set(libraryKey, kept);
    // The first read is no change of the list: whoever asked for it waits for it.
    void Promise.all([service.ready(), languages.of(libraryKey).ready()]).then(() => {
      if (own.get(libraryKey) !== kept) return;
      stops = [...stops, service.favourites[kind].subscribe(changed)];
    });
    return kept;
  }

  /** The app's while the account in use is on that library, else the one kept here. */
  function of(libraryKey: LibraryKey): AppFavourites {
    if (library.state.get().libraryKey === libraryKey) return library;
    return (own.get(libraryKey) ?? make(libraryKey)).service;
  }

  /** The service that holds the library, once it is read: a switch may move it meanwhile. */
  async function read(libraryKey: LibraryKey): Promise<AppFavourites> {
    for (;;) {
      const service = of(libraryKey);
      await Promise.all([service.ready(), languages.of(libraryKey).ready()]);
      if (of(libraryKey) === service && service.state.get().loaded) return service;
    }
  }

  const stops = [
    library.state.subscribe(({ libraryKey, loaded }) => {
      if (libraryKey !== null) release(libraryKey);
      if (!loaded) return;
      starred();
      changed();
    }),
    library.badges.subscribe(starred),
    library.favourites[kind].subscribe(() => {
      // While a new library is read its list fills: said once, above, when it is all there.
      if (library.state.get().loaded) changed();
    }),
  ];

  return {
    async ready(libraryKey) {
      await read(libraryKey);
    },
    async list(libraryKey) {
      return (await read(libraryKey)).favourites[kind].get();
    },
    has(libraryKey, itemKey) {
      const service =
        library.state.get().libraryKey === libraryKey ? library : own.get(libraryKey)?.service;
      return service?.isFavourite(itemKey) === true;
    },
    set: (item, on) => of(item.libraryKey).setFavourite(item, on),
    stars,
    onChanged: (listener) => changes.subscribe(() => listener()),
    dispose() {
      for (const stop of stops) stop();
      for (const libraryKey of [...own.keys()]) release(libraryKey);
    },
  };
}
