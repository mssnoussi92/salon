// Search's parts (US-37; CORE-16, its DESIGN.md §1), a lazy chunk the slot (./search.ts) loads the first
// time Search opens, and kept until the root stops:
// - each account's index on the home server (AccountIndexes): whether it is ready, and its build, one
//   account at a time, never beside a stream (AGENTS.md rule 4);
// - the search itself, over the device's own lists and those indexes. With two or more saved accounts it
//   reads the choices and takes the turns of what they have together (./grouped-live-parts.ts): one
//   instance of each, so that no two screens disagree and the pool's limit is shared. With one, its own.
//   A second account saved since: another search over the same indexes.
// Nothing here logs a query, a title, a nickname, a host or an index's ID.
import {
  createAccountIndexes,
  createAccountTurns,
  createIndexCalls,
  createLibraryLanguages,
  createSearchService,
  type AccountIndexes,
  type AccountIndexesDeps,
  type CompanionClientLite,
  type IndexCallsDeps,
  type LibraryLanguagesDeps,
  type SearchService,
  type SearchServiceDeps,
} from '@salon/core/app';
import type { GroupedParts } from './grouped-live-parts.ts';

export interface SearchPartsDeps
  extends
    Pick<
      SearchServiceDeps,
      'accounts' | 'account' | 'view' | 'live' | 'catalogues' | 'pool' | 'data' | 'clock' | 'log'
    >,
    Pick<AccountIndexesDeps, 'keep' | 'secrets' | 'playback'>,
    Pick<LibraryLanguagesDeps, 'languages' | 'library'> {
  /** The home server: what it offers, asked again while Search is open and it is away. */
  readonly companion: IndexCallsDeps & Pick<CompanionClientLite, 'capabilities' | 'start'>;
}

/** What the search shares with the screens across the accounts. */
export type SearchAcross = Pick<GroupedParts, 'languages' | 'turns'>;

export interface SearchParts {
  /** The search over `across`, made once for each. */
  service(across: SearchAcross | null): SearchService;
  /** Every account's index, and what asks them: Salon's own films and series (US-72) and the actors (US-75) share them. */
  readonly home: {
    readonly indexes: AccountIndexes;
    readonly index: ReturnType<typeof createIndexCalls>;
    readonly capabilities: SearchPartsDeps['companion']['capabilities'];
    readonly askCapabilities: () => Promise<unknown>;
    readonly companion: IndexCallsDeps;
  };
  dispose(): void;
}

export function createSearchParts(deps: SearchPartsDeps): SearchParts {
  const { companion, keep, secrets, playback, languages, library, ...shared } = deps;
  const index = createIndexCalls(companion);
  const indexes = createAccountIndexes({
    ...shared,
    index,
    capabilities: companion.capabilities,
    askCapabilities: () => companion.start(),
    keep,
    secrets,
    playback,
  });
  let made: { readonly across: SearchAcross | null; readonly search: SearchService } | undefined;
  let own: (SearchAcross & { readonly languages: { dispose(): void } }) | undefined;
  const alone = (): SearchAcross =>
    (own ??= {
      languages: createLibraryLanguages({ ...shared, languages, library }),
      turns: createAccountTurns(shared.accounts, shared.clock),
    });
  return {
    home: {
      indexes,
      index,
      capabilities: companion.capabilities,
      askCapabilities: () => companion.start(),
      companion,
    },
    service(across) {
      if (made === undefined || made.across !== across) {
        made?.search.dispose();
        const { languages: choices, turns } = across ?? alone();
        made = {
          across,
          search: createSearchService({ ...shared, indexes, index, languages: choices, turns }),
        };
      }
      return made.search;
    },
    dispose() {
      made?.search.dispose();
      indexes.dispose();
      own?.languages.dispose();
    },
  };
}
