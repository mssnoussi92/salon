// The lists of Live TV across the saved accounts (US-67; ADR-0020 §4), a lazy chunk the slot
// (./grouped-live.ts) loads the first time Live TV or Settings → Content languages (US-68) opens
// with two or more saved accounts: every library's choices (CORE-19d's LibraryLanguages: what each
// host hides) and the grouped rail and rows over them (GroupedLive), one category per account at a
// time (AGENTS.md rule 5). Kept until the root stops. Nothing here logs a nickname, a host, a
// channel's name or an AccountId.
import {
  createAccountTurns,
  createGroupedLive,
  createLibraryLanguages,
  type GroupedLive,
  type GroupedLiveDeps,
  type LibraryLanguages,
  type LibraryLanguagesDeps,
} from '@salon/core/app';

export interface GroupedPartsDeps
  extends
    Omit<GroupedLiveDeps, 'languages' | 'library' | 'records' | 'rules' | 'turns'>,
    Pick<LibraryLanguagesDeps, 'languages'> {
  /** The app's LibraryService (CORE-11b): the favourites of the account in use's host. */
  readonly library: GroupedLiveDeps['library'];
  /** salon-library's repository (CORE-08): the other hosts' choices and favourites. */
  readonly records: GroupedLiveDeps['records'] & LibraryLanguagesDeps['library'];
}

export interface GroupedParts {
  readonly lists: GroupedLive;
  /** The same choices, for Settings → Content languages (US-68). */
  readonly languages: LibraryLanguages;
  dispose(): void;
}

export function createGroupedParts(deps: GroupedPartsDeps): GroupedParts {
  const { accounts, account, catalogues, records, clock, log } = deps;
  const languages = createLibraryLanguages({
    languages: deps.languages,
    library: records,
    accounts,
    account,
    catalogues,
    clock,
    log,
  });
  // One for every kind: Movies' and Series' rails (US-69c) take these turns too.
  const lists = createGroupedLive({ ...deps, languages, turns: createAccountTurns(accounts) });
  return {
    lists,
    languages,
    dispose() {
      lists.dispose();
      languages.dispose();
    },
  };
}
