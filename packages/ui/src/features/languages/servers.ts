// Settings → Content languages with two or more servers among the saved accounts (US-68; ADR-0020
// §4.4; 05 §4.17): whose choices the page shows. The choices belong to a server (ADR-0019 §3), so
// accounts on one server are one entry, named by their nicknames, never by its address.
// - It starts on the server of the account in use, through the app's own service and catalogue, as
//   with one server. Another one's choices and lists come from CORE-19d's LibraryLanguages, the
//   instance grouped Live TV reads, so what is ticked here shows there at once.
// - A server chosen shows once its choices are read: its switches never flash the defaults, and a
//   press can't write over what they hold. Another press meanwhile wins.
// - `LibraryLanguages.of` may answer with another service later (the account in use changed), and a
//   server's lists may come from another of its accounts: both are followed.
import type {
  CatalogueService,
  LibraryChoices,
  LibraryLanguages,
  SavedLibrary,
} from '@salon/core/app';
import type { AccountId, LibraryKey } from '@salon/core/domain';
import { derived, writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AccountPages } from '../../shell/types.ts';

/** Every saved server's choices (CORE-19d), as this page reads them. */
export type LanguageServers = Pick<LibraryLanguages, 'libraries' | 'of' | 'onChanged'>;

/**
 * Brings them, a lazy chunk of the root's, with two or more saved accounts; null with one, or when
 * the chunk didn't load: the page is then the account in use's, with no chooser. Never rejects.
 */
export type LoadLanguageServers = () => Promise<LanguageServers | null>;

/** Where the choices on screen are read and written, and what their review lists are read from. */
export interface LanguageSource {
  readonly languages: LibraryChoices;
  readonly catalogue: Pick<CatalogueService, 'categories' | 'onRevalidated'> | undefined;
  /** The saved account of `catalogue`, for an error about it; null: the account in use. */
  readonly account: AccountId | null;
}

/** An entry of the chooser. */
export interface LanguageServer {
  /** Its first account's: an AccountId is random, a LibraryKey holds the server's address. */
  readonly id: AccountId;
  /** The nicknames of its saved accounts, in the saved order (US-06). */
  readonly names: readonly string[];
}

/** "Choices for: Trial Monday · Backup ▾" (05 §4.17). */
export interface LanguageServersView {
  readonly servers: readonly [LanguageServer, LanguageServer, ...LanguageServer[]];
  readonly shown: LanguageServer;
}

export interface ServerChooser {
  /** Null with one server among the saved accounts, however many accounts it has. */
  readonly view: ReadableStore<LanguageServersView | null>;
  choose(id: string): void;
  dispose(): void;
}

export interface ServerChooserDeps {
  readonly load: LoadLanguageServers;
  readonly accounts: Pick<AccountPages, 'list' | 'catalogue'>;
  /** The app's own service and catalogue: what the page shows until a server is chosen. */
  readonly inUse: LanguageSource;
  /** The page shows `source` from now; `chosen`: a press chose this server (the status line). */
  readonly follow: (source: LanguageSource, chosen: LanguageServer | null) => void;
}

const same = (a: LanguageSource, b: LanguageSource): boolean =>
  a.languages === b.languages && a.catalogue === b.catalogue;

export function createServerChooser(deps: ServerChooserDeps): ServerChooser {
  const { accounts, inUse } = deps;
  const own = (): LibraryKey | null => inUse.languages.state.get().libraryKey;
  const stops: Unsubscribe[] = [];
  const saved = writable<readonly SavedLibrary[]>([]);
  const shown = writable<LibraryKey | null>(own());
  let all: LanguageServers | null = null;
  let source = inUse;
  /** The server that shows, or that will once its choices are read. */
  let wanted = own();
  let disposed = false;

  const view = derived(
    [saved, accounts.list, shown],
    ([libraries, list, key]): LanguageServersView | null => {
      const servers = libraries.map(({ accountIds }): LanguageServer => ({
        id: accountIds[0],
        names: accountIds.flatMap((id) => list.find((each) => each.id === id)?.nickname ?? []),
      }));
      const [first, second, ...others] = servers;
      const now = servers[libraries.findIndex((each) => each.libraryKey === key)];
      if (first === undefined || second === undefined || now === undefined) return null;
      return { servers: [first, second, ...others], shown: now };
    },
  );

  function sourceOf(servers: LanguageServers, { libraryKey, readFrom }: SavedLibrary) {
    const languages = servers.of(libraryKey);
    if (languages === inUse.languages) return inUse;
    return { languages, catalogue: accounts.catalogue(readFrom), account: readFrom };
  }

  /** Shows the server `wanted`, or the account in use's when it is no longer saved. */
  function settle(chosen: boolean): void {
    if (all === null) return;
    const libraries = all.libraries.get();
    saved.set(libraries);
    const library =
      libraries.find((each) => each.libraryKey === wanted) ??
      libraries.find((each) => each.libraryKey === own()) ??
      libraries[0];
    if (library === undefined) return;
    const { libraryKey } = library;
    wanted = libraryKey;
    const next = sourceOf(all, library);
    const there = (): boolean => shown.get() === libraryKey && same(source, next);
    if (there()) return;
    void next.languages.ready().then(() => {
      if (disposed || wanted !== libraryKey || there()) return;
      source = next;
      shown.set(libraryKey);
      deps.follow(next, chosen ? (view.get()?.shown ?? null) : null);
    });
  }

  void deps.load().then((servers) => {
    if (disposed || servers === null) return;
    all = servers;
    stops.push(
      servers.libraries.subscribe(() => settle(false)),
      servers.onChanged(() => settle(false)),
    );
    settle(false);
  });

  return {
    view,
    choose(id) {
      const library = saved.get().find(({ accountIds }) => accountIds[0] === id);
      if (library === undefined) return;
      wanted = library.libraryKey;
      settle(true);
    },
    dispose() {
      disposed = true;
      for (const stop of stops.splice(0)) stop();
    },
  };
}
