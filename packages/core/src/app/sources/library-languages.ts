// Each library's content-language choices (CORE-19d; ADR-0020 §4.3, §4.4; ADR-0019 §2, §3): what
// grouped Live TV judges each account's categories by, where "Hide this category" writes, and what
// Settings → Content languages shows for each server (US-68).
//
// - One ContentLanguageService per library, so the rule, the reads, the write queue and the
//   undo of a failed write are CORE-18b's for every host. The app's own serves the library of the
//   account in use; another library's is made here at its first use and kept.
// - One service at a time holds a library: when the app's moves to it (a switch), the one kept here
//   goes, and is made again, from what is stored, once the app's has left. So a choice made in one
//   is never missing from the other.
// - The servers are the saved accounts' libraries, every saved account included: one that takes no
//   part keeps its choices (US-68 AC1). A review list is read from one account of the server.
import { fail, type AccountId, type LibraryKey } from '../../domain/index.ts';
import { derived, writable } from '../../ports/index.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import type { ContentLanguageService } from '../languages/types.ts';
import type { LibraryServiceDeps } from '../library/service-types.ts';
import { adultCategoryRule } from '../library/snapshot.ts';
import { takingPartOf } from './taking-part.ts';
import type { LibraryLanguages, LibraryLanguagesDeps, SavedLibrary } from './types.ts';

const sameLibraries = (a: readonly SavedLibrary[], b: readonly SavedLibrary[]): boolean =>
  a.length === b.length &&
  a.every((one, i) => {
    const other = b[i];
    return (
      one.libraryKey === other?.libraryKey &&
      one.readFrom === other.readFrom &&
      one.accountIds.length === other.accountIds.length &&
      one.accountIds.every((id, at) => id === other.accountIds[at])
    );
  });

/**
 * A library's choices as a LibraryService of that library reads them: asked for at each use, since a
 * switch moves them from one service to another.
 */
export const choicesOf = (
  languages: Pick<LibraryLanguages, 'of' | 'onChanged'>,
  libraryKey: LibraryKey,
): LibraryServiceDeps['languages'] => ({
  state: {
    get: () => languages.of(libraryKey).state.get(),
    subscribe: (listener) =>
      languages.onChanged(() => listener(languages.of(libraryKey).state.get())),
  },
  isRecordVisible: (kind, item) => languages.of(libraryKey).isRecordVisible(kind, item),
  setShowAdult: (on) => languages.of(libraryKey).setShowAdult(on),
});

export function createLibraryLanguages(deps: LibraryLanguagesDeps): LibraryLanguages {
  const { languages, library, accounts, catalogues, clock, log } = deps;

  const libraries = derived(
    [accounts],
    ([views]): readonly SavedLibrary[] => {
      const byKey = new Map<LibraryKey, [AccountId, ...AccountId[]]>();
      for (const { id } of views) {
        const libraryKey = deps.account(id)?.libraryKey;
        if (libraryKey === undefined) continue;
        const ids = byKey.get(libraryKey);
        if (ids === undefined) byKey.set(libraryKey, [id]);
        else ids.push(id);
      }
      const inUse = views.find((view) => view.isActive)?.id;
      const takingPart = takingPartOf(views);
      return [...byKey].map(([libraryKey, accountIds]) => ({
        libraryKey,
        accountIds,
        readFrom:
          accountIds.find((id) => id === inUse) ??
          accountIds.find((id) => takingPart.includes(id)) ??
          accountIds[0],
      }));
    },
    sameLibraries,
  );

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
      catalogue: {
        categories(kind, o) {
          const saved = libraries.get().find((one) => one.libraryKey === libraryKey);
          return saved === undefined
            ? Promise.reject(fail('UNKNOWN', 'load-categories'))
            : catalogues.of(saved.readFrom).categories(kind, o);
        },
      },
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
    libraries,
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
