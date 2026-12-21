// Each library's content-language choices (CORE-19d1; ADR-0020 §4.3, §4.4; ADR-0019 §2, §3): what
// grouped Live TV judges each account's categories by, and where "Hide this category" writes.
//
// - One ContentLanguageService per library, so the rule, the reads, the write queue and the
//   undo of a failed write are CORE-18b's for every host. The app's own serves the library of the
//   account in use; another library's is made here at its first use and kept.
// - One service at a time holds a library: when the app's moves to it (a switch), the one kept here
//   goes, and is made again, from what is stored, once the app's has left. So a choice made in one
//   is never missing from the other.
// - The categories of a review list (US-68) come with CORE-19d2: `LibraryChoices` doesn't offer it.
import { fail, type LibraryKey } from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type { ContentLanguageService } from '../languages/types.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import type { LibraryLanguages, LibraryLanguagesDeps } from './types.ts';

export function createLibraryLanguages(deps: LibraryLanguagesDeps): LibraryLanguages {
  const { languages, library, clock, log } = deps;
  /** The services of the other libraries. */
  const own = new Map<LibraryKey, ContentLanguageService>();
  /** Counts the changes: its listeners are ours. */
  const changes = writable(0);
  const changed = (): void => changes.update((n) => n + 1);

  function release(libraryKey: LibraryKey): void {
    const service = own.get(libraryKey);
    own.delete(libraryKey);
    service?.dispose();
  }

  const stop = languages.state.subscribe(({ libraryKey, loaded }) => {
    if (libraryKey !== null) release(libraryKey);
    if (loaded) changed();
  });

  function make(libraryKey: LibraryKey): ContentLanguageService {
    const service = createContentLanguageService({
      active: writable({ libraryKey }),
      library,
      catalogue: { categories: () => Promise.reject(fail('UNKNOWN', 'load-categories')) },
      clock,
      log,
      isAdult: adultCategoryRule(),
    });
    own.set(libraryKey, service);
    // The first read is no change: whoever asked for the choices waits for `ready`.
    void service.ready().then(() => {
      service.state.subscribe(() => {
        if (own.get(libraryKey) === service) changed();
      });
    });
    return service;
  }

  return {
    of: (libraryKey) =>
      languages.state.get().libraryKey === libraryKey
        ? languages
        : (own.get(libraryKey) ?? make(libraryKey)),
    onChanged: (listener) => changes.subscribe(() => listener()),
    dispose() {
      stop();
      for (const libraryKey of [...own.keys()]) release(libraryKey);
    },
  };
}
